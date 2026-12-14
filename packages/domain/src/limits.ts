// Credit score, track record and borrowing limits. Everything here is derived
// from the loan book on read, so it cannot drift from it.

import type { Centavos, Loan, UserId } from './types.ts';

export const INITIAL_SCORE = 500;
export const MAX_SCORE = 1000;
export const SCORE_COMPLETED = 50;
/** Once per loan repaid in full by the due date (never per payment, which could be farmed) */
export const SCORE_ON_TIME = 20;
export const SCORE_OVERDUE = -30;
export const SCORE_DEFAULT = -100;

export const UNVERIFIED_LIMIT: Centavos = 5_000_00;
/**
 * A repaid loan counts toward limit tiers only if it was at least this large and
 * the lender was verified. Tiers count distinct lenders, so repaying tiny loans
 * to a second account of your own does not raise your limit.
 */
export const QUALIFYING_LOAN_MIN: Centavos = 1_000_00;

export function clampScore(score: number): number {
  return Math.min(MAX_SCORE, Math.max(0, Math.round(score)));
}

export interface TrackRecord {
  completedAsBorrower: number;
  defaultedAsBorrower: number;
  activeAsBorrower: number;
  activeAsLender: number;
  totalBorrowed: Centavos;
  totalLent: Centavos;
  /** Distinct verified lenders who were repaid at least one qualifying loan */
  qualifyingLenders: number;
}

const isLive = (l: Loan) => l.status === 'funded' || l.status === 'active' || l.status === 'overdue';
const wasFunded = (l: Loan) => l.acceptedAt !== null && l.status !== 'cancelled' && l.status !== 'declined';

/** `loans` is every loan the user is a party to; `verifiedUsers` says which counterparties are verified */
export function trackRecord(userId: UserId, loans: Loan[], verifiedUsers: ReadonlySet<UserId>): TrackRecord {
  const rec: TrackRecord = {
    completedAsBorrower: 0,
    defaultedAsBorrower: 0,
    activeAsBorrower: 0,
    activeAsLender: 0,
    totalBorrowed: 0,
    totalLent: 0,
    qualifyingLenders: 0,
  };
  const lenders = new Set<UserId>();
  for (const loan of loans) {
    if (loan.borrowerId === userId) {
      if (loan.status === 'completed') {
        rec.completedAsBorrower++;
        if (loan.amount >= QUALIFYING_LOAN_MIN && verifiedUsers.has(loan.lenderId) && loan.lenderId !== userId) lenders.add(loan.lenderId);
      } else if (loan.status === 'defaulted') rec.defaultedAsBorrower++;
      else if (isLive(loan)) rec.activeAsBorrower++;
      if (wasFunded(loan)) rec.totalBorrowed += loan.amount;
    } else if (loan.lenderId === userId) {
      if (isLive(loan)) rec.activeAsLender++;
      if (wasFunded(loan)) rec.totalLent += loan.amount;
    }
  }
  rec.qualifyingLenders = lenders.size;
  return rec;
}

export function maxAmount(verified: boolean, qualifyingLenders: number): Centavos {
  if (!verified) return UNVERIFIED_LIMIT;
  if (qualifyingLenders === 0) return 15_000_00;
  if (qualifyingLenders <= 2) return 50_000_00;
  if (qualifyingLenders <= 4) return 100_000_00;
  if (qualifyingLenders <= 9) return 250_000_00;
  return 500_000_00;
}

export interface BorrowLimit {
  max: Centavos;
  /** Principal of pending requests and unsettled loans */
  committed: Centavos;
  available: Centavos;
  requiresCollateral: boolean;
  /** True after a default: no new requests */
  blocked: boolean;
}

/** The limit covers everything the borrower has open, not each loan alone */
export function borrowLimit(
  user: { id: UserId; verified: boolean; defaulted: boolean },
  loans: Loan[],
  verifiedUsers: ReadonlySet<UserId>,
): BorrowLimit {
  const max = maxAmount(user.verified, trackRecord(user.id, loans, verifiedUsers).qualifyingLenders);
  const committed = loans
    .filter((l) => l.borrowerId === user.id && (l.status === 'pending' || isLive(l)))
    .reduce((sum, l) => sum + l.amount, 0);
  return {
    max,
    committed,
    available: user.defaulted ? 0 : Math.max(0, max - committed),
    requiresCollateral: !user.verified,
    blocked: user.defaulted,
  };
}

export const OPEN_REQUESTS_MAX = 10;

export function openRequestCount(userId: UserId, loans: Loan[]): number {
  return loans.filter((l) => l.borrowerId === userId && l.status === 'pending').length;
}
