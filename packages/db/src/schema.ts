// Postgres schema. Money is bigint centavos read back as JS numbers (safe below
// 2^53, far above the ₱10M loan cap). Timestamps are timestamptz read as Date.

import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { EventKind } from '@lendify/domain';

const money = (name: string) => bigint(name, { mode: 'number' });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => ts('created_at').notNull().defaultNow();

export const roleEnum = pgEnum('role', ['user', 'support', 'admin']);
export const loanStatusEnum = pgEnum('loan_status', [
  'pending',
  'funded',
  'active',
  'overdue',
  'completed',
  'defaulted',
  'cancelled',
  'declined',
  'expired',
]);
export const collateralKindEnum = pgEnum('collateral_kind', [
  'property',
  'vehicle',
  'jewelry',
  'electronics',
  'business_asset',
  'crypto',
  'other',
]);
export const collateralStateEnum = pgEnum('collateral_state', ['pledged', 'held', 'returned', 'claimed']);
export const repaymentStatusEnum = pgEnum('repayment_status', ['pending', 'confirmed', 'rejected', 'questioned']);
export const contestOutcomeEnum = pgEnum('contest_outcome', ['borrower', 'lender']);
export const contactChannelEnum = pgEnum('contact_channel', ['sms', 'email']);

/** Public identity: what other people may see */
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** For invite links: lendify.ph/@handle */
  handle: text('handle').unique(),
  displayName: text('display_name').notNull(),
  legalName: text('legal_name'),
  role: roleEnum('role').notNull().default('user'),
  verifiedUntil: ts('verified_until'),
  creditScore: integer('credit_score').notNull().default(500),
  /** Set for good after a default; blocks new borrowing */
  defaulted: boolean('defaulted').notNull().default(false),
  createdAt: createdAt(),
  /** Personal data erased; loan history kept under an anonymous name */
  deletedAt: ts('deleted_at'),
});

/** Private data, encrypted at the application level (see crypto.ts) */
export const userPrivate = pgTable('user_private', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  contactChannel: contactChannelEnum('contact_channel').notNull(),
  /** Encrypted phone number or email */
  contactEnc: text('contact_enc').notNull(),
  /** Keyed hash of the normalised contact, for sign-in lookup without decrypting */
  contactLookup: text('contact_lookup').notNull().unique(),
  employmentEnc: text('employment_enc'),
  monthlyIncomeEnc: text('monthly_income_enc'),
  bankAccountEnc: text('bank_account_enc'),
  consentVersion: text('consent_version').notNull(),
  consentAt: ts('consent_at').notNull(),
});

export const otpCodes = pgTable(
  'otp_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contactLookup: text('contact_lookup').notNull(),
    codeHash: text('code_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: ts('consumed_at'),
    createdAt: createdAt(),
  },
  (t) => [index('otp_lookup_idx').on(t.contactLookup, t.createdAt)],
);

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 of the cookie token; the token itself is never stored */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const loans = pgTable(
  'loans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    borrowerId: uuid('borrower_id')
      .notNull()
      .references(() => users.id),
    lenderId: uuid('lender_id')
      .notNull()
      .references(() => users.id),
    amount: money('amount').notNull(),
    rateBp: integer('rate_bp').notNull(),
    durationDays: integer('duration_days').notNull(),
    purpose: text('purpose').notNull().default(''),
    status: loanStatusEnum('status').notNull(),
    createdAt: createdAt(),
    acceptedAt: ts('accepted_at'),
    dueAt: ts('due_at'),
    termsHash: text('terms_hash'),
    borrowerSignedAt: ts('borrower_signed_at'),
    lenderSignedAt: ts('lender_signed_at'),
    collateralKind: collateralKindEnum('collateral_kind'),
    collateralDescription: text('collateral_description'),
    collateralValue: money('collateral_value'),
    collateralState: collateralStateEnum('collateral_state'),
    /** Optimistic lock: every write checks and bumps it, so concurrent changes cannot overwrite each other */
    version: integer('version').notNull().default(0),
  },
  (t) => [
    index('loans_borrower_idx').on(t.borrowerId, t.createdAt),
    index('loans_lender_idx').on(t.lenderId, t.createdAt),
    // The daily sweep reads only these
    index('loans_due_idx')
      .on(t.dueAt)
      .where(sql`${t.status} = 'active'`),
    index('loans_pending_idx')
      .on(t.createdAt)
      .where(sql`${t.status} = 'pending'`),
  ],
);

/** One row per loan for now; installment plans add more rows without changing loans */
export const installments = pgTable(
  'installments',
  {
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    dueAt: ts('due_at').notNull(),
    amount: money('amount').notNull(),
  },
  (t) => [primaryKey({ columns: [t.loanId, t.number] })],
);

export const repayments = pgTable(
  'repayments',
  {
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id, { onDelete: 'cascade' }),
    idx: integer('idx').notNull(),
    amount: money('amount').notNull(),
    method: text('method').notNull(),
    note: text('note').notNull().default(''),
    receiptKey: text('receipt_key'),
    receiptSha256: text('receipt_sha256'),
    submittedAt: ts('submitted_at').notNull(),
    status: repaymentStatusEnum('status').notNull(),
    responseNote: text('response_note'),
    respondedAt: ts('responded_at'),
    contestReason: text('contest_reason'),
    contestOpenedAt: ts('contest_opened_at'),
    contestResolvedAt: ts('contest_resolved_at'),
    contestOutcome: contestOutcomeEnum('contest_outcome'),
    contestResolvedBy: uuid('contest_resolved_by'),
    contestResolutionNote: text('contest_resolution_note'),
  },
  (t) => [
    primaryKey({ columns: [t.loanId, t.idx] }),
    // The administrators' contest queue
    index('repayments_open_contest_idx')
      .on(t.contestOpenedAt)
      .where(sql`${t.contestOpenedAt} is not null and ${t.contestResolvedAt} is null`),
  ],
);

export const loanEvents = pgTable(
  'loan_events',
  {
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    at: ts('at').notNull(),
    by: uuid('by').notNull(),
    kind: jsonb('kind').$type<EventKind>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.loanId, t.seq] })],
);

export const notifications = pgTable(
  'notifications',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    loanId: uuid('loan_id'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    readAt: ts('read_at'),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
);

export const verifications = pgTable(
  'verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    verifiedBy: uuid('verified_by')
      .notNull()
      .references(() => users.id),
    /** e.g. "Government ID in person", "Video call with PhilSys ID" */
    method: text('method').notNull(),
    evidenceNote: text('evidence_note').notNull(),
    verifiedAt: createdAt(),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    revokedBy: uuid('revoked_by'),
  },
  (t) => [index('verifications_user_idx').on(t.userId, t.verifiedAt)],
);

/** Receipts uploaded but not yet attached to a repayment */
export const uploads = pgTable('uploads', {
  key: text('key').primaryKey(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  loanId: uuid('loan_id')
    .notNull()
    .references(() => loans.id, { onDelete: 'cascade' }),
  contentType: text('content_type').notNull(),
  /** Computed by the server from the uploaded bytes */
  sha256: text('sha256').notNull(),
  size: integer('size').notNull(),
  createdAt: createdAt(),
});

/**
 * Append-only record of every state change. Each row stores the hash of the
 * previous one, so editing or deleting a past row breaks the chain (see audit.ts).
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: createdAt(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    prevHash: text('prev_hash').notNull(),
    hash: text('hash').notNull(),
  },
  (t) => [index('audit_entity_idx').on(t.entityType, t.entityId), uniqueIndex('audit_hash_idx').on(t.hash)],
);
