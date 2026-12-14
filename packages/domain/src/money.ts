// What a loan costs. Simple interest on the principal, rounded to the nearest centavo:
//   interest = amount * rateBp * days / (365 * 10_000)
// Once the due date has passed, a late charge accrues per full day overdue at
// (rateBp + LATE_PENALTY_BP) on the principal.

import type { Amounts, Centavos, Loan, Millis, RepaymentStatus } from './types.ts';

export const DAY_MS = 86_400_000;
/** +5.00% a year while overdue */
export const LATE_PENALTY_BP = 500;
/** The lender may claim collateral this long after the due date */
export const CLAIM_GRACE_MS = 7 * DAY_MS;
/** Unanswered requests expire after this long */
export const PENDING_EXPIRY_MS = 30 * DAY_MS;
/** "Pay" becomes the borrower's next action this close to the due date */
export const DUE_SOON_MS = 7 * DAY_MS;

const DENOMINATOR = 365n * 10_000n;

export function interest(amount: Centavos, rateBp: number, days: number): Centavos {
  // BigInt: amount * rate * days can pass 2^53 for long overdue periods
  const n = BigInt(amount) * BigInt(rateBp) * BigInt(days);
  return Number((n + DENOMINATOR / 2n) / DENOMINATOR);
}

/** Principal + interest for the whole term */
export function termTotal(loan: Pick<Loan, 'amount' | 'rateBp' | 'durationDays'>): Centavos {
  return loan.amount + interest(loan.amount, loan.rateBp, loan.durationDays);
}

/** Late charge accrued at `now` (0 until a full day past due) */
export function lateCharge(loan: Loan, now: Millis): Centavos {
  if (loan.dueAt === null || now <= loan.dueAt) return 0;
  const daysLate = Math.floor((now - loan.dueAt) / DAY_MS);
  return interest(loan.amount, loan.rateBp + LATE_PENALTY_BP, daysLate);
}

/** Everything owed if settled at `now` */
export function owedAt(loan: Loan, now: Millis): Centavos {
  return termTotal(loan) + lateCharge(loan, now);
}

export function isPastDue(loan: Loan, now: Millis): boolean {
  return loan.dueAt !== null && now > loan.dueAt;
}

export function paidTotal(loan: Loan, status: RepaymentStatus): Centavos {
  return loan.repayments.filter((r) => r.status === status).reduce((sum, r) => sum + r.amount, 0);
}

export function isUnsettled(status: RepaymentStatus): boolean {
  return status === 'pending' || status === 'questioned';
}

export function unsettledTotal(loan: Loan): Centavos {
  return loan.repayments.filter((r) => isUnsettled(r.status)).reduce((sum, r) => sum + r.amount, 0);
}

export function acceptsRepayments(loan: Pick<Loan, 'status'>): boolean {
  return loan.status === 'active' || loan.status === 'overdue';
}

export function amounts(loan: Loan, now: Millis): Amounts {
  const int = interest(loan.amount, loan.rateBp, loan.durationDays);
  // Late charges stop growing once the loan is settled
  const late = acceptsRepayments(loan) ? lateCharge(loan, now) : 0;
  const totalDue = loan.amount + int + late;
  const confirmed = paidTotal(loan, 'confirmed');
  return {
    principal: loan.amount,
    interest: int,
    lateCharge: late,
    totalDue,
    confirmed,
    awaitingConfirmation: unsettledTotal(loan),
    remaining: Math.max(0, totalDue - confirmed),
  };
}
