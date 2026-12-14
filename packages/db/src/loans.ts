// Loads and saves the Loan aggregate (loan row + repayments + events). Saves are
// optimistic: they only apply if nobody else changed the loan since it was read.

import { conflict, type Loan, type LoanEvent, type LoanStatus, type Repayment } from '@lendify/domain';
import { and, asc, desc, eq, inArray, lt, or } from 'drizzle-orm';
import type { Db } from './client.ts';
import { installments, loanEvents, loans, repayments } from './schema.ts';

type LoanRow = typeof loans.$inferSelect;
type RepaymentRow = typeof repayments.$inferSelect;

const ms = (d: Date | null) => (d === null ? null : d.getTime());
const date = (n: number | null) => (n === null ? null : new Date(n));

export interface StoredLoan {
  loan: Loan;
  version: number;
}

function toRepayment(r: RepaymentRow): Repayment {
  return {
    index: r.idx,
    amount: r.amount,
    method: r.method,
    note: r.note,
    receiptKey: r.receiptKey,
    receiptSha256: r.receiptSha256,
    submittedAt: r.submittedAt.getTime(),
    status: r.status,
    responseNote: r.responseNote,
    respondedAt: ms(r.respondedAt),
    contest: r.contestOpenedAt
      ? {
          reason: r.contestReason ?? '',
          openedAt: r.contestOpenedAt.getTime(),
          resolvedAt: ms(r.contestResolvedAt),
          outcome: r.contestOutcome,
          resolvedBy: r.contestResolvedBy,
          resolutionNote: r.contestResolutionNote,
        }
      : null,
  };
}

function toLoan(row: LoanRow, reps: RepaymentRow[], events: { at: Date; by: string; kind: LoanEvent['kind'] }[]): Loan {
  return {
    id: row.id,
    borrowerId: row.borrowerId,
    lenderId: row.lenderId,
    amount: row.amount,
    rateBp: row.rateBp,
    durationDays: row.durationDays,
    purpose: row.purpose,
    collateral:
      row.collateralKind && row.collateralState
        ? {
            kind: row.collateralKind,
            description: row.collateralDescription ?? '',
            value: row.collateralValue ?? 0,
            state: row.collateralState,
          }
        : null,
    status: row.status,
    createdAt: row.createdAt.getTime(),
    acceptedAt: ms(row.acceptedAt),
    dueAt: ms(row.dueAt),
    termsHash: row.termsHash,
    borrowerSignedAt: ms(row.borrowerSignedAt),
    lenderSignedAt: ms(row.lenderSignedAt),
    repayments: reps.map(toRepayment),
    events: events.map((e) => ({ at: e.at.getTime(), by: e.by, kind: e.kind })),
  };
}

function loanColumns(l: Loan) {
  return {
    borrowerId: l.borrowerId,
    lenderId: l.lenderId,
    amount: l.amount,
    rateBp: l.rateBp,
    durationDays: l.durationDays,
    purpose: l.purpose,
    status: l.status,
    createdAt: new Date(l.createdAt),
    acceptedAt: date(l.acceptedAt),
    dueAt: date(l.dueAt),
    termsHash: l.termsHash,
    borrowerSignedAt: date(l.borrowerSignedAt),
    lenderSignedAt: date(l.lenderSignedAt),
    collateralKind: l.collateral?.kind ?? null,
    collateralDescription: l.collateral?.description ?? null,
    collateralValue: l.collateral?.value ?? null,
    collateralState: l.collateral?.state ?? null,
  };
}

function repaymentColumns(loanId: string, r: Repayment) {
  return {
    loanId,
    idx: r.index,
    amount: r.amount,
    method: r.method,
    note: r.note,
    receiptKey: r.receiptKey,
    receiptSha256: r.receiptSha256,
    submittedAt: new Date(r.submittedAt),
    status: r.status,
    responseNote: r.responseNote,
    respondedAt: date(r.respondedAt),
    contestReason: r.contest?.reason ?? null,
    contestOpenedAt: date(r.contest?.openedAt ?? null),
    contestResolvedAt: date(r.contest?.resolvedAt ?? null),
    contestOutcome: r.contest?.outcome ?? null,
    contestResolvedBy: r.contest?.resolvedBy ?? null,
    contestResolutionNote: r.contest?.resolutionNote ?? null,
  };
}

async function hydrate(db: Db, rows: LoanRow[]): Promise<StoredLoan[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [reps, events] = await Promise.all([
    db.select().from(repayments).where(inArray(repayments.loanId, ids)).orderBy(asc(repayments.idx)),
    db.select().from(loanEvents).where(inArray(loanEvents.loanId, ids)).orderBy(asc(loanEvents.seq)),
  ]);
  return rows.map((row) => ({
    loan: toLoan(
      row,
      reps.filter((r) => r.loanId === row.id),
      events.filter((e) => e.loanId === row.id),
    ),
    version: row.version,
  }));
}

export async function findLoan(db: Db, id: string): Promise<StoredLoan | null> {
  const rows = await db.select().from(loans).where(eq(loans.id, id)).limit(1);
  return (await hydrate(db, rows))[0] ?? null;
}

export async function insertLoan(tx: Db, loan: Loan): Promise<void> {
  await tx.insert(loans).values({ id: loan.id, ...loanColumns(loan) });
  await insertEvents(tx, loan, 0);
}

async function insertEvents(tx: Db, loan: Loan, from: number) {
  const fresh = loan.events.slice(from);
  if (fresh.length === 0) return;
  await tx.insert(loanEvents).values(fresh.map((e, i) => ({ loanId: loan.id, seq: from + i, at: new Date(e.at), by: e.by, kind: e.kind })));
}

/**
 * Persist a rule's result. Throws a conflict if the loan changed since `version`
 * was read; the caller can reload and retry.
 */
export async function saveLoan(tx: Db, before: Loan, after: Loan, version: number): Promise<void> {
  const updated = await tx
    .update(loans)
    .set({ ...loanColumns(after), version: version + 1 })
    .where(and(eq(loans.id, after.id), eq(loans.version, version)))
    .returning({ id: loans.id });
  if (updated.length === 0) throw conflict('This loan was just changed by someone else. Reload and try again.');

  for (const r of after.repayments) {
    const prev = before.repayments[r.index];
    if (prev && JSON.stringify(prev) === JSON.stringify(r)) continue;
    const values = repaymentColumns(after.id, r);
    await tx
      .insert(repayments)
      .values(values)
      .onConflictDoUpdate({ target: [repayments.loanId, repayments.idx], set: values });
  }
  await insertEvents(tx, after, before.events.length);

  // Keep the schedule in step with the single due date until installment plans exist
  if (after.dueAt !== null && before.dueAt === null) {
    await tx
      .insert(installments)
      .values({ loanId: after.id, number: 1, dueAt: new Date(after.dueAt), amount: 0 })
      .onConflictDoNothing();
  }
}

export interface LoanPage {
  items: StoredLoan[];
  /** Pass back to get the next page; null when there are no more */
  nextCursor: string | null;
}

/** Loans a user is party to, newest first, in pages */
export async function loansOf(
  db: Db,
  userId: string,
  opts: { limit?: number; cursor?: string | null; status?: LoanStatus[]; role?: 'borrower' | 'lender' } = {},
): Promise<LoanPage> {
  const limit = Math.min(opts.limit ?? 50, 200);
  const conditions = [
    opts.role === 'borrower'
      ? eq(loans.borrowerId, userId)
      : opts.role === 'lender'
        ? eq(loans.lenderId, userId)
        : or(eq(loans.borrowerId, userId), eq(loans.lenderId, userId)),
  ];
  if (opts.cursor) {
    const [at, id] = opts.cursor.split('|');
    conditions.push(or(lt(loans.createdAt, new Date(Number(at))), and(eq(loans.createdAt, new Date(Number(at))), lt(loans.id, id!))));
  }
  if (opts.status?.length) conditions.push(inArray(loans.status, opts.status));
  const rows = await db
    .select()
    .from(loans)
    .where(and(...conditions))
    .orderBy(desc(loans.createdAt), desc(loans.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: await hydrate(db, page),
    nextCursor: rows.length > limit && last ? `${last.createdAt.getTime()}|${last.id}` : null,
  };
}

/** Every loan a user is party to, for limits and track record (bounded by how many loans one person can have) */
export async function allLoansOf(db: Db, userId: string): Promise<Loan[]> {
  const rows = await db
    .select()
    .from(loans)
    .where(or(eq(loans.borrowerId, userId), eq(loans.lenderId, userId)));
  return (await hydrate(db, rows)).map((s) => s.loan);
}

/** IDs of loans the daily sweep must look at, in batches */
export async function sweepCandidates(db: Db, now: Date, pendingCutoff: Date, limit: number): Promise<string[]> {
  const rows = await db
    .select({ id: loans.id })
    .from(loans)
    .where(or(and(eq(loans.status, 'active'), lt(loans.dueAt, now)), and(eq(loans.status, 'pending'), lt(loans.createdAt, pendingCutoff))))
    .limit(limit);
  return rows.map((r) => r.id);
}
