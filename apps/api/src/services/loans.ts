// Every loan change goes through `runLoanAction`: load, apply a domain rule to a
// copy, then in one transaction save it, append audit entries, apply side
// effects (scores) and write notifications. A concurrent change is retried once.

import {
  DomainError,
  amounts,
  apply,
  canClaimCollateral,
  canMarkDefaulted,
  hasOpenContest,
  nextAction,
  notFound,
  viewerOf,
  type Loan,
  type Viewer,
} from '@lendify/domain';
import { findLoan, saveLoan, writeAudit, type Db } from '@lendify/db';
import type { SessionUser } from '../auth.ts';
import { isStaff } from '../auth.ts';
import type { Deps } from '../context.ts';
import type { LoanDetailDto, LoanDto, LoanSummaryDto, PersonDto } from '../dto.ts';
import { insertNotices, queueMessages, type Notice } from './notify.ts';
import { publicProfile } from './users.ts';

export interface ActionContext<T> {
  tx: Db;
  before: Loan;
  after: Loan;
  result: T;
  now: number;
}

export interface ActionOptions {
  /** Staff may act on loans they are not party to (contest resolution) */
  staff?: boolean;
}

export async function runLoanAction<T>(
  deps: Deps,
  /** 'system' is the scheduled sweep */
  actor: SessionUser | 'system',
  loanId: string,
  rule: (draft: Loan, now: number) => T,
  effects: (ctx: ActionContext<T>) => Promise<Notice[]> | Notice[] = () => [],
  options: ActionOptions = {},
): Promise<{ loan: Loan; result: T }> {
  for (let attempt = 0; ; attempt++) {
    const now = deps.clock();
    const stored = await findLoan(deps.db, loanId);
    // People who are not party to a loan learn nothing about it, not even that it exists
    if (!stored) throw notFound('Loan not found');
    if (actor !== 'system' && viewerOf(stored.loan, actor.id, !!options.staff && isStaff(actor)) === null) throw notFound('Loan not found');
    const { loan: after, result } = apply(stored.loan, (d) => rule(d, now));
    try {
      const notices = await deps.db.transaction(async (tx) => {
        await saveLoan(tx, stored.loan, after, stored.version);
        await writeAudit(
          tx,
          after.events.slice(stored.loan.events.length).map((e) => ({
            actorId: e.by,
            action: `loan.${e.kind.type}`,
            entityType: 'loan',
            entityId: loanId,
            data: { ...e.kind },
          })),
          new Date(now),
        );
        const out = await effects({ tx, before: stored.loan, after, result, now });
        await insertNotices(tx, out, now);
        return out;
      });
      await queueMessages(deps, notices);
      return { loan: after, result };
    } catch (e) {
      const raced = e instanceof DomainError && e.kind === 'conflict' && e.message.startsWith('This loan was just changed');
      if (raced && attempt === 0) continue;
      throw e;
    }
  }
}

export function toLoanDto(l: Loan): LoanDto {
  return {
    id: l.id,
    amount: l.amount,
    rateBp: l.rateBp,
    durationDays: l.durationDays,
    purpose: l.purpose,
    collateral: l.collateral,
    status: l.status,
    createdAt: l.createdAt,
    acceptedAt: l.acceptedAt,
    dueAt: l.dueAt,
    termsHash: l.termsHash,
    borrowerSignedAt: l.borrowerSignedAt,
    lenderSignedAt: l.lenderSignedAt,
    repayments: l.repayments.map((r) => ({
      index: r.index,
      amount: r.amount,
      method: r.method,
      note: r.note,
      hasReceipt: r.receiptKey !== null,
      receiptSha256: r.receiptSha256,
      submittedAt: r.submittedAt,
      status: r.status,
      responseNote: r.responseNote,
      respondedAt: r.respondedAt,
      contest: r.contest
        ? {
            reason: r.contest.reason,
            openedAt: r.contest.openedAt,
            resolvedAt: r.contest.resolvedAt,
            outcome: r.contest.outcome,
            resolutionNote: r.contest.resolutionNote,
          }
        : null,
    })),
    events: l.events,
  };
}

export function toSummary(l: Loan, viewer: Viewer, counterparty: PersonDto, now: number): LoanSummaryDto {
  return {
    id: l.id,
    viewer,
    counterparty,
    amount: l.amount,
    rateBp: l.rateBp,
    durationDays: l.durationDays,
    purpose: l.purpose,
    status: l.status,
    createdAt: l.createdAt,
    dueAt: l.dueAt,
    amounts: amounts(l, now),
    nextAction: nextAction(l, viewer, now),
  };
}

export async function toDetail(deps: Deps, l: Loan, viewer: Viewer, userId: string): Promise<LoanDetailDto> {
  const now = deps.clock();
  const [borrower, lender] = await Promise.all([publicProfile(deps.db, l.borrowerId, now), publicProfile(deps.db, l.lenderId, now)]);
  return {
    loan: toLoanDto(l),
    viewer,
    amounts: amounts(l, now),
    borrower,
    lender,
    nextAction: nextAction(l, viewer, now),
    canMarkDefaulted: canMarkDefaulted(l, userId, now),
    canClaimCollateral: canClaimCollateral(l, userId, now),
    hasOpenContest: hasOpenContest(l),
  };
}
