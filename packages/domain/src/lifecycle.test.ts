import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.ts';
import {
  accept,
  apply,
  canClaimCollateral,
  canMarkDefaulted,
  cancel,
  canonicalTerms,
  claimCollateral,
  confirmRepayment,
  contestRejection,
  decline,
  expire,
  logRepayment,
  markDefaulted,
  markOverdue,
  nextAction,
  questionRepayment,
  rejectRepayment,
  resolveContest,
  sign,
} from './lifecycle.ts';
import { CLAIM_GRACE_MS, PENDING_EXPIRY_MS } from './money.ts';
import { BORROWER, DAY, LENDER, STRANGER, active, pay, pending, sha256 } from './test-fixtures.ts';
import type { Loan } from './types.ts';

/** Run a rule in place for brevity in tests */
function run<T>(loan: Loan, rule: (l: Loan) => T): T {
  const out = apply(loan, rule);
  Object.assign(loan, out.loan);
  return out.result;
}

function kindOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.kind;
    throw e;
  }
  return undefined;
}

describe('accepting', () => {
  it('only the addressed lender can accept', () => {
    const loan = pending(false);
    expect(kindOf(() => run(loan, (l) => accept(l, STRANGER, 0, sha256)))).toBe('forbidden');
    expect(kindOf(() => run(loan, (l) => accept(l, BORROWER, 0, sha256)))).toBe('forbidden');
    run(loan, (l) => accept(l, LENDER, DAY, sha256));
    expect(loan.status).toBe('funded');
    expect(loan.dueAt).toBe(31 * DAY);
    expect(kindOf(() => run(loan, (l) => accept(l, LENDER, DAY, sha256)))).toBe('conflict');
  });

  it('expired requests cannot be accepted', () => {
    const loan = pending(false);
    expect(kindOf(() => apply(loan, (l) => accept(l, LENDER, PENDING_EXPIRY_MS, sha256)))).toBeUndefined();
    expect(kindOf(() => run(loan, (l) => accept(l, LENDER, PENDING_EXPIRY_MS + 1, sha256)))).toBe('conflict');
    expect(run(loan, (l) => expire(l, PENDING_EXPIRY_MS + 1))).toBe(true);
    expect(loan.status).toBe('expired');
  });

  it('holds collateral and fixes the terms hash', () => {
    const loan = pending(true);
    run(loan, (l) => accept(l, LENDER, DAY, sha256));
    expect(loan.collateral?.state).toBe('held');
    expect(loan.termsHash).toBe(sha256(canonicalTerms(loan)));
  });

  it('a failed rule leaves the original untouched', () => {
    const loan = pending(false);
    const before = structuredClone(loan);
    expect(() => apply(loan, (l) => accept(l, STRANGER, 0, sha256))).toThrow(DomainError);
    expect(loan).toEqual(before);
  });
});

describe('signing', () => {
  it('needs the current terms and both parties', () => {
    const loan = pending(false);
    run(loan, (l) => accept(l, LENDER, DAY, sha256));
    const hash = loan.termsHash!;
    expect(kindOf(() => run(loan, (l) => sign(l, BORROWER, 'stale', DAY)))).toBe('conflict');
    expect(kindOf(() => run(loan, (l) => sign(l, STRANGER, hash, DAY)))).toBe('forbidden');
    expect(run(loan, (l) => sign(l, BORROWER, hash, DAY))).toBe(false);
    expect(kindOf(() => run(loan, (l) => sign(l, BORROWER, hash, DAY)))).toBe('conflict');
    expect(nextAction(loan, 'lender', DAY)).toBe('sign');
    expect(nextAction(loan, 'borrower', DAY)).toBeNull();
    expect(run(loan, (l) => sign(l, LENDER, hash, DAY))).toBe(true);
    expect(loan.status).toBe('active');
  });
});

describe('declining and cancelling', () => {
  it('returns the collateral', () => {
    const declined = pending(true);
    run(declined, (l) => accept(l, LENDER, DAY, sha256));
    const cancelled = structuredClone(declined);
    run(declined, (l) => decline(l, LENDER, 'No', DAY));
    expect(declined.status).toBe('declined');
    expect(declined.collateral?.state).toBe('returned');
    expect(kindOf(() => run(cancelled, (l) => cancel(l, LENDER, DAY)))).toBe('forbidden');
    run(cancelled, (l) => cancel(l, BORROWER, DAY));
    expect(cancelled.collateral?.state).toBe('returned');
    expect(kindOf(() => run(active(false), (l) => cancel(l, BORROWER, DAY)))).toBe('conflict');
  });
});

describe('repayments', () => {
  it('cannot exceed what is owed, counting unconfirmed payments', () => {
    const loan = active(false);
    // ₱10,000 + ₱82.19 interest
    expect(kindOf(() => run(loan, (l) => logRepayment(l, BORROWER, pay(10_082_20), DAY)))).toBe('invalid');
    expect(kindOf(() => run(loan, (l) => logRepayment(l, LENDER, pay(1), DAY)))).toBe('forbidden');
    expect(run(loan, (l) => logRepayment(l, BORROWER, pay(6_000_00), DAY))).toBe(0);
    expect(kindOf(() => run(loan, (l) => logRepayment(l, BORROWER, pay(4_082_20), DAY)))).toBe('invalid');
    expect(run(loan, (l) => logRepayment(l, BORROWER, pay(4_082_19), DAY))).toBe(1);
  });

  it('confirming the last payment completes the loan, on time once', () => {
    const loan = active(true);
    run(loan, (l) => logRepayment(l, BORROWER, pay(5_000_00), 2 * DAY));
    run(loan, (l) => logRepayment(l, BORROWER, pay(5_082_19), 2 * DAY));
    expect(nextAction(loan, 'lender', 2 * DAY)).toBe('review_repayments');
    expect(kindOf(() => run(loan, (l) => confirmRepayment(l, BORROWER, 0, '', 3 * DAY)))).toBe('forbidden');
    const first = run(loan, (l) => confirmRepayment(l, LENDER, 0, '', 3 * DAY));
    expect(first).toMatchObject({ completed: false, completedOnTime: false });
    expect(kindOf(() => run(loan, (l) => confirmRepayment(l, LENDER, 0, '', 3 * DAY)))).toBe('conflict');
    const last = run(loan, (l) => confirmRepayment(l, LENDER, 1, '', 3 * DAY));
    expect(last).toMatchObject({ completed: true, completedOnTime: true });
    expect(loan.status).toBe('completed');
    expect(loan.collateral?.state).toBe('returned');
  });

  it('a loan repaid after the due date is not on time', () => {
    const loan = active(false);
    const late = loan.dueAt! + 2 * DAY;
    const owed = 10_082_19 + 2 * 411;
    run(loan, (l) => markOverdue(l, late));
    run(loan, (l) => logRepayment(l, BORROWER, pay(owed), late));
    expect(run(loan, (l) => confirmRepayment(l, LENDER, 0, '', late))).toMatchObject({ completed: true, completedOnTime: false });
  });

  it('questioned payments can still be settled; rejections need a reason', () => {
    const loan = active(false);
    run(loan, (l) => logRepayment(l, BORROWER, pay(100_00), 2 * DAY));
    run(loan, (l) => questionRepayment(l, LENDER, 0, 'Not received', 2 * DAY));
    expect(kindOf(() => run(loan, (l) => questionRepayment(l, LENDER, 0, 'again', 2 * DAY)))).toBe('conflict');
    expect(kindOf(() => run(loan, (l) => rejectRepayment(l, LENDER, 0, '  ', 2 * DAY)))).toBe('invalid');
    run(loan, (l) => rejectRepayment(l, LENDER, 0, 'Never arrived', 2 * DAY));
    expect(loan.repayments[0]?.status).toBe('rejected');
    expect(kindOf(() => run(loan, (l) => rejectRepayment(l, LENDER, 9, 'x', 2 * DAY)))).toBe('not_found');
  });
});

describe('contesting a rejected payment', () => {
  function rejectedLoan() {
    const loan = active(true);
    run(loan, (l) => logRepayment(l, BORROWER, pay(10_082_19), 2 * DAY));
    run(loan, (l) => rejectRepayment(l, LENDER, 0, 'Not in my account', 3 * DAY));
    return loan;
  }

  it('only the borrower contests, once, with a reason', () => {
    const loan = rejectedLoan();
    expect(kindOf(() => run(loan, (l) => contestRejection(l, LENDER, 0, 'x', 4 * DAY)))).toBe('forbidden');
    expect(kindOf(() => run(loan, (l) => contestRejection(l, BORROWER, 0, '', 4 * DAY)))).toBe('invalid');
    run(loan, (l) => contestRejection(l, BORROWER, 0, 'Here is the bank reference', 4 * DAY));
    expect(kindOf(() => run(loan, (l) => contestRejection(l, BORROWER, 0, 'again', 4 * DAY)))).toBe('conflict');
  });

  it('blocks default and collateral claims while open', () => {
    const loan = rejectedLoan();
    run(loan, (l) => contestRejection(l, BORROWER, 0, 'Sent via BPI, ref 123', 4 * DAY));
    const late = loan.dueAt! + CLAIM_GRACE_MS;
    run(loan, (l) => markOverdue(l, late));
    expect(canMarkDefaulted(loan, LENDER, late)).toBe(false);
    expect(canClaimCollateral(loan, LENDER, late)).toBe(false);
    expect(kindOf(() => run(loan, (l) => claimCollateral(l, LENDER, late)))).toBe('conflict');
  });

  it('siding with the borrower counts the payment and can settle the loan', () => {
    const loan = rejectedLoan();
    run(loan, (l) => contestRejection(l, BORROWER, 0, 'Sent via BPI, ref 123', 4 * DAY));
    expect(kindOf(() => run(loan, (l) => resolveContest(l, 'admin', 0, 'borrower', '', 5 * DAY)))).toBe('invalid');
    const out = run(loan, (l) => resolveContest(l, 'admin', 0, 'borrower', 'Bank statement shows the transfer', 5 * DAY));
    expect(out).toMatchObject({ completed: true });
    expect(loan.repayments[0]?.status).toBe('confirmed');
    expect(loan.status).toBe('completed');
  });

  it('siding with the lender keeps the rejection and lifts the block', () => {
    const loan = rejectedLoan();
    run(loan, (l) => contestRejection(l, BORROWER, 0, 'I sent it', 4 * DAY));
    expect(run(loan, (l) => resolveContest(l, 'admin', 0, 'lender', 'No proof provided', 5 * DAY))).toBeNull();
    expect(loan.repayments[0]?.status).toBe('rejected');
    const late = loan.dueAt! + CLAIM_GRACE_MS;
    run(loan, (l) => markOverdue(l, late));
    expect(canClaimCollateral(loan, LENDER, late)).toBe(true);
  });
});

describe('overdue, default and collateral', () => {
  it('moves through overdue to a collateral claim', () => {
    const loan = active(true);
    const due = loan.dueAt!;
    expect(run(loan, (l) => markOverdue(l, due))).toBe(false);
    expect(canMarkDefaulted(loan, LENDER, due)).toBe(false);
    expect(run(loan, (l) => markOverdue(l, due + 1))).toBe(true);
    expect(loan.status).toBe('overdue');
    expect(run(loan, (l) => markOverdue(l, due + 2))).toBe(false);
    expect(nextAction(loan, 'borrower', due + 1)).toBe('pay');

    // payments are still accepted while overdue
    run(loan, (l) => logRepayment(l, BORROWER, pay(100_00), due + 1));

    expect(canClaimCollateral(loan, LENDER, due + CLAIM_GRACE_MS - 1)).toBe(false);
    expect(kindOf(() => run(loan, (l) => claimCollateral(l, STRANGER, due + CLAIM_GRACE_MS)))).toBe('forbidden');
    run(loan, (l) => claimCollateral(l, LENDER, due + CLAIM_GRACE_MS));
    expect(loan.status).toBe('defaulted');
    expect(loan.collateral?.state).toBe('claimed');
    expect(kindOf(() => run(loan, (l) => logRepayment(l, BORROWER, pay(1), due + CLAIM_GRACE_MS)))).toBe('conflict');
  });

  it('unsecured loans have nothing to claim but can be defaulted', () => {
    const loan = active(false);
    const late = loan.dueAt! + CLAIM_GRACE_MS;
    expect(kindOf(() => run(loan, (l) => claimCollateral(l, LENDER, late)))).toBe('conflict');
    run(loan, (l) => markDefaulted(l, LENDER, late));
    expect(loan.status).toBe('defaulted');
  });
});
