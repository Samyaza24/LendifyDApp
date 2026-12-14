import { describe, expect, it } from 'vitest';
import { UNVERIFIED_LIMIT, borrowLimit, clampScore, maxAmount, trackRecord } from './limits.ts';
import { BORROWER, loanFixture } from './test-fixtures.ts';
import type { Loan } from './types.ts';

const completed = (lenderId: string, amount = 2_000_00, i = 0): Loan =>
  loanFixture({ id: `l${lenderId}${i}`, lenderId, amount, status: 'completed', acceptedAt: 1 });

describe('tiers', () => {
  it('grow with distinct verified lenders', () => {
    expect(maxAmount(false, 50)).toBe(UNVERIFIED_LIMIT);
    expect(maxAmount(true, 0)).toBe(15_000_00);
    expect(maxAmount(true, 2)).toBe(50_000_00);
    expect(maxAmount(true, 3)).toBe(100_000_00);
    expect(maxAmount(true, 9)).toBe(250_000_00);
    expect(maxAmount(true, 10)).toBe(500_000_00);
  });

  it('do not count many loans from the same lender (second-account farming)', () => {
    const loans = Array.from({ length: 10 }, (_, i) => completed('sock', 2_000_00, i));
    const rec = trackRecord(BORROWER, loans, new Set(['sock']));
    expect(rec.completedAsBorrower).toBe(10);
    expect(rec.qualifyingLenders).toBe(1);
  });

  it('do not count tiny loans or unverified lenders', () => {
    const loans = [completed('a', 999_99), completed('b'), completed('c')];
    const rec = trackRecord(BORROWER, loans, new Set(['a', 'b']));
    expect(rec.qualifyingLenders).toBe(1); // a is too small, c is unverified
  });
});

describe('borrowing limit', () => {
  it('counts pending and live loans, and blocks after a default', () => {
    const loans = [
      loanFixture({ id: 'p', amount: 3_000_00, status: 'pending' }),
      loanFixture({ id: 'x', amount: 9_999_00, status: 'cancelled' }),
    ];
    const limit = borrowLimit({ id: BORROWER, verified: false, defaulted: false }, loans, new Set());
    expect(limit).toEqual({ max: 5_000_00, committed: 3_000_00, available: 2_000_00, requiresCollateral: true, blocked: false });
    const blocked = borrowLimit({ id: BORROWER, verified: true, defaulted: true }, [], new Set());
    expect(blocked.available).toBe(0);
    expect(blocked.blocked).toBe(true);
  });
});

it('clamps the score', () => {
  expect(clampScore(-5)).toBe(0);
  expect(clampScore(5000)).toBe(1000);
});
