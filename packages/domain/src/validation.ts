// Input schemas shared by the API (to validate) and the web app (to show errors
// before sending). Every free-text field is bounded.

import { z } from 'zod';
import { COLLATERAL_KINDS } from './types.ts';

export const MIN_LOAN = 100_00;
export const MAX_LOAN = 10_000_000_00;
/** 100% a year */
export const MAX_RATE_BP = 10_000;
export const MAX_DURATION_DAYS = 3_650;

const text = (label: string, max: number) => z.string().trim().max(max, `${label} cannot be longer than ${max} characters`);
const optionalText = (label: string, max: number) =>
  text(label, max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const sha256Hex = z.string().regex(/^[a-f0-9]{64}$/i, 'Must be a SHA-256 hex digest');

export const loanRequestSchema = z.object({
  lenderHandle: z.string().trim().min(1, 'Choose a lender'),
  amount: z.number().int().min(MIN_LOAN, 'Amount must be at least ₱100').max(MAX_LOAN, 'Amount cannot exceed ₱10,000,000'),
  rateBp: z.number().int().min(0).max(MAX_RATE_BP, 'Interest cannot exceed 100% a year'),
  durationDays: z.number().int().min(1, 'Term must be at least 1 day').max(MAX_DURATION_DAYS, 'Term cannot exceed 3,650 days'),
  purpose: text('Purpose', 500).default(''),
  collateral: z
    .object({
      kind: z.enum(COLLATERAL_KINDS),
      description: text('Collateral description', 200).min(1, 'Describe the collateral'),
      value: z
        .number()
        .int()
        .positive('Enter the collateral value')
        .max(MAX_LOAN * 10),
    })
    .nullable()
    .default(null),
});
export type LoanRequestBody = z.infer<typeof loanRequestSchema>;

export const repaymentSchema = z.object({
  amount: z.number().int().positive('Amount must be greater than 0'),
  method: text('Payment method', 60).min(1, 'Choose a payment method'),
  note: text('Note', 2000).default(''),
  receiptKey: z.string().max(300).nullable().default(null),
  receiptSha256: sha256Hex.nullable().default(null),
});
export type RepaymentBody = z.infer<typeof repaymentSchema>;

export const reasonSchema = z.object({ reason: text('Reason', 2000).default('') });
export const requiredReasonSchema = z.object({ reason: text('Reason', 2000).min(1, 'Give a reason') });
export const noteSchema = z.object({ note: text('Note', 2000).default('') });
export const signSchema = z.object({ termsHash: sha256Hex });

export const HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9_]{1,28}[a-z0-9])?$/;

export const profileSchema = z.object({
  displayName: text('Display name', 100).min(1, 'Enter the name people know you by'),
  handle: z.string().trim().toLowerCase().regex(HANDLE_PATTERN, 'Use 3 to 30 lowercase letters, numbers or underscores'),
  legalName: optionalText('Legal name', 100),
  employment: optionalText('Employment', 100),
  monthlyIncome: z.number().int().min(0).max(100_000_000_00).optional(),
  bankAccount: optionalText('Bank account', 200),
});
export type ProfileBody = z.infer<typeof profileSchema>;

/** Philippine mobile numbers in +63 form, or an email address */
export const contactSchema = z.union([
  z.object({
    channel: z.literal('sms'),
    destination: z
      .string()
      .trim()
      .regex(/^\+639\d{9}$/, 'Use a mobile number like +639171234567'),
  }),
  z.object({ channel: z.literal('email'), destination: z.email('Enter a valid email address').trim().toLowerCase() }),
]);
export type ContactBody = z.infer<typeof contactSchema>;
