// Loan changes run through `runLoanAction`: load, then in one transaction run `prepare`, apply the
// domain rule to a copy, save it, append audit entries and run side effects. Messages are queued
// after commit. A concurrent change is retried once.

import { randomUUID } from 'node:crypto';
import {
  DomainError,
  apply,
  disclose,
  invalid,
  ledger,
  newApplication,
  notFound,
  payoffQuote,
  yearMonthDay,
  type CivilDate,
  type Loan,
  type NewApplication,
} from '@lendify/domain';
import {
  documents,
  findLoan,
  findProduct,
  formatNumber,
  insertLoan,
  nextValue,
  saveLoan,
  writeAudit,
  type Db,
  type LoanRow,
  type StoredLoan,
} from '@lendify/db';
import { desc, eq } from 'drizzle-orm';
import { canSeeBranch, type SessionUser } from '../auth.ts';
import { todayOf, type Deps } from '../context.ts';
import type { ClientSummaryDto, DocumentDto, LoanDetailDto, LoanSummaryDto } from '../dto.ts';
import { branchCode, clientSummaries, getClientRow } from './clients.ts';
import { insertNotices, queueMessages, type Notice, type Outbound } from './notify.ts';
import { staffNames } from './staff.ts';

export interface RuleContext<P> {
  now: number;
  today: CivilDate;
  prepared: P;
}

export interface EffectContext<T> {
  tx: Db;
  before: Loan;
  after: Loan;
  stored: StoredLoan;
  result: T;
  now: number;
  today: CivilDate;
}

export interface Effects {
  notices?: Notice[];
  messages?: Outbound[];
}

export interface ActionSpec<T, P> {
  /** Runs inside the transaction before the rule, e.g. to take the next receipt number */
  prepare?: (tx: Db, stored: StoredLoan) => Promise<P>;
  rule: (draft: Loan, ctx: RuleContext<P>) => T;
  effects?: (ctx: EffectContext<T>) => Promise<Effects> | Effects;
}

export async function loadLoan(db: Db, user: SessionUser | 'system', loanId: string): Promise<StoredLoan> {
  const stored = await findLoan(db, loanId);
  if (!stored || (user !== 'system' && !canSeeBranch(user, stored.loan.branchId))) throw notFound('Loan not found');
  return stored;
}

function auditEntries(before: Loan, after: Loan) {
  return after.events.slice(before.events.length).map((e) => ({
    actorId: e.by,
    action: `loan.${e.kind.type}`,
    entityType: 'loan',
    entityId: after.id,
    data: { ...e.kind },
  }));
}

export async function runLoanAction<T, P = undefined>(
  deps: Deps,
  user: SessionUser | 'system',
  loanId: string,
  spec: ActionSpec<T, P>,
): Promise<{ loan: Loan; result: T }> {
  for (let attempt = 0; ; attempt++) {
    const stored = await loadLoan(deps.db, user, loanId);
    const now = deps.clock();
    const today = todayOf(deps);
    try {
      const out = await deps.db.transaction(async (tx) => {
        const prepared = (spec.prepare ? await spec.prepare(tx, stored) : undefined) as P;
        const { loan: after, result } = apply(stored.loan, (d) => spec.rule(d, { now, today, prepared }));
        await saveLoan(tx, stored.loan, after, stored.version, today);
        await writeAudit(tx, auditEntries(stored.loan, after), new Date(now));
        const effects = (await spec.effects?.({ tx, before: stored.loan, after, stored, result, now, today })) ?? {};
        await insertNotices(tx, effects.notices ?? [], now);
        return { after, result, messages: effects.messages ?? [] };
      });
      await queueMessages(deps, out.messages);
      return { loan: out.after, result: out.result };
    } catch (e) {
      const raced = e instanceof DomainError && e.kind === 'conflict' && e.message.startsWith('This loan was just changed');
      if (raced && attempt === 0) continue;
      throw e;
    }
  }
}

/** Apply a rule to another loan inside the caller's transaction */
export async function applyInTx(tx: Db, loanId: string, rule: (draft: Loan) => void, now: number, today: CivilDate): Promise<Loan> {
  const stored = await findLoan(tx, loanId);
  if (!stored) throw notFound('Loan not found');
  const { loan: after } = apply(stored.loan, rule);
  await saveLoan(tx, stored.loan, after, stored.version, today);
  await writeAudit(tx, auditEntries(stored.loan, after), new Date(now));
  return after;
}

export interface ApplicationRequest {
  clientId: string;
  productId: string;
  principal: number;
  installments: number;
  purpose: string;
  collateral: NewApplication['collateral'];
  coMakerIds: string[];
  restructureOf?: string | null;
}

/** Create a draft application with the next loan number for the client's branch */
export async function createApplication(deps: Deps, user: SessionUser, body: ApplicationRequest): Promise<StoredLoan> {
  const client = await getClientRow(deps.db, user, body.clientId);
  for (const id of body.coMakerIds) await getClientRow(deps.db, user, id);
  const product = await findProduct(deps.db, body.productId);
  if (!product) throw invalid('Choose a loan product');
  const now = deps.clock();
  const today = todayOf(deps);
  const loan = newApplication(
    randomUUID(),
    {
      clientId: client.id,
      branchId: client.branchId,
      principal: body.principal,
      installments: body.installments,
      purpose: body.purpose,
      collateral: body.collateral,
      coMakerIds: body.coMakerIds,
      restructureOf: body.restructureOf ?? null,
    },
    product,
    user,
    now,
  );
  await deps.db.transaction(async (tx) => {
    const code = await branchCode(tx, loan.branchId);
    const [year] = yearMonthDay(today);
    const loanNo = formatNumber(code, year, await nextValue(tx, `loan:${code}:${year}`));
    await insertLoan(tx, loan, { loanNo, today });
    await writeAudit(tx, auditEntries({ ...loan, events: [] }, loan), new Date(now));
  });
  return (await findLoan(deps.db, loan.id))!;
}

/** A new application for the remaining balance of an active loan, released by `restructure` */
export async function createRestructure(
  deps: Deps,
  user: SessionUser,
  loanId: string,
  body: Pick<ApplicationRequest, 'productId' | 'installments' | 'purpose'>,
): Promise<StoredLoan> {
  const old = await loadLoan(deps.db, user, loanId);
  if (old.loan.status !== 'active') throw invalid('Only active loans can be restructured');
  const { outstanding } = ledger(old.loan, todayOf(deps));
  return createApplication(deps, user, {
    clientId: old.loan.clientId,
    productId: body.productId,
    principal: outstanding,
    installments: body.installments,
    purpose: body.purpose || `Restructure of ${old.loanNo}`,
    collateral: old.loan.collateral
      ? { kind: old.loan.collateral.kind, description: old.loan.collateral.description, documentRef: old.loan.collateral.documentRef }
      : null,
    coMakerIds: old.loan.coMakerIds,
    restructureOf: old.loan.id,
  });
}

export async function receiptNumber(tx: Db, branchId: string): Promise<string> {
  const code = await branchCode(tx, branchId);
  return formatNumber('AR', code, await nextValue(tx, `receipt:${code}`));
}

export function toSummary(row: LoanRow, client: ClientSummaryDto | undefined): LoanSummaryDto {
  return {
    id: row.id,
    loanNo: row.loanNo,
    client: client ?? { id: row.clientId, clientNo: '', branchId: row.branchId, name: '' },
    branchId: row.branchId,
    productName: row.terms.productName,
    principal: row.principal,
    status: row.status,
    createdAt: row.createdAt.getTime(),
    releaseDate: row.releaseDate,
    outstanding: row.outstanding,
    dueNow: row.dueNow,
    dpd: row.dpd,
    nextDueDate: row.nextDueDate,
    collectorId: row.collectorId,
  };
}

export async function toSummaries(db: Db, rows: LoanRow[]): Promise<LoanSummaryDto[]> {
  const names = await clientSummaries(
    db,
    rows.map((r) => r.clientId),
  );
  return rows.map((r) => toSummary(r, names.get(r.clientId)));
}

export async function loanDocuments(db: Db, loanId: string): Promise<DocumentDto[]> {
  const rows = await db.select().from(documents).where(eq(documents.loanId, loanId)).orderBy(desc(documents.createdAt));
  return rows.map((d) => ({
    id: d.id,
    kind: d.kind,
    contentType: d.contentType,
    sha256: d.sha256,
    size: d.size,
    uploadedBy: d.uploadedBy,
    createdAt: d.createdAt.getTime(),
  }));
}

export async function toDetail(deps: Deps, stored: StoredLoan): Promise<LoanDetailDto> {
  const { loan } = stored;
  const today = todayOf(deps);
  const released = loan.release !== null;
  const people = await clientSummaries(deps.db, [loan.clientId, ...loan.coMakerIds]);
  const docs = await loanDocuments(deps.db, loan.id);
  const names = await staffNames(deps.db, [
    loan.preparedBy,
    loan.approvedBy,
    loan.release?.by,
    stored.collectorId,
    loan.collateral?.appraisedBy,
    ...loan.payments.flatMap((p) => [p.postedBy, p.remittedBy, p.reversedBy]),
    ...loan.events.map((e) => e.by),
    ...docs.map((d) => d.uploadedBy),
  ]);
  return {
    loanNo: stored.loanNo,
    collectorId: stored.collectorId,
    loan,
    client: people.get(loan.clientId)!,
    coMakers: loan.coMakerIds.map((id) => people.get(id)!),
    today,
    ledger: released ? ledger(loan, today) : null,
    disclosure: loan.releaseDate && loan.schedule.length ? disclose(loan.terms, loan.releaseDate, loan.schedule) : null,
    payoff: loan.status === 'active' ? payoffQuote(loan, today) : null,
    documents: docs,
    staffNames: names,
  };
}
