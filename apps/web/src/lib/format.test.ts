import { describe, expect, it } from 'vitest';
import { daysUntil, initials, percent, peso, shortPrincipal } from './format';

describe('format', () => {
  it('formats pesos without decimals', () => {
    expect(peso(12345n)).toBe('₱12,345');
    expect(peso(0)).toBe('₱0');
  });

  it('formats basis points', () => {
    expect(percent(1200)).toBe('12%');
    expect(percent(1250)).toBe('12.5%');
  });

  it('shortens principals', () => {
    expect(shortPrincipal('awdj7-3t4xb-cl5iq-jjtsb-i2pqj-e2a5b-yrk4t-kbzc5-z4jeo-23ncb-rqe')).toBe('awdj7…rqe');
    expect(shortPrincipal('aaaaa-aa')).toBe('aaaaa-aa');
  });

  it('counts days', () => {
    const now = Date.UTC(2026, 0, 1);
    const inTwoDays = BigInt(now + 2 * 86_400_000) * 1_000_000n;
    expect(daysUntil(inTwoDays, now)).toBe(2);
  });

  it('builds initials', () => {
    expect(initials('Maria Clara Santos')).toBe('MS');
    expect(initials('alice')).toBe('A');
  });
});
