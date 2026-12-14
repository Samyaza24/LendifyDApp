import { describe, expect, it } from 'vitest';
import { interest, progress, termTotal } from './finance';

// Same cases as the canister's finance.rs tests, so the preview matches what is enforced
describe('interest', () => {
  it('rounds to the nearest peso', () => {
    expect(interest(3_000n, 1_200, 30)).toBe(30n);
    expect(interest(10_000n, 1_000, 365)).toBe(1_000n);
    expect(interest(10_000n, 0, 365)).toBe(0n);
    expect(interest(1_825n, 1, 1_000)).toBe(1n);
  });

  it('adds up to the term total', () => {
    expect(termTotal(10_000n, 1_000, 30)).toBe(10_082n);
  });
});

describe('progress', () => {
  it('is bounded and safe for zero', () => {
    expect(progress(500n, 3_030n)).toBeCloseTo(16.5, 1);
    expect(progress(5_000n, 1_000n)).toBe(100);
    expect(progress(1n, 0n)).toBe(0);
  });
});
