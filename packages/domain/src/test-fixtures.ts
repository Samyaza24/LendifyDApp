// Builders shared by the domain tests (not exported from the package)

import { createHash } from 'node:crypto';
import { accept, apply, newLoan, sign, type RepaymentInput } from './lifecycle.ts';
import { DAY_MS } from './money.ts';
import type { Loan } from './types.ts';

export const BORROWER = 'user-borrower';
export const LENDER = 'user-lender';
export const STRANGER = 'user-stranger';
export const DAY = DAY_MS;

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function loanFixture(overrides: Partial<Loan> = {}): Loan {
  return {
    id: 'loan-1',
    borrowerId: BORROWER,
    lenderId: LENDER,
    amount: 10_000_00,
    rateBp: 1_000,
    durationDays: 30,
    purpose: 'Stock',
    collateral: null,
    status: 'pending',
    createdAt: 0,
    acceptedAt: null,
    dueAt: null,
    termsHash: null,
    borrowerSignedAt: null,
    lenderSignedAt: null,
    repayments: [],
    events: [],
    ...overrides,
  };
}

export function pending(withCollateral: boolean, amount = 10_000_00): Loan {
  return newLoan(
    'loan-7',
    BORROWER,
    {
      lenderId: LENDER,
      amount,
      rateBp: 1_000,
      durationDays: 30,
      purpose: 'Stock',
      collateral: withCollateral ? { kind: 'vehicle', description: 'Motorbike', value: 20_000_00 } : null,
    },
    0,
  );
}

/** Accepted on day 1 and signed by both: due on day 31 */
export function active(withCollateral: boolean, amount = 10_000_00): Loan {
  let loan = pending(withCollateral, amount);
  loan = apply(loan, (l) => accept(l, LENDER, DAY, sha256)).loan;
  const hash = loan.termsHash!;
  loan = apply(loan, (l) => sign(l, BORROWER, hash, DAY)).loan;
  loan = apply(loan, (l) => sign(l, LENDER, hash, DAY)).loan;
  return loan;
}

export const pay = (amount: number): RepaymentInput => ({ amount, method: 'GCash', note: '', receiptKey: null, receiptSha256: null });
