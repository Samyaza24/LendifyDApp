// The loan lifecycle as pure functions. Each one checks who is acting and whether
// the move is allowed, then mutates the loan it is given and appends events.
// Callers pass a copy (see `apply`) and persist the result.
//
//   pending --accept--> funded --both sign--> active --fully repaid--> completed
//   pending --cancel--> cancelled     pending/funded --decline--> declined
//   funded  --cancel--> cancelled     pending --30 days--> expired
//   active  --past due--> overdue     active/overdue --default/claim--> defaulted

import { conflict, forbidden, invalid, notFound } from './errors.ts';
import {
  CLAIM_GRACE_MS,
  DAY_MS,
  DUE_SOON_MS,
  PENDING_EXPIRY_MS,
  acceptsRepayments,
  amounts,
  isPastDue,
  isUnsettled,
  owedAt,
  paidTotal,
  termTotal,
  unsettledTotal,
} from './money.ts';
import type { Centavos, CollateralKind, EventKind, Loan, Millis, NextAction, Party, Repayment, UserId, Viewer } from './types.ts';

export const MAX_EVENTS_PER_LOAN = 500;
export const MAX_REPAYMENTS_PER_LOAN = 100;
/** Pending or questioned at once */
export const MAX_UNSETTLED_PER_LOAN = 10;

/** Run a rule on a copy, so a failed rule never leaves a half-changed loan behind */
export function apply<T>(loan: Loan, rule: (draft: Loan) => T): { loan: Loan; result: T } {
  const draft = structuredClone(loan);
  const result = rule(draft);
  return { loan: draft, result };
}

function push(loan: Loan, by: UserId, kind: EventKind, now: Millis) {
  loan.events.push({ at: now, by, kind });
}

export interface NewLoanInput {
  lenderId: UserId;
  amount: Centavos;
  rateBp: number;
  durationDays: number;
  purpose: string;
  collateral: { kind: CollateralKind; description: string; value: Centavos } | null;
}

export function newLoan(id: string, borrowerId: UserId, input: NewLoanInput, now: Millis): Loan {
  const loan: Loan = {
    id,
    borrowerId,
    lenderId: input.lenderId,
    amount: input.amount,
    rateBp: input.rateBp,
    durationDays: input.durationDays,
    purpose: input.purpose.trim(),
    collateral: input.collateral
      ? { kind: input.collateral.kind, description: input.collateral.description.trim(), value: input.collateral.value, state: 'pledged' }
      : null,
    status: 'pending',
    createdAt: now,
    acceptedAt: null,
    dueAt: null,
    termsHash: null,
    borrowerSignedAt: null,
    lenderSignedAt: null,
    repayments: [],
    events: [],
  };
  push(loan, borrowerId, { type: 'requested' }, now);
  return loan;
}

/** Who the caller is on this loan, if they may see it at all */
export function viewerOf(loan: Loan, userId: UserId, isAdmin: boolean): Viewer | null {
  if (userId === loan.borrowerId) return 'borrower';
  if (userId === loan.lenderId) return 'lender';
  return isAdmin ? 'admin' : null;
}

function requireBorrower(loan: Loan, userId: UserId) {
  if (userId !== loan.borrowerId) throw forbidden('Only the borrower can do this');
}

function requireLender(loan: Loan, userId: UserId) {
  if (userId !== loan.lenderId) throw forbidden('Only the lender can do this');
}

export function isExpired(loan: Loan, now: Millis): boolean {
  return loan.status === 'pending' && now - loan.createdAt > PENDING_EXPIRY_MS;
}

/**
 * The exact terms both parties sign, as one canonical string. The caller hashes
 * it (SHA-256) when the lender accepts; any change to the terms changes the hash.
 */
export function canonicalTerms(loan: Loan): string {
  const c = loan.collateral;
  return [
    'lendify-terms-v2',
    `loan=${loan.id}`,
    `borrower=${loan.borrowerId}`,
    `lender=${loan.lenderId}`,
    `amount=${loan.amount}`,
    `rate_bp=${loan.rateBp}`,
    `days=${loan.durationDays}`,
    `due=${loan.dueAt ?? 0}`,
    `total=${termTotal(loan)}`,
    `collateral=${c ? `${c.kind}|${c.description}|${c.value}` : 'none'}`,
    `purpose=${loan.purpose}`,
  ].join('\n');
}

/** The lender accepts. The term starts now; `hashTerms` fixes what both will sign. */
export function accept(loan: Loan, userId: UserId, now: Millis, hashTerms: (canonical: string) => string): void {
  requireLender(loan, userId);
  if (loan.status !== 'pending') throw conflict('This request is no longer open');
  if (isExpired(loan, now)) throw conflict('This request has expired');
  loan.status = 'funded';
  loan.acceptedAt = now;
  loan.dueAt = now + loan.durationDays * DAY_MS;
  if (loan.collateral) loan.collateral.state = 'held';
  loan.termsHash = hashTerms(canonicalTerms(loan));
  push(loan, userId, { type: 'accepted' }, now);
}

function returnCollateral(loan: Loan, by: UserId, now: Millis) {
  if (loan.collateral?.state === 'held') {
    loan.collateral.state = 'returned';
    push(loan, by, { type: 'collateral_returned' }, now);
  }
}

/** Lender declines a request, or backs out of an accepted one before it is signed */
export function decline(loan: Loan, userId: UserId, reason: string, now: Millis): void {
  requireLender(loan, userId);
  if (loan.status !== 'pending' && loan.status !== 'funded') throw conflict('Only requests that are not yet active can be declined');
  loan.status = 'declined';
  push(loan, userId, { type: 'declined', reason: reason.trim() }, now);
  returnCollateral(loan, userId, now);
}

/** Borrower withdraws before the loan is active */
export function cancel(loan: Loan, userId: UserId, now: Millis): void {
  requireBorrower(loan, userId);
  if (loan.status !== 'pending' && loan.status !== 'funded') throw conflict('Only requests that are not yet active can be cancelled');
  loan.status = 'cancelled';
  push(loan, userId, { type: 'cancelled' }, now);
  returnCollateral(loan, userId, now);
}

/** Returns true when this signature activated the loan */
export function sign(loan: Loan, userId: UserId, termsHash: string, now: Millis): boolean {
  const viewer = viewerOf(loan, userId, false);
  if (viewer !== 'borrower' && viewer !== 'lender') throw forbidden('Only the borrower or lender can sign');
  if (loan.status !== 'funded') throw conflict('This loan is not waiting for signatures');
  if (loan.termsHash !== termsHash) throw conflict('The terms changed since you loaded them. Reload and review them again.');
  const party: Party = viewer;
  if (party === 'borrower' ? loan.borrowerSignedAt : loan.lenderSignedAt) throw conflict('You have already signed');
  if (party === 'borrower') loan.borrowerSignedAt = now;
  else loan.lenderSignedAt = now;
  push(loan, userId, { type: 'signed', party }, now);

  const activated = loan.borrowerSignedAt !== null && loan.lenderSignedAt !== null;
  if (activated) {
    loan.status = 'active';
    push(loan, userId, { type: 'activated' }, now);
  }
  return activated;
}

export function addNote(loan: Loan, userId: UserId, text: string, now: Millis): void {
  const viewer = viewerOf(loan, userId, false);
  if (!viewer) throw forbidden('Only the borrower or lender can add notes');
  if (!text.trim()) throw invalid('Note cannot be empty');
  if (loan.events.length >= MAX_EVENTS_PER_LOAN) throw conflict("This loan's history is full");
  push(loan, userId, { type: 'note', text: text.trim() }, now);
}

export interface RepaymentInput {
  amount: Centavos;
  method: string;
  note: string;
  receiptKey: string | null;
  receiptSha256: string | null;
}

/** Borrower logs a payment made outside the app; returns its index */
export function logRepayment(loan: Loan, userId: UserId, input: RepaymentInput, now: Millis): number {
  requireBorrower(loan, userId);
  if (!acceptsRepayments(loan)) throw conflict('This loan is not open for repayments');
  if (loan.repayments.length >= MAX_REPAYMENTS_PER_LOAN) throw conflict('This loan has reached its repayment limit');
  if (loan.repayments.filter((r) => isUnsettled(r.status)).length >= MAX_UNSETTLED_PER_LOAN) {
    throw conflict('Too many payments are waiting for the lender. Wait for a response.');
  }
  // Confirmed and still-unsettled payments both count against what is owed
  const owed = owedAt(loan, now);
  const committed = paidTotal(loan, 'confirmed') + unsettledTotal(loan);
  if (committed + input.amount > owed) {
    throw invalid(`That is more than is still owed. Remaining: ${formatPeso(Math.max(0, owed - committed))}`);
  }
  const index = loan.repayments.length;
  loan.repayments.push({
    index,
    amount: input.amount,
    method: input.method.trim(),
    note: input.note.trim(),
    receiptKey: input.receiptKey,
    receiptSha256: input.receiptSha256?.toLowerCase() ?? null,
    submittedAt: now,
    status: 'pending',
    responseNote: null,
    respondedAt: null,
    contest: null,
  });
  push(loan, userId, { type: 'repayment_logged', index, amount: input.amount }, now);
  return index;
}

function repaymentAt(loan: Loan, index: number): Repayment {
  const r = loan.repayments[index];
  if (!r) throw notFound('Payment not found');
  return r;
}

export interface Confirmed {
  amount: Centavos;
  /** This payment settled the loan */
  completed: boolean;
  /** Settled with every confirmed payment submitted on or before the due date */
  completedOnTime: boolean;
}

/** Mark the loan completed once confirmed payments cover what was owed when the last one was made */
function settleIfPaid(loan: Loan, by: UserId, settledAt: Millis, now: Millis): Omit<Confirmed, 'amount'> {
  if (paidTotal(loan, 'confirmed') < owedAt(loan, settledAt)) return { completed: false, completedOnTime: false };
  loan.status = 'completed';
  returnCollateral(loan, by, now);
  push(loan, by, { type: 'completed' }, now);
  const due = loan.dueAt;
  const onTime = due !== null && loan.repayments.every((r) => r.status !== 'confirmed' || r.submittedAt <= due);
  return { completed: true, completedOnTime: onTime };
}

export function confirmRepayment(loan: Loan, userId: UserId, index: number, note: string, now: Millis): Confirmed {
  if (!acceptsRepayments(loan)) throw conflict('This loan is not open for repayments');
  requireLender(loan, userId);
  const r = repaymentAt(loan, index);
  if (!isUnsettled(r.status)) throw conflict('This payment was already settled');
  r.status = 'confirmed';
  r.responseNote = note.trim() || null;
  r.respondedAt = now;
  push(loan, userId, { type: 'repayment_confirmed', index, amount: r.amount }, now);
  return { amount: r.amount, ...settleIfPaid(loan, userId, r.submittedAt, now) };
}

export function rejectRepayment(loan: Loan, userId: UserId, index: number, reason: string, now: Millis): void {
  requireLender(loan, userId);
  const r = repaymentAt(loan, index);
  if (!isUnsettled(r.status)) throw conflict('This payment was already settled');
  if (!reason.trim()) throw invalid('Give the borrower a reason');
  r.status = 'rejected';
  r.responseNote = reason.trim();
  r.respondedAt = now;
  push(loan, userId, { type: 'repayment_rejected', index, reason: reason.trim() }, now);
}

/** The lender asks about a pending payment; it can still be confirmed or rejected later */
export function questionRepayment(loan: Loan, userId: UserId, index: number, reason: string, now: Millis): void {
  requireLender(loan, userId);
  const r = repaymentAt(loan, index);
  if (r.status !== 'pending') throw conflict('Only pending payments can be questioned');
  if (!reason.trim()) throw invalid('Say what needs checking');
  r.status = 'questioned';
  r.responseNote = reason.trim();
  r.respondedAt = now;
  push(loan, userId, { type: 'repayment_questioned', index, reason: reason.trim() }, now);
}

export function hasOpenContest(loan: Loan): boolean {
  return loan.repayments.some((r) => r.contest !== null && r.contest.resolvedAt === null);
}

/** The borrower challenges a rejected payment. Default actions are blocked until it is resolved. */
export function contestRejection(loan: Loan, userId: UserId, index: number, reason: string, now: Millis): void {
  requireBorrower(loan, userId);
  const r = repaymentAt(loan, index);
  if (r.status !== 'rejected') throw conflict('Only rejected payments can be contested');
  if (r.contest) throw conflict('This payment has already been contested');
  if (!reason.trim()) throw invalid('Explain why the payment should count');
  r.contest = { reason: reason.trim(), openedAt: now, resolvedAt: null, outcome: null, resolvedBy: null, resolutionNote: null };
  push(loan, userId, { type: 'contest_opened', index, reason: reason.trim() }, now);
}

/** An administrator settles a contest. Siding with the borrower counts the payment as confirmed. */
export function resolveContest(
  loan: Loan,
  adminId: UserId,
  index: number,
  outcome: 'borrower' | 'lender',
  note: string,
  now: Millis,
): Confirmed | null {
  const r = repaymentAt(loan, index);
  if (!r.contest || r.contest.resolvedAt !== null) throw conflict('There is no open contest on this payment');
  if (!note.trim()) throw invalid('Record why you decided this way');
  r.contest = { ...r.contest, resolvedAt: now, outcome, resolvedBy: adminId, resolutionNote: note.trim() };
  push(loan, adminId, { type: 'contest_resolved', index, outcome, note: note.trim() }, now);
  if (outcome === 'lender') return null;
  r.status = 'confirmed';
  push(loan, adminId, { type: 'repayment_confirmed', index, amount: r.amount }, now);
  // A loan defaulted or completed meanwhile keeps its status; the payment still counts on the record
  if (!acceptsRepayments(loan)) return { amount: r.amount, completed: false, completedOnTime: false };
  return { amount: r.amount, ...settleIfPaid(loan, adminId, r.submittedAt, now) };
}

/** Active and past due -> overdue. True if it moved. */
export function markOverdue(loan: Loan, now: Millis): boolean {
  if (loan.status !== 'active' || !isPastDue(loan, now)) return false;
  loan.status = 'overdue';
  push(loan, loan.borrowerId, { type: 'overdue' }, now);
  return true;
}

/** Pending for too long -> expired. True if it moved. */
export function expire(loan: Loan, now: Millis): boolean {
  if (!isExpired(loan, now)) return false;
  loan.status = 'expired';
  push(loan, loan.borrowerId, { type: 'expired' }, now);
  return true;
}

export function canMarkDefaulted(loan: Loan, userId: UserId, now: Millis): boolean {
  return userId === loan.lenderId && acceptsRepayments(loan) && isPastDue(loan, now) && !hasOpenContest(loan);
}

export function canClaimCollateral(loan: Loan, userId: UserId, now: Millis): boolean {
  return (
    userId === loan.lenderId &&
    acceptsRepayments(loan) &&
    loan.collateral?.state === 'held' &&
    loan.dueAt !== null &&
    now >= loan.dueAt + CLAIM_GRACE_MS &&
    !hasOpenContest(loan)
  );
}

function blockedByContest(loan: Loan) {
  if (hasOpenContest(loan)) throw conflict('A contested payment must be resolved by an administrator first');
}

/** Lender declares a past-due loan defaulted. Collateral stays held until claimed. */
export function markDefaulted(loan: Loan, userId: UserId, now: Millis): void {
  requireLender(loan, userId);
  blockedByContest(loan);
  if (!canMarkDefaulted(loan, userId, now)) throw conflict('Only an unpaid loan past its due date can be marked as defaulted');
  loan.status = 'defaulted';
  push(loan, userId, { type: 'defaulted' }, now);
}

/** Lender takes the collateral 7+ days past due, which also defaults the loan */
export function claimCollateral(loan: Loan, userId: UserId, now: Millis): void {
  requireLender(loan, userId);
  blockedByContest(loan);
  if (!canClaimCollateral(loan, userId, now)) {
    throw conflict('Collateral can be claimed only on an unpaid, secured loan 7 days past its due date');
  }
  loan.collateral!.state = 'claimed';
  loan.status = 'defaulted';
  push(loan, userId, { type: 'collateral_claimed' }, now);
  push(loan, userId, { type: 'defaulted' }, now);
}

export function nextAction(loan: Loan, viewer: Viewer, now: Millis): NextAction | null {
  if (viewer === 'lender' && loan.status === 'pending' && !isExpired(loan, now)) return 'respond';
  if (loan.status === 'funded') {
    if (viewer === 'borrower' && loan.borrowerSignedAt === null) return 'sign';
    if (viewer === 'lender' && loan.lenderSignedAt === null) return 'sign';
  }
  if (acceptsRepayments(loan)) {
    if (viewer === 'lender' && loan.repayments.some((r) => isUnsettled(r.status))) return 'review_repayments';
    if (viewer === 'borrower') {
      const a = amounts(loan, now);
      const unpaid = a.remaining > a.awaitingConfirmation;
      const dueSoon = loan.dueAt !== null && now + DUE_SOON_MS >= loan.dueAt;
      if (unpaid && dueSoon) return 'pay';
    }
  }
  return null;
}

export function formatPeso(centavos: Centavos): string {
  return `₱${(centavos / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
