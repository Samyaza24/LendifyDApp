// Sign-in with a one-time code (SMS or email) for staff and for clients (portal), and cookie sessions.
// Codes: 6 digits, 10 minutes, 5 attempts, stored as a peppered hash and scoped to staff or client.
// Sessions: random 32-byte token in an httpOnly cookie, stored as SHA-256.
//   staff: 12 hours, 2 hours idle   client: 7 days, 1 day idle

import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { DomainError, requirePermission, type Actor, type ContactBody, type Permission, type StaffRole } from '@lendify/domain';
import { clientSessions, clients, otpCodes, sessions, staff } from '@lendify/db';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sha256Hex, type Deps } from './context.ts';

export const SESSION_COOKIE = 'lendify_session';
export const CLIENT_COOKIE = 'lendify_client';
const CODE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const HOUR = 3_600_000;
const TOUCH_EVERY_MS = 60_000;

type Scope = 'staff' | 'client';
const LIFETIME: Record<Scope, { ttl: number; idle: number }> = {
  staff: { ttl: 12 * HOUR, idle: 2 * HOUR },
  client: { ttl: 7 * 24 * HOUR, idle: 24 * HOUR },
};

export interface SessionUser extends Actor {
  name: string;
  role: StaffRole;
  branchId: string | null;
  sessionId: string;
}

export interface SessionClient {
  id: string;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
    client: SessionClient | null;
  }
}

const codeHash = (deps: Deps, scope: Scope, lookup: string, code: string) =>
  sha256Hex(`${deps.config.OTP_PEPPER}:${scope}:${lookup}:${code}`);

/** Id of the active staff member or client who signs in with this contact */
async function ownerOf(deps: Deps, scope: Scope, lookup: string): Promise<string | null> {
  if (scope === 'staff') {
    const [s] = await deps.db
      .select({ id: staff.id })
      .from(staff)
      .where(and(eq(staff.contactLookup, lookup), eq(staff.active, true)))
      .limit(1);
    return s?.id ?? null;
  }
  const [c] = await deps.db
    .select({ id: clients.id })
    .from(clients)
    .where(and(eq(clients.contactLookup, lookup), isNull(clients.anonymizedAt)))
    .limit(1);
  return c?.id ?? null;
}

/** Sends a code only to a registered contact; the response is the same either way. */
export async function requestCode(deps: Deps, contact: ContactBody, scope: Scope = 'staff'): Promise<void> {
  const lookup = deps.crypto.lookup(contact.destination);
  if (!(await ownerOf(deps, scope, lookup))) return;
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await deps.db.insert(otpCodes).values({
    scope,
    contactLookup: lookup,
    codeHash: codeHash(deps, scope, lookup, code),
    expiresAt: new Date(deps.clock() + CODE_TTL_MS),
  });
  const text = `${code} is your Lendify sign-in code. It expires in 10 minutes. Never share it with anyone.`;
  if (contact.channel === 'sms') await deps.messenger.sendSms(contact.destination, text);
  else await deps.messenger.sendEmail(contact.destination, 'Your Lendify sign-in code', text);
}

/** @returns the id of the staff member or client to sign in */
export async function verifyCode(deps: Deps, contact: ContactBody, code: string, scope: Scope = 'staff'): Promise<string> {
  const now = deps.clock();
  const lookup = deps.crypto.lookup(contact.destination);
  const wrong = new DomainError('invalid', 'That code is wrong or has expired. Request a new one.');
  const [otp] = await deps.db
    .select()
    .from(otpCodes)
    .where(
      and(
        eq(otpCodes.scope, scope),
        eq(otpCodes.contactLookup, lookup),
        isNull(otpCodes.consumedAt),
        gt(otpCodes.expiresAt, new Date(now)),
      ),
    )
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  if (!otp || otp.attempts >= MAX_ATTEMPTS) throw wrong;

  const expected = Buffer.from(otp.codeHash, 'hex');
  const given = Buffer.from(codeHash(deps, scope, lookup, code.trim()), 'hex');
  if (!timingSafeEqual(expected, given)) {
    await deps.db
      .update(otpCodes)
      .set({ attempts: otp.attempts + 1 })
      .where(eq(otpCodes.id, otp.id));
    throw wrong;
  }
  const owner = await ownerOf(deps, scope, lookup);
  if (!owner) throw wrong;
  await deps.db
    .update(otpCodes)
    .set({ consumedAt: new Date(now) })
    .where(eq(otpCodes.id, otp.id));
  return owner;
}

function setCookie(deps: Deps, reply: FastifyReply, name: string, token: string, ttl: number) {
  reply.setCookie(name, token, { httpOnly: true, secure: deps.config.cookieSecure, sameSite: 'lax', path: '/', maxAge: ttl / 1000 });
}

export async function startSession(deps: Deps, reply: FastifyReply, staffId: string, userAgent?: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const now = deps.clock();
  await deps.db.insert(sessions).values({
    id: sha256Hex(token),
    staffId,
    createdAt: new Date(now),
    lastSeenAt: new Date(now),
    expiresAt: new Date(now + LIFETIME.staff.ttl),
    userAgent: userAgent?.slice(0, 300),
  });
  setCookie(deps, reply, SESSION_COOKIE, token, LIFETIME.staff.ttl);
}

export async function startClientSession(deps: Deps, reply: FastifyReply, clientId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const now = deps.clock();
  await deps.db.insert(clientSessions).values({
    id: sha256Hex(token),
    clientId,
    createdAt: new Date(now),
    lastSeenAt: new Date(now),
    expiresAt: new Date(now + LIFETIME.client.ttl),
  });
  setCookie(deps, reply, CLIENT_COOKIE, token, LIFETIME.client.ttl);
}

export async function endSession(deps: Deps, req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (req.user) await deps.db.delete(sessions).where(eq(sessions.id, req.user.sessionId));
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

export async function endClientSession(deps: Deps, req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (req.client) await deps.db.delete(clientSessions).where(eq(clientSessions.id, req.client.sessionId));
  reply.clearCookie(CLIENT_COOKIE, { path: '/' });
}

/** End every session of a staff member (deactivation, role change) */
export async function endSessionsOf(deps: Deps, staffId: string): Promise<void> {
  await deps.db.delete(sessions).where(eq(sessions.staffId, staffId));
}

/** Expired or idle → delete and report false; otherwise refresh lastSeenAt now and then */
async function keepAlive(deps: Deps, scope: Scope, id: string, lastSeenAt: Date, expiresAt: Date): Promise<boolean> {
  const now = deps.clock();
  const table = scope === 'staff' ? sessions : clientSessions;
  if (expiresAt.getTime() <= now || now - lastSeenAt.getTime() > LIFETIME[scope].idle) {
    await deps.db.delete(table).where(eq(table.id, id));
    return false;
  }
  if (now - lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await deps.db
      .update(table)
      .set({ lastSeenAt: new Date(now) })
      .where(eq(table.id, id));
  }
  return true;
}

/** preHandler hook: resolve the cookies to an active staff member and/or a client */
export async function loadSession(deps: Deps, req: FastifyRequest): Promise<void> {
  req.user = null;
  req.client = null;
  const staffToken = req.cookies[SESSION_COOKIE];
  if (staffToken) {
    const id = sha256Hex(staffToken);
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
    if (row?.staff.active && (await keepAlive(deps, 'staff', id, row.lastSeenAt, row.expiresAt))) {
      const { active: _active, ...member } = row.staff;
      req.user = { ...member, sessionId: id };
    }
  }
  const clientToken = req.cookies[CLIENT_COOKIE];
  if (clientToken) {
    const id = sha256Hex(clientToken);
    const [row] = await deps.db
      .select({
        clientId: clientSessions.clientId,
        lastSeenAt: clientSessions.lastSeenAt,
        expiresAt: clientSessions.expiresAt,
        anonymizedAt: clients.anonymizedAt,
      })
      .from(clientSessions)
      .innerJoin(clients, eq(clients.id, clientSessions.clientId))
      .where(eq(clientSessions.id, id))
      .limit(1);
    if (row && !row.anonymizedAt && (await keepAlive(deps, 'client', id, row.lastSeenAt, row.expiresAt))) {
      req.client = { id: row.clientId, sessionId: id };
    }
  }
}

export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw new DomainError('unauthenticated', 'Please sign in.');
  return req.user;
}

export function requireClient(req: FastifyRequest): SessionClient {
  if (!req.client) throw new DomainError('unauthenticated', 'Please sign in.');
  return req.client;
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
