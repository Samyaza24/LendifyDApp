import { describe, expect, it } from 'vitest';
import { daysUntil, initials, parsePeso, percent, peso } from './format';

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

  it('formats basis points', () => {
    expect(percent(1200)).toBe('12%');
    expect(percent(1250)).toBe('12.5%');
  });

  it('counts days', () => {
    const now = Date.UTC(2026, 0, 1);
    expect(daysUntil(now + 2 * 86_400_000, now)).toBe(2);
  });

  it('builds initials', () => {
    expect(initials('Maria Clara Santos')).toBe('MS');
    expect(initials('alice')).toBe('A');
  });
});
