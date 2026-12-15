// Hash-chained audit log. Each entry's hash covers its content and the previous
// entry's hash, so changing or removing any past entry breaks every hash after it.
// Writes take a transaction-scoped advisory lock so the chain has a single order.

import { createHash } from 'node:crypto';
import { asc, desc, gt, sql } from 'drizzle-orm';
import type { Db } from './client.ts';
import { auditLog } from './schema.ts';

const GENESIS = '0'.repeat(64);
const AUDIT_LOCK = 7_204_118; // arbitrary, unique to this lock

export interface AuditEntry {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  data: Record<string, unknown>;
}

/** Deterministic JSON (sorted keys) so the hash does not depend on key order */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
    .join(',')}}`;
}

function hashEntry(prevHash: string, at: Date, e: AuditEntry): string {
  return createHash('sha256')
    .update(
      canonical({
        prev: prevHash,
        at: at.toISOString(),
        actor: e.actorId,
        action: e.action,
        type: e.entityType,
        id: e.entityId,
        data: e.data,
      }),
    )
    .digest('hex');
}

/** Append entries. Call inside the transaction that makes the change being recorded. */
export async function writeAudit(tx: Db, entries: AuditEntry[], now: Date): Promise<void> {
  if (entries.length === 0) return;
  await tx.execute(sql`select pg_advisory_xact_lock(${AUDIT_LOCK})`);
  const [last] = await tx.select({ hash: auditLog.hash }).from(auditLog).orderBy(desc(auditLog.id)).limit(1);
  let prev = last?.hash ?? GENESIS;
  for (const e of entries) {
    const hash = hashEntry(prev, now, e);
    await tx.insert(auditLog).values({ ...e, at: now, prevHash: prev, hash });
    prev = hash;
  }
}

export interface ChainCheck {
  ok: boolean;
  checked: number;
  /** The first entry whose hash does not match, if any */
  brokenAt: number | null;
}

/** Recompute a stored entry's hash from its content and `prevHash` */
export function recomputeHash(row: typeof auditLog.$inferSelect): string {
  return hashEntry(row.prevHash, row.at, row);
}

export const GENESIS_HASH = GENESIS;

/** Walk the chain in pages and recompute every hash */
export async function verifyAuditChain(db: Db, pageSize = 1000): Promise<ChainCheck> {
  let prev = GENESIS;
  let afterId = 0;
  let checked = 0;
  for (;;) {
    const rows = await db.select().from(auditLog).where(gt(auditLog.id, afterId)).orderBy(asc(auditLog.id)).limit(pageSize);
    if (rows.length === 0) return { ok: true, checked, brokenAt: null };
    for (const r of rows) {
      const expected = hashEntry(prev, r.at, r);
      if (r.prevHash !== prev || r.hash !== expected) return { ok: false, checked, brokenAt: r.id };
      prev = r.hash;
      afterId = r.id;
      checked++;
    }
  }
}
