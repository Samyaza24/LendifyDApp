import { conflict, notFound, type ClientBody } from '@lendify/domain';
import { branches, clients, formatNumber, nextValue, writeAudit, type Db } from '@lendify/db';
import { and, asc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { canSeeBranch, type SessionUser } from '../auth.ts';
import type { Deps } from '../context.ts';
import type { ClientDto, ClientSummaryDto } from '../dto.ts';

type ClientRow = typeof clients.$inferSelect;

export const fullName = (c: Pick<ClientRow, 'firstName' | 'middleName' | 'lastName'>) =>
  [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' ');

export function toClientSummary(c: ClientRow): ClientSummaryDto {
  return { id: c.id, clientNo: c.clientNo, branchId: c.branchId, name: fullName(c) };
}

function toClientDto(deps: Deps, c: ClientRow): ClientDto {
  const dec = deps.crypto.decryptOptional;
  const income = dec(c.monthlyIncomeEnc);
  return {
    ...toClientSummary(c),
    firstName: c.firstName,
    middleName: c.middleName,
    lastName: c.lastName,
    birthDate: dec(c.birthDateEnc),
    address: dec(c.addressEnc) ?? '',
    contact: c.contactChannel && c.contactEnc ? { channel: c.contactChannel, destination: deps.crypto.decrypt(c.contactEnc) } : null,
    idType: dec(c.idTypeEnc) ?? '',
    idNumber: dec(c.idNumberEnc) ?? '',
    employer: dec(c.employerEnc) ?? '',
    monthlyIncome: income === null ? null : Number(income),
    createdAt: c.createdAt.getTime(),
    anonymized: c.anonymizedAt !== null,
  };
}

function clientColumns(deps: Deps, b: ClientBody) {
  const enc = deps.crypto.encryptOptional;
  return {
    branchId: b.branchId,
    firstName: b.firstName,
    middleName: b.middleName,
    lastName: b.lastName,
    birthDateEnc: enc(b.birthDate),
    addressEnc: enc(b.address),
    contactChannel: b.contact?.channel ?? null,
    contactEnc: enc(b.contact?.destination),
    contactLookup: b.contact ? deps.crypto.lookup(b.contact.destination) : null,
    idTypeEnc: enc(b.idType),
    idNumberEnc: enc(b.idNumber),
    employerEnc: enc(b.employer),
    monthlyIncomeEnc: enc(b.monthlyIncome === null ? null : String(b.monthlyIncome)),
  };
}

export async function branchCode(db: Db, branchId: string): Promise<string> {
  const [b] = await db.select({ code: branches.code, active: branches.active }).from(branches).where(eq(branches.id, branchId)).limit(1);
  if (!b) throw notFound('Branch not found');
  return b.code;
}

/** @throws not_found when missing or in a branch the user cannot see */
export async function getClientRow(db: Db, user: SessionUser, id: string): Promise<ClientRow> {
  const [c] = await db.select().from(clients).where(eq(clients.id, id)).limit(1);
  if (!c || !canSeeBranch(user, c.branchId)) throw notFound('Client not found');
  return c;
}

export async function getClient(deps: Deps, user: SessionUser, id: string): Promise<ClientDto> {
  return toClientDto(deps, await getClientRow(deps.db, user, id));
}

export async function clientSummaries(db: Db, ids: string[]): Promise<Map<string, ClientSummaryDto>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(clients)
    .where(inArray(clients.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, toClientSummary(r)]));
}

export async function searchClients(db: Db, user: SessionUser, q: string, limit = 50): Promise<ClientSummaryDto[]> {
  const term = q.trim();
  const conditions: (SQL | undefined)[] = [user.branchId ? eq(clients.branchId, user.branchId) : undefined];
  if (term) {
    const like = `%${term.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    conditions.push(or(ilike(clients.lastName, like), ilike(clients.firstName, like), ilike(clients.clientNo, like)));
  }
  const rows = await db
    .select()
    .from(clients)
    .where(and(...conditions))
    .orderBy(asc(clients.lastName), asc(clients.firstName))
    .limit(limit);
  return rows.map(toClientSummary);
}

async function contactTaken(db: Db, lookup: string | null, exceptId?: string) {
  if (!lookup) return false;
  const [row] = await db.select({ id: clients.id }).from(clients).where(eq(clients.contactLookup, lookup)).limit(1);
  return !!row && row.id !== exceptId;
}

export async function createClient(deps: Deps, user: SessionUser, body: ClientBody): Promise<ClientDto> {
  if (!canSeeBranch(user, body.branchId)) throw notFound('Branch not found');
  const values = clientColumns(deps, body);
  if (await contactTaken(deps.db, values.contactLookup)) throw conflict('Another client already uses that contact');
  const now = new Date(deps.clock());
  return deps.db.transaction(async (tx) => {
    const code = await branchCode(tx, body.branchId);
    const clientNo = formatNumber(code, await nextValue(tx, `client:${code}`));
    const [row] = await tx
      .insert(clients)
      .values({ ...values, clientNo, createdBy: user.id, createdAt: now })
      .returning();
    await writeAudit(
      tx,
      [{ actorId: user.id, action: 'client.created', entityType: 'client', entityId: row!.id, data: { clientNo } }],
      now,
    );
    return toClientDto(deps, row!);
  });
}

/** A client's branch is fixed once created */
export async function updateClient(deps: Deps, user: SessionUser, id: string, body: ClientBody): Promise<ClientDto> {
  const existing = await getClientRow(deps.db, user, id);
  if (existing.anonymizedAt) throw conflict('This client’s personal data was erased');
  const values = clientColumns(deps, { ...body, branchId: existing.branchId });
  if (await contactTaken(deps.db, values.contactLookup, id)) throw conflict('Another client already uses that contact');
  const now = new Date(deps.clock());
  return deps.db.transaction(async (tx) => {
    const [row] = await tx.update(clients).set(values).where(eq(clients.id, id)).returning();
    await writeAudit(tx, [{ actorId: user.id, action: 'client.updated', entityType: 'client', entityId: id, data: {} }], now);
    return toClientDto(deps, row!);
  });
}
