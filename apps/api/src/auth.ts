// Sign-in with a one-time code sent by SMS or email, and cookie sessions.
//
// Codes: 6 digits, valid 10 minutes, 5 attempts, stored only as a peppered hash.
// Sessions: a random 32-byte token in an httpOnly cookie; the database keeps
// only its SHA-256. A session ends after 30 days, or 7 days without use.

import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { DomainError, forbidden, type ContactBody } from '@lendify/domain';
import { otpCodes, sessions, userPrivate, users } from '@lendify/db';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sha256Hex, type Deps } from './context.ts';
import type { Role } from './dto.ts';
import { SignupRequired } from './errors.ts';

export const SESSION_COOKIE = 'lendify_session';
const CODE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 30 * 86_400_000;
const SESSION_IDLE_MS = 7 * 86_400_000;
const TOUCH_EVERY_MS = 5 * 60_000;
export const CONSENT_VERSION = '2026-12';

export interface SessionUser {
  id: string;
  role: Role;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

const codeHash = (deps: Deps, lookup: string, code: string) => sha256Hex(`${deps.config.OTP_PEPPER}:${lookup}:${code}`);

/** Create a code and send it. Always succeeds from the caller's view, so it reveals nothing about accounts. */
export async function requestCode(deps: Deps, contact: ContactBody): Promise<void> {
  const lookup = deps.crypto.lookup(contact.destination);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await deps.db
    .insert(otpCodes)
    .values({ contactLookup: lookup, codeHash: codeHash(deps, lookup, code), expiresAt: new Date(deps.clock() + CODE_TTL_MS) });
  const text = `${code} is your Lendify sign-in code. It expires in 10 minutes. Never share it with anyone.`;
  if (contact.channel === 'sms') await deps.messenger.sendSms(contact.destination, text);
  else await deps.messenger.sendEmail(contact.destination, 'Your Lendify sign-in code', text);
}

export interface VerifyInput {
  contact: ContactBody;
  code: string;
  /** Required the first time, to create the account */
  signup?: { displayName: string; acceptTerms: true };
}

/** Check a code. Returns the user to sign in, creating the account on first sign-in. */
export async function verifyCode(deps: Deps, input: VerifyInput): Promise<{ userId: string; created: boolean }> {
  const now = deps.clock();
  const lookup = deps.crypto.lookup(input.contact.destination);
  const [otp] = await deps.db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.contactLookup, lookup), isNull(otpCodes.consumedAt), gt(otpCodes.expiresAt, new Date(now))))
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  const wrong = new DomainError('invalid', 'That code is wrong or has expired. Request a new one.');
  if (!otp || otp.attempts >= MAX_ATTEMPTS) throw wrong;

  const expected = Buffer.from(otp.codeHash, 'hex');
  const given = Buffer.from(codeHash(deps, lookup, input.code.trim()), 'hex');
  if (!timingSafeEqual(expected, given)) {
    await deps.db
      .update(otpCodes)
      .set({ attempts: otp.attempts + 1 })
      .where(eq(otpCodes.id, otp.id));
    throw wrong;
  }

  const [existing] = await deps.db
    .select({ userId: userPrivate.userId })
    .from(userPrivate)
    .where(eq(userPrivate.contactLookup, lookup))
    .limit(1);
  if (!existing && !input.signup) {
    // The code stays valid so the person can finish signing up with it
    throw new SignupRequired();
  }

  return deps.db.transaction(async (tx) => {
    await tx
      .update(otpCodes)
      .set({ consumedAt: new Date(now) })
      .where(eq(otpCodes.id, otp.id));
    if (existing) return { userId: existing.userId, created: false };
    const displayName = input.signup!.displayName.trim();
    const [user] = await tx
      .insert(users)
      .values({ displayName, handle: await freeHandle(tx as unknown as Deps['db'], displayName), createdAt: new Date(now) })
      .returning({ id: users.id });
    await tx.insert(userPrivate).values({
      userId: user!.id,
      contactChannel: input.contact.channel,
      contactEnc: deps.crypto.encrypt(input.contact.destination),
      contactLookup: lookup,
      consentVersion: CONSENT_VERSION,
      consentAt: new Date(now),
    });
    return { userId: user!.id, created: true };
  });
}

/** A readable, unused handle based on the name: "maria_santos", then "maria_santos2"... */
async function freeHandle(db: Deps['db'], name: string): Promise<string> {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'user';
  const padded = base.length < 3 ? `${base}_user` : base;
  for (let n = 0; n < 50; n++) {
    const candidate = n === 0 ? padded : `${padded}${n + 1}`;
    const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.handle, candidate)).limit(1);
    if (!taken) return candidate;
  }
  return `${padded}_${randomBytes(3).toString('hex')}`;
}

export async function startSession(deps: Deps, reply: FastifyReply, userId: string, userAgent?: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const now = deps.clock();
  await deps.db.insert(sessions).values({
    id: sha256Hex(token),
    userId,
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

/** onRequest hook: resolve the cookie to a user, or null */
export async function loadSession(deps: Deps, req: FastifyRequest): Promise<void> {
  req.user = null;
  const token = req.cookies[SESSION_COOKIE];
  if (!token) return;
  const id = sha256Hex(token);
  const now = deps.clock();
  const [row] = await deps.db
    .select({
      userId: sessions.userId,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      role: users.role,
      deletedAt: users.deletedAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .limit(1);
  if (!row || row.deletedAt) return;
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
  req.user = { id: row.userId, role: row.role, sessionId: id };
}

export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw new DomainError('unauthenticated', 'Please sign in.');
  return req.user;
}

const RANK: Record<Role, number> = { user: 0, support: 1, admin: 2 };

export function requireRole(req: FastifyRequest, role: Role): SessionUser {
  const user = requireUser(req);
  if (RANK[user.role] < RANK[role]) throw forbidden('You do not have access to this.');
  return user;
}

export function isStaff(user: SessionUser): boolean {
  return RANK[user.role] >= RANK.support;
}
