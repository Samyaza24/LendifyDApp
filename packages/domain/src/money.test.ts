import { describe, expect, it } from 'vitest';
import { DAY_MS, LATE_PENALTY_BP, amounts, interest, isPastDue, lateCharge, owedAt } from './money.ts';
import { loanFixture } from './test-fixtures.ts';

describe('interest', () => {
  it('rounds to the nearest centavo', () => {
    // ₱3,000 at 12% for 30 days = ₱29.589... -> ₱29.59
    expect(interest(3_000_00, 1_200, 30)).toBe(29_59);
    // ₱10,000 at 10% for a year = ₱1,000
    expect(interest(10_000_00, 1_000, 365)).toBe(1_000_00);
    expect(interest(10_000_00, 0, 365)).toBe(0);
    // exactly half a centavo rounds up
    expect(interest(1_825, 1, 1_000)).toBe(1);
  });

  it('does not overflow on the largest inputs', () => {
    expect(interest(10_000_000_00, 10_000 + LATE_PENALTY_BP, 1_000_000)).toBeGreaterThan(0);
    expect(Number.isSafeInteger(interest(10_000_000_00, 10_000, 3_650))).toBe(true);
  });
});

describe('late charge', () => {
  const due = 100 * DAY_MS;
  const loan = loanFixture({ amount: 10_000_00, rateBp: 1_000, durationDays: 30, dueAt: due, status: 'active' });

  it('needs a full day past due', () => {
    expect(lateCharge(loan, due)).toBe(0);
    expect(lateCharge(loan, due + DAY_MS - 1)).toBe(0);
    // one day at 15%: 1,000,000 * 1500 / 3,650,000 = 410.96 -> 411
    expect(lateCharge(loan, due + DAY_MS)).toBe(411);
    expect(owedAt(loan, due + DAY_MS)).toBe(10_000_00 + 82_19 + 411);
  });

  it('is zero without a due date', () => {
    const pending = loanFixture({ dueAt: null });
    expect(lateCharge(pending, Number.MAX_SAFE_INTEGER)).toBe(0);
    expect(isPastDue(pending, Number.MAX_SAFE_INTEGER)).toBe(false);
  });
});

describe('amounts', () => {
  it('never shows a negative remaining balance', () => {
    const loan = loanFixture({ amount: 1_000_00, rateBp: 0, dueAt: 10, status: 'active' });
    loan.repayments.push({
      index: 0,
      amount: 5_000_00,
      method: 'Cash',
      note: '',
      receiptKey: null,
      receiptSha256: null,
      submittedAt: 0,
      status: 'confirmed',
      responseNote: null,
      respondedAt: null,
      contest: null,
    });
    const a = amounts(loan, 0);
    expect(a.confirmed).toBe(5_000_00);
    expect(a.remaining).toBe(0);
  });

  it('stops charging late fees once the loan is settled', () => {
    const loan = loanFixture({ amount: 1_000_00, rateBp: 1_000, durationDays: 30, dueAt: 0, status: 'completed' });
    expect(amounts(loan, 365 * DAY_MS).lateCharge).toBe(0);
  });
});
