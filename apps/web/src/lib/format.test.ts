import { describe, expect, it } from 'vitest';
import { parsePeso, peso } from './format';

describe('format', () => {
  it('formats pesos from centavos, with centavos only when present', () => {
    expect(peso(3_000_00)).toBe('₱3,000');
    expect(peso(3_029_59)).toBe('₱3,029.59');
    expect(peso(0)).toBe('₱0');
  });

  it('parses typed peso amounts', () => {
    expect(parsePeso('3,000')).toBe(3_000_00);
    expect(parsePeso('₱ 1,234.5')).toBe(1_234_50);
    expect(parsePeso('12.345')).toBeNull();
    expect(parsePeso('abc')).toBeNull();
  });
});
