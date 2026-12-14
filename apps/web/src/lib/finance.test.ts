import { describe, expect, it } from 'vitest';
import { interest, progress, termTotal } from './finance';

// The preview must match what the server charges
describe('finance preview', () => {
  it('uses the server rules', () => {
    expect(interest(3_000_00, 1_200, 30)).toBe(29_59);
    expect(termTotal({ amount: 10_000_00, rateBp: 1_000, durationDays: 30 })).toBe(10_082_19);
  });

  it('bounds progress', () => {
    expect(progress(500, 3_030)).toBeCloseTo(16.5, 1);
    expect(progress(5_000, 1_000)).toBe(100);
    expect(progress(1, 0)).toBe(0);
  });
});
