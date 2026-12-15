// Loan lifecycle rules. Each rule validates the actor and state, mutates the given
// loan and appends events; run it through `apply` so a failure leaves no partial change.
//
//   draft → submitted → approved → for_release → active → closed
//   submitted → rejected        draft…for_release → cancelled
//   active → restructured | written_off

import { conflict, forbidden, invalid, notFound } from './errors.ts';
import { disclose } from './disclosure.ts';
import { formatPeso } from './money.ts';
import { ledger, payoffQuote } from './payments.ts';
import { checkAgainstProduct, maxForCollateral, termsFrom, type ApplicationInput } from './products.ts';
import { requirePermission } from './roles.ts';
import { buildSchedule } from './schedule.ts';
import type { Actor, Centavos, CivilDate, ClientId, EventKind, Loan, LoanId, Millis, Payment, PaymentMethod, Product } from './types.ts';

export const MAX_EVENTS_PER_LOAN = 1_000;
export const MAX_PAYMENTS_PER_LOAN = 500;

export function apply<T>(loan: Loan, rule: (draft: Loan) => T): { loan: Loan; result: T } {
  const draft = structuredClone(loan);
  const result = rule(draft);
  return { loan: draft, result };
}

function push(loan: Loan, by: string, kind: EventKind, now: Millis) {
  if (loan.events.length >= MAX_EVENTS_PER_LOAN) throw conflict("This loan's history is full");
  loan.events.push({ at: now, by, kind });
}

function requireStatus(loan: Loan, allowed: readonly Loan['status'][], message: string) {
  if (!allowed.includes(loan.status)) throw conflict(message);
}

const required = (text: string, message: string) => {
  const t = text.trim();
  if (!t) throw invalid(message);
  return t;
};

export interface NewApplication extends ApplicationInput {
  clientId: ClientId;
  branchId: string;
  purpose: string;
  restructureOf: LoanId | null;
}

function checkApplication(product: Product, clientId: ClientId, input: ApplicationInput) {
  checkAgainstProduct(product, input);
  if (input.coMakerIds.includes(clientId)) throw invalid('A client cannot be their own co-maker');
}

export function newApplication(id: LoanId, input: NewApplication, product: Product, actor: Actor, now: Millis): Loan {
  requirePermission(actor, input.restructureOf ? 'loan.restructure' : 'loan.prepare');
  checkApplication(product, input.clientId, input);
  const loan: Loan = {
    id,
    clientId: input.clientId,
    branchId: input.branchId,
    terms: termsFrom(product, input.principal, input.installments),
    purpose: input.purpose.trim(),
    collateral: input.collateral
      ? {
          ...input.collateral,
          description: input.collateral.description.trim(),
          documentRef: input.collateral.documentRef.trim(),
          appraisedValue: null,
          appraisedBy: null,
          appraisedAt: null,
          status: 'recorded',
        }
      : null,
    coMakerIds: [...input.coMakerIds],
    creditNotes: '',
    restructureOf: input.restructureOf,
    status: 'draft',
    preparedBy: actor.id,
    createdAt: now,
    submittedAt: null,
    approvedBy: null,
    approvedAt: null,
    releaseDate: null,
    schedule: [],
    termsHash: null,
    signedAt: null,
    release: null,
    payments: [],
    closedAt: null,
    events: [],
  };
  push(loan, actor.id, { type: 'created' }, now);
  return loan;
}

export type ApplicationUpdate = ApplicationInput & { purpose: string };

/** Edit a draft. Changing the collateral clears its appraisal. */
export function updateApplication(loan: Loan, input: ApplicationUpdate, product: Product, actor: Actor, now: Millis): void {
  requirePermission(actor, 'loan.prepare');
  requireStatus(loan, ['draft'], 'Only drafts can be edited');
  checkApplication(product, loan.clientId, input);
  const prev = loan.collateral;
  const c = input.collateral;
  const same = prev && c && prev.kind === c.kind && prev.description === c.description.trim() && prev.documentRef === c.documentRef.trim();
  loan.terms = termsFrom(product, input.principal, input.installments);
  loan.purpose = input.purpose.trim();
  loan.coMakerIds = [...input.coMakerIds];
  loan.collateral = same
    ? prev
    : c
      ? {
          ...c,
          description: c.description.trim(),
          documentRef: c.documentRef.trim(),
          appraisedValue: null,
          appraisedBy: null,
          appraisedAt: null,
          status: 'recorded',
        }
      : null;
  push(loan, actor.id, { type: 'updated' }, now);
}

export function appraiseCollateral(loan: Loan, actor: Actor, value: Centavos, now: Millis): void {
  requirePermission(actor, 'collateral.appraise');
  requireStatus(loan, ['draft', 'submitted'], 'Collateral can be appraised only before approval');
  if (!loan.collateral) throw conflict('This loan has no collateral');
  if (!Number.isInteger(value) || value <= 0) throw invalid('Enter the appraised value');
  loan.collateral.appraisedValue = value;
  loan.collateral.appraisedBy = actor.id;
  loan.collateral.appraisedAt = now;
  push(loan, actor.id, { type: 'collateral_appraised', value }, now);
}

function checkCollateral(loan: Loan) {
  const c = loan.collateral;
  if (!c) return;
  if (c.appraisedValue === null) throw conflict('The collateral must be appraised first');
  const max = maxForCollateral(loan.terms.maxLtvBp, c.appraisedValue);
  if (max !== null && loan.terms.principal > max) {
    throw conflict(`The collateral supports at most ${formatPeso(max)}`);
  }
}

export function submit(loan: Loan, actor: Actor, creditNotes: string, now: Millis): void {
  requirePermission(actor, 'loan.prepare');
  requireStatus(loan, ['draft'], 'Only drafts can be submitted');
  loan.creditNotes = required(creditNotes, 'Add the credit investigation notes');
  checkCollateral(loan);
  loan.status = 'submitted';
  loan.submittedAt = now;
  push(loan, actor.id, { type: 'submitted' }, now);
}

/** Maker-checker: the preparer cannot approve; the principal must be within the approver's limit. */
export function approve(loan: Loan, actor: Actor, now: Millis): void {
  requirePermission(actor, 'loan.approve');
  requireStatus(loan, ['submitted'], 'Only submitted applications can be approved');
  if (actor.id === loan.preparedBy) throw forbidden('The person who prepared this loan cannot approve it');
  if (actor.approvalLimit !== null && loan.terms.principal > actor.approvalLimit) {
    throw forbidden(`Your approval limit is ${formatPeso(actor.approvalLimit)}`);
  }
  checkCollateral(loan);
  loan.status = 'approved';
  loan.approvedBy = actor.id;
  loan.approvedAt = now;
  push(loan, actor.id, { type: 'approved' }, now);
}

export function reject(loan: Loan, actor: Actor, reason: string, now: Millis): void {
  requirePermission(actor, 'loan.approve');
  requireStatus(loan, ['submitted'], 'Only submitted applications can be rejected');
  const text = required(reason, 'Give a reason');
  loan.status = 'rejected';
  loan.closedAt = now;
  push(loan, actor.id, { type: 'rejected', reason: text }, now);
}

export function cancel(loan: Loan, actor: Actor, reason: string, now: Millis): void {
  requirePermission(actor, 'loan.cancel');
  requireStatus(loan, ['draft', 'submitted', 'approved', 'for_release'], 'Only unreleased loans can be cancelled');
  const text = required(reason, 'Give a reason');
  loan.status = 'cancelled';
  loan.closedAt = now;
  push(loan, actor.id, { type: 'cancelled', reason: text }, now);
}

/** Canonical text of the signed terms; its SHA-256 is `termsHash` */
export function canonicalTerms(loan: Loan): string {
  const t = loan.terms;
  const d = disclose(t, loan.releaseDate!, loan.schedule);
  const c = loan.collateral;
  return [
    'lendify-terms-v3',
    `loan=${loan.id}`,
    `client=${loan.clientId}`,
    `product=${t.productId}|${t.productName}`,
    `principal=${t.principal}`,
    `method=${t.method}`,
    `frequency=${t.frequency}`,
    `rate_month_bp=${t.ratePerMonthBp}`,
    `installments=${t.installments}`,
    `fees=${d.fees.map((f) => `${f.name}:${f.amount}`).join(',')}`,
    `net_proceeds=${d.netProceeds}`,
    `penalty=${t.penalty.rateBp}|${t.penalty.graceDays}|${t.penalty.capBp}`,
    `payoff=${t.payoffRule}`,
    `release=${loan.releaseDate}`,
    ...loan.schedule.map((i) => `due=${i.number}|${i.dueDate}|${i.principal}|${i.interest}`),
    `collateral=${c ? `${c.kind}|${c.description}|${c.documentRef}|${c.appraisedValue}` : 'none'}`,
    `co_makers=${loan.coMakerIds.join(',')}`,
    `restructure_of=${loan.restructureOf ?? ''}`,
  ].join('\n');
}

/** Fix the release date, generate the schedule and hash the terms for signing */
export function prepareDocuments(
  loan: Loan,
  actor: Actor,
  releaseDate: CivilDate,
  today: CivilDate,
  hashTerms: (canonical: string) => string,
  now: Millis,
): void {
  requirePermission(actor, 'loan.documents');
  requireStatus(loan, ['approved', 'for_release'], 'Documents can be prepared only for approved loans');
  if (releaseDate < today) throw invalid('The release date cannot be in the past');
  loan.releaseDate = releaseDate;
  loan.schedule = buildSchedule(loan.terms, releaseDate);
  loan.termsHash = hashTerms(canonicalTerms(loan));
  loan.signedAt = null;
  loan.status = 'approved';
  push(loan, actor.id, { type: 'documents_prepared', releaseDate, termsHash: loan.termsHash }, now);
}

/** Record that the client signed the documents carrying `termsHash` */
export function markSigned(loan: Loan, actor: Actor, termsHash: string, now: Millis): void {
  requirePermission(actor, 'loan.sign');
  requireStatus(loan, ['approved'], 'This loan is not waiting for signatures');
  if (!loan.termsHash) throw conflict('Prepare the documents first');
  if (loan.termsHash !== termsHash) throw conflict('These documents are outdated. Print the current version.');
  loan.signedAt = now;
  loan.status = 'for_release';
  push(loan, actor.id, { type: 'signed' }, now);
}

export interface ReleaseInput {
  method: PaymentMethod;
  reference: string;
}

/** Release on the documented date. Returns the net proceeds. */
export function release(loan: Loan, actor: Actor, input: ReleaseInput, today: CivilDate, now: Millis): Centavos {
  requirePermission(actor, 'loan.release');
  requireStatus(loan, ['for_release'], 'This loan is not ready for release');
  if (today !== loan.releaseDate) throw conflict(`The documents are dated ${loan.releaseDate}. Prepare them again for today.`);
  if ((input.method === 'restructure') !== (loan.restructureOf !== null)) {
    throw invalid(loan.restructureOf ? 'A restructured loan is released by restructure' : 'Choose how the money was released');
  }
  const { netProceeds } = disclose(loan.terms, loan.releaseDate, loan.schedule);
  loan.release = { method: input.method, reference: input.reference.trim(), by: actor.id, at: now };
  loan.status = 'active';
  if (loan.collateral) loan.collateral.status = 'held';
  push(loan, actor.id, { type: 'released', netProceeds }, now);
  return netProceeds;
}

function close(loan: Loan, by: string, now: Millis) {
  loan.status = 'closed';
  loan.closedAt = now;
  push(loan, by, { type: 'closed' }, now);
  if (loan.collateral?.status === 'held') {
    loan.collateral.status = 'released';
    push(loan, by, { type: 'collateral_released' }, now);
  }
}

export interface PaymentInput {
  date: CivilDate;
  amount: Centavos;
  method: Exclude<PaymentMethod, 'restructure'>;
  reference: string;
  receiptNo: string;
  /** Settle the loan in full using the payoff quote for `date` */
  payoff: boolean;
}

export interface Posted {
  index: number;
  closed: boolean;
}

/** Collectors' payments await remittance; others are posted directly. Closes the loan when fully paid. */
export function postPayment(loan: Loan, actor: Actor, input: PaymentInput, today: CivilDate, now: Millis): Posted {
  requirePermission(actor, 'payment.post');
  requireStatus(loan, ['active', 'written_off'], 'This loan is not open for payments');
  if (loan.payments.length >= MAX_PAYMENTS_PER_LOAN) throw conflict('This loan has reached its payment limit');
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw invalid('Enter the amount paid');
  if (input.date > today) throw invalid('The payment date cannot be in the future');
  if (input.date < loan.releaseDate!) throw invalid('The payment date is before the release date');
  const receiptNo = required(input.receiptNo, 'Enter the receipt number');

  let rebate = 0;
  if (input.payoff) {
    if (loan.payments.some((p) => p.status !== 'reversed' && p.date > input.date)) {
      throw conflict('A later payment exists; a payoff must be the latest payment');
    }
    const quote = payoffQuote(loan, input.date);
    if (input.amount !== quote.amount) throw invalid(`The payoff amount on ${input.date} is ${formatPeso(quote.amount)}`);
    rebate = quote.rebate;
  } else {
    const owed = ledger(loan, today).outstanding;
    if (input.amount > owed) throw invalid(`That is more than the balance of ${formatPeso(owed)}`);
  }

  const index = loan.payments.length;
  loan.payments.push({
    index,
    date: input.date,
    amount: input.amount,
    method: input.method,
    reference: input.reference.trim(),
    receiptNo,
    rebate,
    status: actor.role === 'collector' ? 'for_remittance' : 'posted',
    postedBy: actor.id,
    postedAt: now,
    remittedBy: null,
    remittedAt: null,
    reversedBy: null,
    reversedAt: null,
    reverseReason: null,
  });
  push(loan, actor.id, { type: 'payment_posted', index, amount: input.amount }, now);

  const closed = loan.status === 'active' && ledger(loan, today).outstanding === 0;
  if (closed) close(loan, actor.id, now);
  return { index, closed };
}

function paymentAt(loan: Loan, index: number): Payment {
  const p = loan.payments[index];
  if (!p) throw notFound('Payment not found');
  return p;
}

/** The cashier receives a collector's cash. The collector cannot remit their own collection. */
export function remitPayment(loan: Loan, actor: Actor, index: number, now: Millis): void {
  requirePermission(actor, 'payment.remit');
  const p = paymentAt(loan, index);
  if (p.status !== 'for_remittance') throw conflict('This payment is not waiting for remittance');
  if (p.postedBy === actor.id) throw forbidden('Another staff member must receive this remittance');
  p.status = 'posted';
  p.remittedBy = actor.id;
  p.remittedAt = now;
  push(loan, actor.id, { type: 'payment_remitted', index }, now);
}

/** Reverse a payment posted in error. Reopens a closed loan that is no longer fully paid. */
export function reversePayment(loan: Loan, actor: Actor, index: number, reason: string, today: CivilDate, now: Millis): void {
  requirePermission(actor, 'payment.reverse');
  requireStatus(loan, ['active', 'closed', 'written_off'], 'Payments on this loan cannot be reversed');
  const p = paymentAt(loan, index);
  if (p.status === 'reversed') throw conflict('This payment was already reversed');
  const text = required(reason, 'Give a reason');
  p.status = 'reversed';
  p.reversedBy = actor.id;
  p.reversedAt = now;
  p.reverseReason = text;
  push(loan, actor.id, { type: 'payment_reversed', index, reason: text }, now);

  if (loan.status === 'closed' && ledger(loan, today).outstanding > 0) {
    loan.status = 'active';
    loan.closedAt = null;
    if (loan.collateral?.status === 'released') loan.collateral.status = 'held';
    push(loan, actor.id, { type: 'reopened' }, now);
  }
}

export function writeOff(loan: Loan, actor: Actor, today: CivilDate, minDpd: number, now: Millis): void {
  requirePermission(actor, 'loan.write_off');
  requireStatus(loan, ['active'], 'Only active loans can be written off');
  const { dpd } = ledger(loan, today);
  if (dpd < minDpd) throw conflict(`A loan can be written off at ${minDpd} days past due; this one is at ${dpd}`);
  loan.status = 'written_off';
  loan.closedAt = now;
  push(loan, actor.id, { type: 'written_off', dpd }, now);
}

/** Close the loan a restructure replaces; called when the new loan is released */
export function closeAsRestructured(loan: Loan, by: string, newLoanId: LoanId, now: Millis): void {
  requireStatus(loan, ['active'], 'Only active loans can be restructured');
  loan.status = 'restructured';
  loan.closedAt = now;
  push(loan, by, { type: 'restructured', into: newLoanId }, now);
}

export function forecloseCollateral(loan: Loan, actor: Actor, now: Millis): void {
  requirePermission(actor, 'collateral.foreclose');
  requireStatus(loan, ['written_off'], 'Collateral can be foreclosed only on a written-off loan');
  if (loan.collateral?.status !== 'held') throw conflict('There is no collateral held on this loan');
  loan.collateral.status = 'foreclosed';
  push(loan, actor.id, { type: 'collateral_foreclosed' }, now);
}

export function addNote(loan: Loan, actor: Actor, text: string, now: Millis): void {
  push(loan, actor.id, { type: 'note', text: required(text, 'Note cannot be empty') }, now);
}
