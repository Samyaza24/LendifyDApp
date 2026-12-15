// Calendar date arithmetic on 'YYYY-MM-DD' strings (computed at UTC midnight).

import type { CivilDate, Millis } from './types.ts';

const DAY_MS = 86_400_000;
const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parts(d: CivilDate): [number, number, number] {
  const m = PATTERN.exec(d);
  if (!m) throw new Error(`Not a date: ${d}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function toMs(d: CivilDate): number {
  const [y, m, day] = parts(d);
  return Date.UTC(y, m - 1, day);
}

function fromMs(ms: number): CivilDate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isCivilDate(s: string): boolean {
  return PATTERN.test(s) && fromMs(toMs(s)) === s;
}

export function addDays(d: CivilDate, n: number): CivilDate {
  return fromMs(toMs(d) + n * DAY_MS);
}

/** b - a in days */
export function daysBetween(a: CivilDate, b: CivilDate): number {
  return Math.round((toMs(b) - toMs(a)) / DAY_MS);
}

export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function civil(year: number, month: number, day: number): CivilDate {
  return fromMs(Date.UTC(year, month - 1, day));
}

/** `n` months after `d` on `anchorDay`, clamped to month-end */
export function addMonths(d: CivilDate, n: number, anchorDay = parts(d)[2]): CivilDate {
  const [y, m] = parts(d);
  const index = y * 12 + (m - 1) + n;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return civil(year, month, Math.min(anchorDay, lastDayOfMonth(year, month)));
}

/** 0 = Sunday */
export function weekday(d: CivilDate): number {
  return new Date(toMs(d)).getUTCDay();
}

export function yearMonthDay(d: CivilDate): [number, number, number] {
  return parts(d);
}

/** Calendar date at `at` in `timeZone` */
export function civilDateAt(at: Millis, timeZone = 'Asia/Manila'): CivilDate {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

export const minDate = (a: CivilDate, b: CivilDate) => (a < b ? a : b);
export const maxDate = (a: CivilDate, b: CivilDate) => (a > b ? a : b);
