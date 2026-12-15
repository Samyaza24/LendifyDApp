// Postgres schema. Money is bigint centavos read as numbers; business dates are `date` read as 'YYYY-MM-DD'.

import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  date,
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
import {
  COLLATERAL_KINDS,
  FREQUENCIES,
  INTEREST_METHODS,
  LOAN_STATUSES,
  PAYMENT_METHODS,
  PAYOFF_RULES,
  PRODUCT_KINDS,
  STAFF_ROLES,
  type EventKind,
  type Fee,
  type LoanTerms,
} from '@lendify/domain';

const money = (name: string) => bigint(name, { mode: 'number' });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const day = (name: string) => date(name, { mode: 'string' });
const createdAt = () => ts('created_at').notNull().defaultNow();

export const staffRoleEnum = pgEnum('staff_role', STAFF_ROLES);
export const contactChannelEnum = pgEnum('contact_channel', ['sms', 'email']);
export const productKindEnum = pgEnum('product_kind', PRODUCT_KINDS);
export const interestMethodEnum = pgEnum('interest_method', INTEREST_METHODS);
export const frequencyEnum = pgEnum('frequency', FREQUENCIES);
export const payoffRuleEnum = pgEnum('payoff_rule', PAYOFF_RULES);
export const loanStatusEnum = pgEnum('loan_status', LOAN_STATUSES);
export const collateralKindEnum = pgEnum('collateral_kind', COLLATERAL_KINDS);
export const collateralStatusEnum = pgEnum('collateral_status', ['recorded', 'held', 'released', 'foreclosed']);
export const paymentMethodEnum = pgEnum('payment_method', PAYMENT_METHODS);
export const paymentStatusEnum = pgEnum('payment_status', ['posted', 'for_remittance', 'reversed']);
export const activityKindEnum = pgEnum('activity_kind', ['call', 'sms', 'visit', 'other']);
export const promiseStatusEnum = pgEnum('promise_status', ['open', 'kept', 'broken']);
export const anchorStatusEnum = pgEnum('anchor_status', ['pending', 'confirmed', 'failed']);

// ---------- company ----------

/** Single row (id = 1) */
export const companySettings = pgTable('company_settings', {
  id: integer('id').primaryKey().default(1),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  secRegistration: text('sec_registration').notNull().default(''),
  tin: text('tin').notNull().default(''),
  writeOffDpd: integer('write_off_dpd').notNull().default(180),
  reminderDaysBefore: integer('reminder_days_before').notNull().default(3),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const branches = pgTable('branches', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Short code used in loan and receipt numbers, e.g. "MNL" */
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const staff = pgTable('staff', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  role: staffRoleEnum('role').notNull(),
  branchId: uuid('branch_id').references(() => branches.id),
  /** Null: no limit */
  approvalLimit: money('approval_limit'),
  contactChannel: contactChannelEnum('contact_channel').notNull(),
  /** Encrypted phone or email */
  contactEnc: text('contact_enc').notNull(),
  /** Keyed hash of the contact, for sign-in */
  contactLookup: text('contact_lookup').notNull().unique(),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

// ---------- sign-in ----------

export const otpScopeEnum = pgEnum('otp_scope', ['staff', 'client']);

export const otpCodes = pgTable(
  'otp_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Which sign-in the code is for; a staff code never signs in a client */
    scope: otpScopeEnum('scope').notNull().default('staff'),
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
    /** SHA-256 of the cookie token */
    id: text('id').primaryKey(),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_staff_idx').on(t.staffId)],
);

// ---------- clients ----------

export const clients = pgTable(
  'clients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Human-readable number, e.g. "MNL-000123" */
    clientNo: text('client_no').notNull().unique(),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id),
    /** Names stay searchable; other personal data is encrypted */
    firstName: text('first_name').notNull(),
    middleName: text('middle_name').notNull().default(''),
    lastName: text('last_name').notNull(),
    birthDateEnc: text('birth_date_enc'),
    addressEnc: text('address_enc'),
    contactChannel: contactChannelEnum('contact_channel'),
    contactEnc: text('contact_enc'),
    contactLookup: text('contact_lookup').unique(),
    idTypeEnc: text('id_type_enc'),
    idNumberEnc: text('id_number_enc'),
    employerEnc: text('employer_enc'),
    monthlyIncomeEnc: text('monthly_income_enc'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => staff.id),
    createdAt: createdAt(),
    /** Personal data erased; loan records kept */
    anonymizedAt: ts('anonymized_at'),
  },
  (t) => [index('clients_name_idx').on(t.lastName, t.firstName), index('clients_branch_idx').on(t.branchId)],
);

/** Client portal sessions, separate from staff sessions */
export const clientSessions = pgTable(
  'client_sessions',
  {
    /** SHA-256 of the cookie token */
    id: text('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [index('client_sessions_client_idx').on(t.clientId)],
);

// ---------- products ----------

export const products = pgTable('products', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  kind: productKindEnum('kind').notNull(),
  method: interestMethodEnum('method').notNull(),
  frequency: frequencyEnum('frequency').notNull(),
  ratePerMonthBp: integer('rate_per_month_bp').notNull(),
  minPrincipal: money('min_principal').notNull(),
  maxPrincipal: money('max_principal').notNull(),
  minInstallments: integer('min_installments').notNull(),
  maxInstallments: integer('max_installments').notNull(),
  fees: jsonb('fees').$type<Fee[]>().notNull(),
  penaltyRateBp: integer('penalty_rate_bp').notNull(),
  penaltyGraceDays: integer('penalty_grace_days').notNull(),
  penaltyCapBp: integer('penalty_cap_bp').notNull(),
  payoffRule: payoffRuleEnum('payoff_rule').notNull(),
  requiresCollateral: boolean('requires_collateral').notNull(),
  maxLtvBp: integer('max_ltv_bp'),
  coMakersRequired: integer('co_makers_required').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

// ---------- loans ----------

export const loans = pgTable(
  'loans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Human-readable number, e.g. "MNL-2026-000123" */
    loanNo: text('loan_no').notNull().unique(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    terms: jsonb('terms').$type<LoanTerms>().notNull(),
    principal: money('principal').notNull(),
    purpose: text('purpose').notNull().default(''),
    creditNotes: text('credit_notes').notNull().default(''),
    restructureOf: uuid('restructure_of').references((): AnyPgColumn => loans.id),
    status: loanStatusEnum('status').notNull(),
    preparedBy: uuid('prepared_by')
      .notNull()
      .references(() => staff.id),
    createdAt: createdAt(),
    submittedAt: ts('submitted_at'),
    approvedBy: uuid('approved_by').references(() => staff.id),
    approvedAt: ts('approved_at'),
    releaseDate: day('release_date'),
    termsHash: text('terms_hash'),
    signedAt: ts('signed_at'),
    releaseMethod: paymentMethodEnum('release_method'),
    releaseReference: text('release_reference'),
    releasedBy: uuid('released_by').references(() => staff.id),
    releasedAt: ts('released_at'),
    closedAt: ts('closed_at'),
    /** Assigned field collector */
    collectorId: uuid('collector_id').references(() => staff.id),

    // Ledger snapshot for lists and reports, refreshed on every save and by the nightly sweep
    snapshotDate: day('snapshot_date'),
    principalBalance: money('principal_balance').notNull().default(0),
    outstanding: money('outstanding').notNull().default(0),
    dueNow: money('due_now').notNull().default(0),
    dpd: integer('dpd').notNull().default(0),
    nextDueDate: day('next_due_date'),

    /** Optimistic lock */
    version: integer('version').notNull().default(0),
  },
  (t) => [
    index('loans_client_idx').on(t.clientId, t.createdAt),
    index('loans_branch_status_idx').on(t.branchId, t.status),
    index('loans_status_idx').on(t.status, t.createdAt),
    index('loans_collector_idx')
      .on(t.collectorId, t.dpd)
      .where(sql`${t.status} = 'active'`),
    index('loans_open_idx')
      .on(t.id)
      .where(sql`${t.status} in ('active', 'written_off')`),
  ],
);

export const collateral = pgTable('collateral', {
  loanId: uuid('loan_id')
    .primaryKey()
    .references(() => loans.id, { onDelete: 'cascade' }),
  kind: collateralKindEnum('kind').notNull(),
  description: text('description').notNull(),
  documentRef: text('document_ref').notNull().default(''),
  appraisedValue: money('appraised_value'),
  appraisedBy: uuid('appraised_by').references(() => staff.id),
  appraisedAt: ts('appraised_at'),
  status: collateralStatusEnum('status').notNull(),
});

export const loanCoMakers = pgTable(
  'loan_co_makers',
  {
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id),
    position: integer('position').notNull(),
  },
  (t) => [primaryKey({ columns: [t.loanId, t.clientId] }), index('co_makers_client_idx').on(t.clientId)],
);

export const installments = pgTable(
  'installments',
  {
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    dueDate: day('due_date').notNull(),
    principal: money('principal').notNull(),
    interest: money('interest').notNull(),
  },
  (t) => [primaryKey({ columns: [t.loanId, t.number] }), index('installments_due_idx').on(t.dueDate)],
);

export const payments = pgTable(
  'payments',
  {
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id, { onDelete: 'cascade' }),
    idx: integer('idx').notNull(),
    date: day('date').notNull(),
    amount: money('amount').notNull(),
    method: paymentMethodEnum('method').notNull(),
    reference: text('reference').notNull().default(''),
    receiptNo: text('receipt_no').notNull().unique(),
    rebate: money('rebate').notNull().default(0),
    status: paymentStatusEnum('status').notNull(),
    postedBy: uuid('posted_by')
      .notNull()
      .references(() => staff.id),
    postedAt: ts('posted_at').notNull(),
    remittedBy: uuid('remitted_by').references(() => staff.id),
    remittedAt: ts('remitted_at'),
    reversedBy: uuid('reversed_by').references(() => staff.id),
    reversedAt: ts('reversed_at'),
    reverseReason: text('reverse_reason'),
  },
  (t) => [
    primaryKey({ columns: [t.loanId, t.idx] }),
    index('payments_date_idx').on(t.date),
    index('payments_remittance_idx')
      .on(t.postedBy)
      .where(sql`${t.status} = 'for_remittance'`),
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

// ---------- documents and collections ----------

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientId: uuid('client_id').references(() => clients.id),
    loanId: uuid('loan_id').references(() => loans.id),
    /** e.g. signed_agreement, government_id, payslip, collateral */
    kind: text('kind').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    contentType: text('content_type').notNull(),
    sha256: text('sha256').notNull(),
    size: integer('size').notNull(),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => staff.id),
    createdAt: createdAt(),
  },
  (t) => [index('documents_loan_idx').on(t.loanId), index('documents_client_idx').on(t.clientId)],
);

export const collectionActivities = pgTable(
  'collection_activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id),
    kind: activityKindEnum('kind').notNull(),
    outcome: text('outcome').notNull(),
    note: text('note').notNull().default(''),
    at: ts('at').notNull(),
  },
  (t) => [index('activities_loan_idx').on(t.loanId, t.at)],
);

export const promisesToPay = pgTable(
  'promises_to_pay',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id),
    promisedDate: day('promised_date').notNull(),
    amount: money('amount').notNull(),
    status: promiseStatusEnum('status').notNull().default('open'),
    createdAt: createdAt(),
    resolvedAt: ts('resolved_at'),
  },
  (t) => [
    index('promises_open_idx')
      .on(t.promisedDate)
      .where(sql`${t.status} = 'open'`),
    index('promises_loan_idx').on(t.loanId),
  ],
);

/** One row per reminder sent, so the sweep never sends the same one twice */
export const reminders = pgTable(
  'reminders',
  {
    loanId: uuid('loan_id')
      .notNull()
      .references(() => loans.id, { onDelete: 'cascade' }),
    installmentNo: integer('installment_no').notNull(),
    kind: text('kind').notNull(),
    sentAt: ts('sent_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.loanId, t.installmentNo, t.kind] })],
);

// ---------- system ----------

/** Named sequences for loan, client and receipt numbers */
export const counters = pgTable('counters', {
  name: text('name').primaryKey(),
  value: bigint('value', { mode: 'number' }).notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    loanId: uuid('loan_id'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    readAt: ts('read_at'),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_staff_idx').on(t.staffId, t.createdAt)],
);

/** Append-only, hash-chained (see audit.ts) */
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

/** Merkle roots of audit entries published on a public chain (plan step 4) */
export const chainAnchors = pgTable('chain_anchors', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  fromAuditId: bigint('from_audit_id', { mode: 'number' }).notNull(),
  toAuditId: bigint('to_audit_id', { mode: 'number' }).notNull(),
  merkleRoot: text('merkle_root').notNull(),
  network: text('network').notNull(),
  txHash: text('tx_hash'),
  blockNumber: bigint('block_number', { mode: 'number' }),
  status: anchorStatusEnum('status').notNull().default('pending'),
  createdAt: createdAt(),
  confirmedAt: ts('confirmed_at'),
});
