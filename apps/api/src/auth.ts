// Staff sign-in with a one-time code (SMS or email) and cookie sessions.
// Codes: 6 digits, 10 minutes, 5 attempts, stored as a peppered hash.
// Sessions: random 32-byte token in an httpOnly cookie, stored as SHA-256; 12 hours, or 2 hours idle.

import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { DomainError, requirePermission, type Actor, type ContactBody, type Permission, type StaffRole } from '@lendify/domain';
import { otpCodes, sessions, staff } from '@lendify/db';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sha256Hex, type Deps } from './context.ts';

export const SESSION_COOKIE = 'lendify_session';
const CODE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 12 * 3_600_000;
const SESSION_IDLE_MS = 2 * 3_600_000;
const TOUCH_EVERY_MS = 60_000;

export interface SessionUser extends Actor {
  name: string;
  role: StaffRole;
  branchId: string | null;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

const codeHash = (deps: Deps, lookup: string, code: string) => sha256Hex(`${deps.config.OTP_PEPPER}:${lookup}:${code}`);

/** Sends a code only to active staff; the response is the same either way. */
export async function requestCode(deps: Deps, contact: ContactBody): Promise<void> {
  const lookup = deps.crypto.lookup(contact.destination);
  const [member] = await deps.db
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.contactLookup, lookup), eq(staff.active, true)))
    .limit(1);
  if (!member) return;
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await deps.db
    .insert(otpCodes)
    .values({ contactLookup: lookup, codeHash: codeHash(deps, lookup, code), expiresAt: new Date(deps.clock() + CODE_TTL_MS) });
  const text = `${code} is your Lendify sign-in code. It expires in 10 minutes. Never share it with anyone.`;
  if (contact.channel === 'sms') await deps.messenger.sendSms(contact.destination, text);
  else await deps.messenger.sendEmail(contact.destination, 'Your Lendify sign-in code', text);
}

/** @returns the staff id to sign in */
export async function verifyCode(deps: Deps, contact: ContactBody, code: string): Promise<string> {
  const now = deps.clock();
  const lookup = deps.crypto.lookup(contact.destination);
  const wrong = new DomainError('invalid', 'That code is wrong or has expired. Request a new one.');
  const [otp] = await deps.db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.contactLookup, lookup), isNull(otpCodes.consumedAt), gt(otpCodes.expiresAt, new Date(now))))
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  if (!otp || otp.attempts >= MAX_ATTEMPTS) throw wrong;

  const expected = Buffer.from(otp.codeHash, 'hex');
  const given = Buffer.from(codeHash(deps, lookup, code.trim()), 'hex');
  if (!timingSafeEqual(expected, given)) {
    await deps.db
      .update(otpCodes)
      .set({ attempts: otp.attempts + 1 })
      .where(eq(otpCodes.id, otp.id));
    throw wrong;
  }
  const [member] = await deps.db
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.contactLookup, lookup), eq(staff.active, true)))
    .limit(1);
  if (!member) throw wrong;
  await deps.db
    .update(otpCodes)
    .set({ consumedAt: new Date(now) })
    .where(eq(otpCodes.id, otp.id));
  return member.id;
}

export async function startSession(deps: Deps, reply: FastifyReply, staffId: string, userAgent?: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const now = deps.clock();
  await deps.db.insert(sessions).values({
    id: sha256Hex(token),
    staffId,
    createdAt: new Date(now),
    lastSeenAt: new Date(now),
    expiresAt: new Date(now + SESSION_TTL_MS),
    userAgent: userAgent?.slice(0, 300),
  });
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: deps.config.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function endSession(deps: Deps, req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (req.user) await deps.db.delete(sessions).where(eq(sessions.id, req.user.sessionId));
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** End every session of a staff member (deactivation, role change) */
export async function endSessionsOf(deps: Deps, staffId: string): Promise<void> {
  await deps.db.delete(sessions).where(eq(sessions.staffId, staffId));
}

/** preHandler hook: resolve the cookie to an active staff member, or null */
export async function loadSession(deps: Deps, req: FastifyRequest): Promise<void> {
  req.user = null;
  const token = req.cookies[SESSION_COOKIE];
  if (!token) return;
  const id = sha256Hex(token);
  const now = deps.clock();
  const [row] = await deps.db
    .select({
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      staff: {
        id: staff.id,
        name: staff.name,
        role: staff.role,
        branchId: staff.branchId,
        approvalLimit: staff.approvalLimit,
        active: staff.active,
      },
    })
    .from(sessions)
    .innerJoin(staff, eq(staff.id, sessions.staffId))
    .where(eq(sessions.id, id))
    .limit(1);
  if (!row || !row.staff.active) return;
  if (row.expiresAt.getTime() <= now || now - row.lastSeenAt.getTime() > SESSION_IDLE_MS) {
    await deps.db.delete(sessions).where(eq(sessions.id, id));
    return;
  }
  if (now - row.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await deps.db
      .update(sessions)
      .set({ lastSeenAt: new Date(now) })
      .where(eq(sessions.id, id));
  }
  const { active: _active, ...member } = row.staff;
  req.user = { ...member, sessionId: id };
}

export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw new DomainError('unauthenticated', 'Please sign in.');
  return req.user;
}

export function requireCan(req: FastifyRequest, permission: Permission): SessionUser {
  const user = requireUser(req);
  requirePermission(user, permission);
  return user;
}

/** Staff assigned to a branch see only that branch; staff without a branch see all */
export function canSeeBranch(user: SessionUser, branchId: string): boolean {
  return user.branchId === null || user.branchId === branchId;
}
