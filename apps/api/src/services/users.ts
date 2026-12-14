import {
  borrowLimit,
  nextAction,
  notFound,
  trackRecord,
  viewerOf,
  type BorrowLimit,
  type Loan,
  type TrackRecord,
} from '@lendify/domain';
import { allLoansOf, notifications, userPrivate, users, type Db } from '@lendify/db';
import { and, count, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { Deps } from '../context.ts';
import type { MeDto, PersonDto, PublicProfileDto } from '../dto.ts';

type UserRow = typeof users.$inferSelect;

export const isVerified = (u: Pick<UserRow, 'verifiedUntil'>, now: number) => u.verifiedUntil !== null && u.verifiedUntil.getTime() > now;

export function toPerson(u: Pick<UserRow, 'id' | 'handle' | 'displayName'>): PersonDto {
  return { id: u.id, handle: u.handle, displayName: u.displayName };
}

export async function getUser(db: Db, id: string): Promise<UserRow> {
  const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!u) throw notFound('That person was not found');
  return u;
}

export async function findByHandle(db: Db, handle: string): Promise<UserRow | null> {
  const [u] = await db
    .select()
    .from(users)
    .where(and(eq(users.handle, handle.trim().toLowerCase().replace(/^@/, '')), isNull(users.deletedAt)))
    .limit(1);
  return u ?? null;
}

/** Which of these people are verified right now */
export async function verifiedAmong(db: Db, ids: string[], now: number): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.id, ids), gt(users.verifiedUntil, new Date(now))));
  return new Set(rows.map((r) => r.id));
}

export interface Standing {
  user: UserRow;
  loans: Loan[];
  record: TrackRecord;
  limit: BorrowLimit;
}

export async function standingOf(db: Db, userId: string, now: number): Promise<Standing> {
  const user = await getUser(db, userId);
  const loans = await allLoansOf(db, userId);
  const verified = await verifiedAmong(db, [...new Set(loans.map((l) => l.lenderId))], now);
  return {
    user,
    loans,
    record: trackRecord(userId, loans, verified),
    limit: borrowLimit({ id: userId, verified: isVerified(user, now), defaulted: user.defaulted }, loans, verified),
  };
}

export async function publicProfile(db: Db, userId: string, now: number): Promise<PublicProfileDto> {
  const { user, record } = await standingOf(db, userId, now);
  return {
    ...toPerson(user),
    legalName: user.legalName,
    verified: isVerified(user, now),
    creditScore: user.creditScore,
    defaulted: user.defaulted,
    memberSince: user.createdAt.getTime(),
    record,
  };
}

function mask(channel: 'sms' | 'email', value: string): string {
  if (channel === 'sms') return `${value.slice(0, 4)}•••••${value.slice(-3)}`;
  const [local = '', domain = ''] = value.split('@');
  return `${local.slice(0, 2)}•••@${domain}`;
}

export async function me(deps: Deps, userId: string): Promise<MeDto> {
  const now = deps.clock();
  const { user, loans, record, limit } = await standingOf(deps.db, userId, now);
  const [priv] = await deps.db.select().from(userPrivate).where(eq(userPrivate.userId, userId)).limit(1);
  const [unread] = await deps.db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  const actionCount = loans.filter((l) => {
    const v = viewerOf(l, userId, false);
    return v !== null && nextAction(l, v, now) !== null;
  }).length;
  const contact = priv ? deps.crypto.decrypt(priv.contactEnc) : '';
  return {
    ...toPerson(user),
    legalName: user.legalName,
    verified: isVerified(user, now),
    verifiedUntil: user.verifiedUntil?.getTime() ?? null,
    creditScore: user.creditScore,
    defaulted: user.defaulted,
    memberSince: user.createdAt.getTime(),
    record,
    role: user.role,
    contact: { channel: priv?.contactChannel ?? 'email', masked: priv ? mask(priv.contactChannel, contact) : '' },
    limit,
    unreadNotifications: unread?.n ?? 0,
    actionCount,
  };
}

/** Move a credit score, clamped to 0..1000, inside the caller's transaction */
export async function adjustScore(tx: Db, userId: string, delta: number, extra: { defaulted?: true } = {}): Promise<void> {
  if (delta === 0 && !extra.defaulted) return;
  await tx
    .update(users)
    .set({
      creditScore: sql`least(1000, greatest(0, ${users.creditScore} + ${delta}))`,
      ...(extra.defaulted ? { defaulted: true } : {}),
    })
    .where(eq(users.id, userId));
}
