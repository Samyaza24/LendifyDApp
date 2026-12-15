// Loan aggregate persistence: loan row, collateral, co-makers, schedule, payments and events.
// Saves use optimistic locking on `version`.

import {
  conflict,
  ledger,
  unpaid,
  type CivilDate,
  type Collateral,
  type Installment,
  type Loan,
  type LoanEvent,
  type LoanStatus,
  type Payment,
} from '@lendify/domain';
import { and, asc, desc, eq, gt, gte, inArray, lt, or, type SQL } from 'drizzle-orm';
import type { Db } from './client.ts';
import { collateral, installments, loanCoMakers, loanEvents, loans, payments } from './schema.ts';

export type LoanRow = typeof loans.$inferSelect;
type CollateralRow = typeof collateral.$inferSelect;
type PaymentRow = typeof payments.$inferSelect;
type InstallmentRow = typeof installments.$inferSelect;
type EventRow = typeof loanEvents.$inferSelect;

const ms = (d: Date | null) => (d === null ? null : d.getTime());
const date = (n: number | null) => (n === null ? null : new Date(n));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export interface StoredLoan {
  loan: Loan;
  version: number;
  loanNo: string;
  collectorId: string | null;
}

function toCollateral(r: CollateralRow): Collateral {
  return {
    kind: r.kind,
    description: r.description,
    documentRef: r.documentRef,
    appraisedValue: r.appraisedValue,
    appraisedBy: r.appraisedBy,
    appraisedAt: ms(r.appraisedAt),
    status: r.status,
  };
}

function toPayment(r: PaymentRow): Payment {
  return {
    index: r.idx,
    date: r.date,
    amount: r.amount,
    method: r.method,
    reference: r.reference,
    receiptNo: r.receiptNo,
    rebate: r.rebate,
    status: r.status,
    postedBy: r.postedBy,
    postedAt: r.postedAt.getTime(),
    remittedBy: r.remittedBy,
    remittedAt: ms(r.remittedAt),
    reversedBy: r.reversedBy,
    reversedAt: ms(r.reversedAt),
    reverseReason: r.reverseReason,
  };
}

function toInstallment(r: InstallmentRow): Installment {
  return { number: r.number, dueDate: r.dueDate, principal: r.principal, interest: r.interest, amount: r.principal + r.interest };
}

interface Parts {
  collateral: CollateralRow[];
  coMakers: { loanId: string; clientId: string; position: number }[];
  installments: InstallmentRow[];
  payments: PaymentRow[];
  events: EventRow[];
}

function toLoan(row: LoanRow, p: Parts): Loan {
  const c = p.collateral.find((x) => x.loanId === row.id);
  return {
    id: row.id,
    clientId: row.clientId,
    branchId: row.branchId,
    terms: row.terms,
    purpose: row.purpose,
    collateral: c ? toCollateral(c) : null,
    coMakerIds: p.coMakers
      .filter((x) => x.loanId === row.id)
      .sort((a, b) => a.position - b.position)
      .map((x) => x.clientId),
    creditNotes: row.creditNotes,
    restructureOf: row.restructureOf,
    status: row.status,
    preparedBy: row.preparedBy,
    createdAt: row.createdAt.getTime(),
    submittedAt: ms(row.submittedAt),
    approvedBy: row.approvedBy,
    approvedAt: ms(row.approvedAt),
    releaseDate: row.releaseDate,
    schedule: p.installments.filter((x) => x.loanId === row.id).map(toInstallment),
    termsHash: row.termsHash,
    signedAt: ms(row.signedAt),
    release:
      row.releaseMethod && row.releasedBy && row.releasedAt
        ? { method: row.releaseMethod, reference: row.releaseReference ?? '', by: row.releasedBy, at: row.releasedAt.getTime() }
        : null,
    payments: p.payments.filter((x) => x.loanId === row.id).map(toPayment),
    closedAt: ms(row.closedAt),
    events: p.events.filter((x) => x.loanId === row.id).map((e): LoanEvent => ({ at: e.at.getTime(), by: e.by, kind: e.kind })),
  };
}

/** Balances derived from the ledger, stored on the row for lists and reports */
export function snapshotOf(loan: Loan, today: CivilDate) {
  if ((loan.status !== 'active' && loan.status !== 'written_off') || !loan.releaseDate) {
    return { snapshotDate: today, principalBalance: 0, outstanding: 0, dueNow: 0, dpd: 0, nextDueDate: null };
  }
  const l = ledger(loan, today);
  return {
    snapshotDate: today,
    principalBalance: l.principalBalance,
    outstanding: l.outstanding,
    dueNow: l.dueNow,
    dpd: l.dpd,
    nextDueDate: l.installments.find((i) => unpaid(i) > 0)?.dueDate ?? null,
  };
}

function loanColumns(l: Loan, today: CivilDate) {
  return {
    clientId: l.clientId,
    branchId: l.branchId,
    productId: l.terms.productId,
    terms: l.terms,
    principal: l.terms.principal,
    purpose: l.purpose,
    creditNotes: l.creditNotes,
    restructureOf: l.restructureOf,
    status: l.status,
    preparedBy: l.preparedBy,
    createdAt: new Date(l.createdAt),
    submittedAt: date(l.submittedAt),
    approvedBy: l.approvedBy,
    approvedAt: date(l.approvedAt),
    releaseDate: l.releaseDate,
    termsHash: l.termsHash,
    signedAt: date(l.signedAt),
    releaseMethod: l.release?.method ?? null,
    releaseReference: l.release?.reference ?? null,
    releasedBy: l.release?.by ?? null,
    releasedAt: date(l.release?.at ?? null),
    closedAt: date(l.closedAt),
    ...snapshotOf(l, today),
  };
}

function collateralColumns(loanId: string, c: Collateral) {
  return { loanId, ...c, appraisedAt: date(c.appraisedAt) };
}

function paymentColumns(loanId: string, p: Payment) {
  return {
    loanId,
    idx: p.index,
    date: p.date,
    amount: p.amount,
    method: p.method,
    reference: p.reference,
    receiptNo: p.receiptNo,
    rebate: p.rebate,
    status: p.status,
    postedBy: p.postedBy,
    postedAt: new Date(p.postedAt),
    remittedBy: p.remittedBy,
    remittedAt: date(p.remittedAt),
    reversedBy: p.reversedBy,
    reversedAt: date(p.reversedAt),
    reverseReason: p.reverseReason,
  };
}

async function hydrate(db: Db, rows: LoanRow[]): Promise<StoredLoan[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [c, cm, inst, pays, events] = await Promise.all([
    db.select().from(collateral).where(inArray(collateral.loanId, ids)),
    db.select().from(loanCoMakers).where(inArray(loanCoMakers.loanId, ids)),
    db.select().from(installments).where(inArray(installments.loanId, ids)).orderBy(asc(installments.number)),
    db.select().from(payments).where(inArray(payments.loanId, ids)).orderBy(asc(payments.idx)),
    db.select().from(loanEvents).where(inArray(loanEvents.loanId, ids)).orderBy(asc(loanEvents.seq)),
  ]);
  const parts: Parts = { collateral: c, coMakers: cm, installments: inst, payments: pays, events };
  return rows.map((row) => ({ loan: toLoan(row, parts), version: row.version, loanNo: row.loanNo, collectorId: row.collectorId }));
}

export async function findLoan(db: Db, id: string): Promise<StoredLoan | null> {
  const rows = await db.select().from(loans).where(eq(loans.id, id)).limit(1);
  return (await hydrate(db, rows))[0] ?? null;
}

export async function findLoans(db: Db, ids: string[]): Promise<StoredLoan[]> {
  if (ids.length === 0) return [];
  return hydrate(db, await db.select().from(loans).where(inArray(loans.id, ids)));
}

async function insertEvents(tx: Db, loan: Loan, from: number) {
  const fresh = loan.events.slice(from);
  if (fresh.length === 0) return;
  await tx.insert(loanEvents).values(fresh.map((e, i) => ({ loanId: loan.id, seq: from + i, at: new Date(e.at), by: e.by, kind: e.kind })));
}

async function replaceCoMakers(tx: Db, loan: Loan) {
  await tx.delete(loanCoMakers).where(eq(loanCoMakers.loanId, loan.id));
  if (loan.coMakerIds.length === 0) return;
  await tx.insert(loanCoMakers).values(loan.coMakerIds.map((clientId, position) => ({ loanId: loan.id, clientId, position })));
}

async function replaceSchedule(tx: Db, loan: Loan) {
  await tx.delete(installments).where(eq(installments.loanId, loan.id));
  if (loan.schedule.length === 0) return;
  await tx
    .insert(installments)
    .values(
      loan.schedule.map((i) => ({ loanId: loan.id, number: i.number, dueDate: i.dueDate, principal: i.principal, interest: i.interest })),
    );
}

export async function insertLoan(tx: Db, loan: Loan, meta: { loanNo: string; today: CivilDate }): Promise<void> {
  await tx.insert(loans).values({ id: loan.id, loanNo: meta.loanNo, ...loanColumns(loan, meta.today) });
  if (loan.collateral) await tx.insert(collateral).values(collateralColumns(loan.id, loan.collateral));
  await replaceCoMakers(tx, loan);
  await replaceSchedule(tx, loan);
  for (const p of loan.payments) await tx.insert(payments).values(paymentColumns(loan.id, p));
  await insertEvents(tx, loan, 0);
}

/** Persist a rule's result. @throws DomainError `conflict` if the loan changed since `version` was read. */
export async function saveLoan(tx: Db, before: Loan, after: Loan, version: number, today: CivilDate): Promise<void> {
  const updated = await tx
    .update(loans)
    .set({ ...loanColumns(after, today), version: version + 1 })
    .where(and(eq(loans.id, after.id), eq(loans.version, version)))
    .returning({ id: loans.id });
  if (updated.length === 0) throw conflict('This loan was just changed by someone else. Reload and try again.');

  if (!same(before.collateral, after.collateral)) {
    if (after.collateral) {
      const values = collateralColumns(after.id, after.collateral);
      await tx.insert(collateral).values(values).onConflictDoUpdate({ target: collateral.loanId, set: values });
    } else {
      await tx.delete(collateral).where(eq(collateral.loanId, after.id));
    }
  }
  if (!same(before.coMakerIds, after.coMakerIds)) await replaceCoMakers(tx, after);
  if (!same(before.schedule, after.schedule)) await replaceSchedule(tx, after);
  for (const p of after.payments) {
    if (same(before.payments[p.index], p)) continue;
    const values = paymentColumns(after.id, p);
    await tx
      .insert(payments)
      .values(values)
      .onConflictDoUpdate({ target: [payments.loanId, payments.idx], set: values });
  }
  await insertEvents(tx, after, before.events.length);
}

/** Refresh the stored balances without changing the loan (nightly sweep) */
export async function refreshSnapshot(db: Db, loan: Loan, today: CivilDate): Promise<void> {
  await db.update(loans).set(snapshotOf(loan, today)).where(eq(loans.id, loan.id));
}

export async function setCollector(db: Db, loanId: string, collectorId: string | null): Promise<void> {
  await db.update(loans).set({ collectorId }).where(eq(loans.id, loanId));
}

export interface LoanFilter {
  branchId?: string;
  clientId?: string;
  collectorId?: string;
  preparedBy?: string;
  status?: LoanStatus[];
  minDpd?: number;
}

export interface LoanRowPage {
  items: LoanRow[];
  /** Null when there are no more */
  nextCursor: string | null;
}

/** Loan rows (without payments or history), newest first */
export async function listLoans(db: Db, filter: LoanFilter, opts: { limit?: number; cursor?: string | null } = {}): Promise<LoanRowPage> {
  const limit = Math.min(opts.limit ?? 50, 200);
  const conditions: (SQL | undefined)[] = [
    filter.branchId ? eq(loans.branchId, filter.branchId) : undefined,
    filter.clientId ? eq(loans.clientId, filter.clientId) : undefined,
    filter.collectorId ? eq(loans.collectorId, filter.collectorId) : undefined,
    filter.preparedBy ? eq(loans.preparedBy, filter.preparedBy) : undefined,
    filter.status?.length ? inArray(loans.status, filter.status) : undefined,
    filter.minDpd !== undefined ? gte(loans.dpd, filter.minDpd) : undefined,
  ];
  if (opts.cursor) {
    const [at, id] = opts.cursor.split('|');
    const t = new Date(Number(at));
    conditions.push(or(lt(loans.createdAt, t), and(eq(loans.createdAt, t), lt(loans.id, id!))));
  }
  const rows = await db
    .select()
    .from(loans)
    .where(and(...conditions))
    .orderBy(desc(loans.createdAt), desc(loans.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { items: page, nextCursor: rows.length > limit && last ? `${last.createdAt.getTime()}|${last.id}` : null };
}

/** IDs of active and written-off loans after `afterId`, for batch jobs */
export async function openLoanIds(db: Db, afterId: string | null, limit: number): Promise<string[]> {
  const rows = await db
    .select({ id: loans.id })
    .from(loans)
    .where(and(inArray(loans.status, ['active', 'written_off']), afterId ? gt(loans.id, afterId) : undefined))
    .orderBy(asc(loans.id))
    .limit(limit);
  return rows.map((r) => r.id);
}
