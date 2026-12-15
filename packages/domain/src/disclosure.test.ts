import { describe, expect, it } from 'vitest';
import { disclose } from './disclosure.ts';
import { feeAmount, termsFrom } from './products.ts';
import { buildSchedule } from './schedule.ts';
import { SALARY } from './test-fixtures.ts';
import type { Product } from './types.ts';

const RELEASE = '2026-01-05';

function disclosureFor(product: Product) {
  const terms = termsFrom(product, 10_000_00, 6);
  return disclose(terms, RELEASE, buildSchedule(terms, RELEASE));
}

describe('disclosure', () => {
  it('without fees, the EIR is the add-on rate converted (about 4.95%/month)', () => {
    const d = disclosureFor({ ...SALARY, fees: [] });
    expect(d.netProceeds).toBe(10_000_00);
    expect(d.financeCharge).toBe(1_800_00);
    expect(d.totalPayments).toBe(11_800_00);
    expect(d.eirMonthly).toBeGreaterThan(0.0485);
    expect(d.eirMonthly).toBeLessThan(0.0505);
    expect(d.eirAnnual).toBeCloseTo(d.eirMonthly * 12, 10);
  });

  it('fees reduce the proceeds and raise the EIR', () => {
    const plain = disclosureFor({ ...SALARY, fees: [] });
    const d = disclosureFor(SALARY);
    expect(d.totalFees).toBe(300_00);
    expect(d.netProceeds).toBe(9_700_00);
    expect(d.financeCharge).toBe(2_100_00);
    expect(d.eirMonthly).toBeGreaterThan(plain.eirMonthly);
  });

  it('bracket fees charge per bracket or part of one', () => {
    const dst = { name: 'DST', kind: 'per_bracket', per: 200_00, amount: 1_50 } as const;
    expect(feeAmount(dst, 10_000_00)).toBe(75_00);
    expect(feeAmount(dst, 10_050_00)).toBe(76_50);
  });
});
