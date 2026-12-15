import { describe, expect, it } from 'vitest';
import { addMonths, civilDateAt, daysBetween, isCivilDate, weekday } from './dates.ts';
import { mulDiv, splitEven } from './money.ts';
import { termsFrom } from './products.ts';
import { buildSchedule, dueDates, flatInterest } from './schedule.ts';
import { SALARY, SECURED, WEEKLY } from './test-fixtures.ts';

describe('dates', () => {
  it('validates and does arithmetic on calendar dates', () => {
    expect(isCivilDate('2026-02-28')).toBe(true);
    expect(isCivilDate('2026-02-29')).toBe(false);
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(daysBetween('2026-01-05', '2026-02-05')).toBe(31);
    expect(weekday('2026-02-15')).toBe(0);
    expect(civilDateAt(Date.UTC(2026, 0, 4, 17))).toBe('2026-01-05');
  });
});

describe('money', () => {
  it('rounds half up and splits with the remainder last', () => {
    expect(mulDiv(1, 1, 2)).toBe(1);
    expect(mulDiv(10_000_000_00, 1_000 * 260, 10_000)).toBe(260_000_000_00);
    expect(splitEven(10_000_00, 6)).toEqual([1_666_67, 1_666_67, 1_666_67, 1_666_67, 1_666_67, 1_666_65]);
    expect(splitEven(3, 5)).toEqual([0, 0, 0, 0, 3]);
  });
});

describe('due dates', () => {
  it('monthly keeps the release day, clamps to month-end and skips Sundays', () => {
    expect(dueDates('2026-01-05', 'monthly', 6)).toEqual([
      '2026-02-05',
      '2026-03-05',
      '2026-04-06',
      '2026-05-05',
      '2026-06-05',
      '2026-07-06',
    ]);
    expect(dueDates('2026-01-31', 'monthly', 3)).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('semi-monthly falls on the 15th and month-end, at least 10 days out', () => {
    expect(dueDates('2026-01-05', 'semi_monthly', 4)).toEqual(['2026-01-15', '2026-01-31', '2026-02-16', '2026-02-28']);
    expect(dueDates('2026-01-10', 'semi_monthly', 2)).toEqual(['2026-01-31', '2026-02-16']);
  });

  it('weekly is every 7 days', () => {
    expect(dueDates('2026-01-05', 'weekly', 3)).toEqual(['2026-01-12', '2026-01-19', '2026-01-26']);
  });
});

describe('flat schedule', () => {
  it('₱10,000 at 3%/month for 6 months', () => {
    const s = buildSchedule(termsFrom(SALARY, 10_000_00, 6), '2026-01-05');
    expect(s.map((i) => i.amount)).toEqual([1_966_67, 1_966_67, 1_966_67, 1_966_67, 1_966_67, 1_966_65]);
    expect(s.reduce((a, i) => a + i.interest, 0)).toBe(1_800_00);
    expect(s.reduce((a, i) => a + i.principal, 0)).toBe(10_000_00);
  });

  it('weekly interest uses 12/52 of a month per week', () => {
    // 10,000 × 2.5% × 24 × 12/52 = 1,384.615…
    expect(flatInterest(termsFrom(WEEKLY, 10_000_00, 24))).toBe(1_384_62);
  });
});

describe('diminishing schedule', () => {
  it('level payments on the remaining balance', () => {
    const terms = { ...termsFrom(SECURED, 10_000_00, 6), ratePerMonthBp: 300 };
    const s = buildSchedule(terms, '2026-01-05');
    expect(s[0]!.interest).toBe(300_00);
    for (const i of s.slice(0, 5)) expect(i.amount).toBe(1_845_98);
    expect(Math.abs(s[5]!.amount - 1_845_98)).toBeLessThanOrEqual(5);
    expect(s.reduce((a, i) => a + i.principal, 0)).toBe(10_000_00);
    expect(s[1]!.interest).toBeLessThan(s[0]!.interest);
  });

  it('zero rate repays principal only', () => {
    const s = buildSchedule({ ...termsFrom(SECURED, 9_000_00, 3), ratePerMonthBp: 0 }, '2026-01-05');
    expect(s.map((i) => i.amount)).toEqual([3_000_00, 3_000_00, 3_000_00]);
  });
});
