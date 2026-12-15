// Staff in-app notices are written in the caller's transaction; outbound messages are queued
// after it commits. Client messages are held outside 8am–9pm Manila (SEC fair collection rules).

import { notifications, staff, type Db } from '@lendify/db';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Deps } from '../context.ts';
import type { MessageJob, Recipient } from '../ports.ts';
import type { StaffRole } from '@lendify/domain';

export interface Notice {
  staffId: string;
  kind: string;
  loanId: string | null;
  title: string;
  body: string;
}

export interface Outbound {
  to: Recipient;
  subject: string;
  text: string;
  channels: ('sms' | 'email')[];
}

const MANILA_OFFSET_MS = 8 * 3_600_000;
const HOUR_MS = 3_600_000;
export const SEND_FROM_HOUR = 8;
export const SEND_UNTIL_HOUR = 21;

/** Earliest allowed time to message a client, or undefined if `now` is allowed */
export function clientSendTime(now: number): Date | undefined {
  const local = now + MANILA_OFFSET_MS;
  const hour = Math.floor(local / HOUR_MS) % 24;
  if (hour >= SEND_FROM_HOUR && hour < SEND_UNTIL_HOUR) return undefined;
  const dayStart = local - (local % (24 * HOUR_MS));
  const next = hour < SEND_FROM_HOUR ? dayStart + SEND_FROM_HOUR * HOUR_MS : dayStart + (24 + SEND_FROM_HOUR) * HOUR_MS;
  return new Date(next - MANILA_OFFSET_MS);
}

export async function insertNotices(tx: Db, notices: Notice[], now: number): Promise<void> {
  if (notices.length === 0) return;
  await tx.insert(notifications).values(notices.map((n) => ({ ...n, createdAt: new Date(now) })));
}

export async function queueMessages(deps: Deps, messages: Outbound[]): Promise<void> {
  for (const m of messages) {
    const job: MessageJob = { to: m.to, subject: m.subject, text: m.text, channels: m.channels };
    const startAfter = m.to.type === 'client' ? clientSendTime(deps.clock()) : undefined;
    await deps.queue.send('message.send', { ...job }, startAfter ? { startAfter } : undefined);
  }
}

/** Active staff with one of `roles` who can see `branchId` */
export async function staffFor(db: Db, branchId: string, roles: StaffRole[]): Promise<string[]> {
  const rows = await db
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.active, true), inArray(staff.role, roles), or(eq(staff.branchId, branchId), isNull(staff.branchId))));
  return rows.map((r) => r.id);
}
