// Blockchain anchoring: the Merkle root of new audit-log hashes is published on a public chain.
// Any audit entry can then be proven unchanged against that root without revealing other entries.
// Leaves and nodes are domain-separated: leaf = H(0x00 ‖ hash), node = H(0x01 ‖ left ‖ right).

import { createHash } from 'node:crypto';
import { GENESIS_HASH, auditLog, chainAnchors, recomputeHash } from '@lendify/db';
import { and, asc, desc, eq, gt, gte, lt, lte, sql } from 'drizzle-orm';
import type { Deps } from '../context.ts';
import type { VerificationDto } from '../dto.ts';

export interface ProofStep {
  hash: string;
  side: 'left' | 'right';
}

function h(...parts: Uint8Array[]): Buffer {
  const hash = createHash('sha256');
  for (const p of parts) hash.update(p);
  return hash.digest();
}
const leafNode = (hex: string) => h(Buffer.from([0]), Buffer.from(hex, 'hex'));
const innerNode = (l: Buffer, r: Buffer) => h(Buffer.from([1]), l, r);

/** Tree levels from leaves to root; an odd node is paired with itself */
function levels(leaves: string[]): Buffer[][] {
  if (leaves.length === 0) throw new Error('No leaves');
  const out = [leaves.map(leafNode)];
  while (out.at(-1)!.length > 1) {
    const prev = out.at(-1)!;
    const next: Buffer[] = [];
    for (let i = 0; i < prev.length; i += 2) next.push(innerNode(prev[i]!, prev[i + 1] ?? prev[i]!));
    out.push(next);
  }
  return out;
}

export function merkleRoot(leaves: string[]): string {
  return levels(leaves).at(-1)![0]!.toString('hex');
}

export function merkleProof(leaves: string[], index: number): ProofStep[] {
  const proof: ProofStep[] = [];
  let i = index;
  for (const level of levels(leaves).slice(0, -1)) {
    const sibling = i % 2 === 0 ? (level[i + 1] ?? level[i]!) : level[i - 1]!;
    proof.push({ hash: sibling.toString('hex'), side: i % 2 === 0 ? 'right' : 'left' });
    i = Math.floor(i / 2);
  }
  return proof;
}

export function verifyProof(leafHash: string, proof: ProofStep[], root: string): boolean {
  let node = leafNode(leafHash);
  for (const step of proof) {
    const sibling = Buffer.from(step.hash, 'hex');
    node = step.side === 'right' ? innerNode(node, sibling) : innerNode(sibling, node);
  }
  return node.toString('hex') === root;
}

const MAX_LEAVES = 100_000;

/** Anchor audit entries after the last confirmed anchor. Returns the new anchor id, or null if nothing to do. */
export async function runAnchor(deps: Deps): Promise<number | null> {
  if (!deps.chain) return null;
  const [last] = await deps.db
    .select({ toAuditId: chainAnchors.toAuditId })
    .from(chainAnchors)
    .where(eq(chainAnchors.status, 'confirmed'))
    .orderBy(desc(chainAnchors.toAuditId))
    .limit(1);
  const rows = await deps.db
    .select({ id: auditLog.id, hash: auditLog.hash })
    .from(auditLog)
    .where(gt(auditLog.id, last?.toAuditId ?? 0))
    .orderBy(asc(auditLog.id))
    .limit(MAX_LEAVES);
  if (rows.length === 0) return null;
  const root = merkleRoot(rows.map((r) => r.hash));
  const [anchor] = await deps.db
    .insert(chainAnchors)
    .values({
      fromAuditId: rows[0]!.id,
      toAuditId: rows.at(-1)!.id,
      merkleRoot: root,
      network: deps.chain.network,
      createdAt: new Date(deps.clock()),
    })
    .returning({ id: chainAnchors.id });
  try {
    const { txHash, blockNumber } = await deps.chain.publish(root);
    await deps.db
      .update(chainAnchors)
      .set({ status: 'confirmed', txHash, blockNumber, confirmedAt: new Date(deps.clock()) })
      .where(eq(chainAnchors.id, anchor!.id));
    return anchor!.id;
  } catch (e) {
    await deps.db.update(chainAnchors).set({ status: 'failed' }).where(eq(chainAnchors.id, anchor!.id));
    throw e;
  }
}

const PUBLIC_FIELDS = ['termsHash', 'releaseDate', 'amount', 'index'];

function publicDetails(data: Record<string, unknown>): Record<string, string | number> {
  return Object.fromEntries(
    PUBLIC_FIELDS.filter((k) => typeof data[k] === 'string' || typeof data[k] === 'number').map((k) => [k, data[k] as string | number]),
  );
}

/** Public check of one audit entry by its hash. Reveals no personal data. */
export async function verifyEntry(deps: Deps, hash: string): Promise<VerificationDto | null> {
  const [row] = await deps.db.select().from(auditLog).where(eq(auditLog.hash, hash.toLowerCase())).limit(1);
  if (!row) return null;
  const [prev] = await deps.db
    .select({ hash: auditLog.hash })
    .from(auditLog)
    .where(lt(auditLog.id, row.id))
    .orderBy(desc(auditLog.id))
    .limit(1);
  const intact = recomputeHash(row) === row.hash && row.prevHash === (prev?.hash ?? GENESIS_HASH);
  const entry = {
    id: row.id,
    at: row.at.getTime(),
    action: row.action,
    entityType: row.entityType,
    hash: row.hash,
    intact,
    details: publicDetails(row.data),
  };

  const [anchor] = await deps.db
    .select()
    .from(chainAnchors)
    .where(and(eq(chainAnchors.status, 'confirmed'), lte(chainAnchors.fromAuditId, row.id), gte(chainAnchors.toAuditId, row.id)))
    .limit(1);
  if (!anchor) return { entry, anchor: null };

  const leaves = await deps.db
    .select({ hash: auditLog.hash })
    .from(auditLog)
    .where(and(gte(auditLog.id, anchor.fromAuditId), lte(auditLog.id, anchor.toAuditId)))
    .orderBy(asc(auditLog.id));
  const index = row.id - anchor.fromAuditId;
  const proof = merkleProof(
    leaves.map((l) => l.hash),
    index,
  );
  return {
    entry,
    anchor: {
      merkleRoot: anchor.merkleRoot,
      network: anchor.network,
      txHash: anchor.txHash!,
      blockNumber: anchor.blockNumber!,
      confirmedAt: anchor.confirmedAt!.getTime(),
      // Only anchors on the configured public chain have an explorer page
      explorerUrl:
        deps.chain && deps.chain.network !== 'fake' && anchor.network === deps.chain.network
          ? deps.chain.explorerTxUrl(anchor.txHash!)
          : null,
      proof,
      proofValid: verifyProof(row.hash, proof, anchor.merkleRoot),
    },
  };
}

/** Audit hash of a loan's event, for verification links */
export async function eventHash(deps: Deps, loanId: string, action: string, index?: number): Promise<string | null> {
  const [row] = await deps.db
    .select({ hash: auditLog.hash })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityType, 'loan'),
        eq(auditLog.entityId, loanId),
        eq(auditLog.action, action),
        index === undefined ? undefined : sql`${auditLog.data}->>'index' = ${String(index)}`,
      ),
    )
    .orderBy(desc(auditLog.id))
    .limit(1);
  return row?.hash ?? null;
}

export const verifyUrl = (deps: Deps, hash: string | null) => (hash ? `${deps.config.APP_ORIGIN}/verify/${hash}` : null);
