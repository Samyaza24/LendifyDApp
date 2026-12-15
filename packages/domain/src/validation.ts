// Request schemas shared by the API and the web app. Free-text fields are bounded.

import { z } from 'zod';
import { isCivilDate } from './dates.ts';
import { COLLATERAL_KINDS, FREQUENCIES, INTEREST_METHODS, PAYMENT_METHODS, PAYOFF_RULES, PRODUCT_KINDS, STAFF_ROLES } from './types.ts';

export const MIN_LOAN = 1_000_00;
export const MAX_LOAN = 10_000_000_00;
/** 10% a month */
export const MAX_RATE_PER_MONTH_BP = 1_000;
export const MAX_INSTALLMENTS = 260;

const text = (label: string, max: number) => z.string().trim().max(max, `${label} cannot be longer than ${max} characters`);
const centavos = (label: string) => z.number().int(`${label} must be in whole centavos`).min(0);
const bp = (max: number) => z.number().int().min(0).max(max);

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

export const sha256Hex = z.string().regex(/^[a-f0-9]{64}$/i, 'Must be a SHA-256 hex digest');
export const civilDate = z.string().refine(isCivilDate, 'Use a date like 2026-01-31');
export const id = z.string().min(1).max(64);

export const feeSchema = z.discriminatedUnion('kind', [
  z.object({ name: text('Fee name', 60).min(1), kind: z.literal('percent'), bp: bp(5_000) }),
  z.object({ name: text('Fee name', 60).min(1), kind: z.literal('fixed'), amount: centavos('Fee') }),
  z.object({
    name: text('Fee name', 60).min(1),
    kind: z.literal('per_bracket'),
    per: centavos('Bracket').min(1),
    amount: centavos('Fee'),
  }),
]);

export const productSchema = z
  .object({
    name: text('Name', 80).min(1, 'Name the product'),
    kind: z.enum(PRODUCT_KINDS),
    method: z.enum(INTEREST_METHODS),
    frequency: z.enum(FREQUENCIES),
    ratePerMonthBp: bp(MAX_RATE_PER_MONTH_BP),
    minPrincipal: centavos('Minimum').min(MIN_LOAN),
    maxPrincipal: centavos('Maximum').max(MAX_LOAN),
    minInstallments: z.number().int().min(1).max(MAX_INSTALLMENTS),
    maxInstallments: z.number().int().min(1).max(MAX_INSTALLMENTS),
    fees: z.array(feeSchema).max(10),
    penalty: z.object({ rateBp: bp(1_000), graceDays: z.number().int().min(0).max(60), capBp: bp(10_000) }),
    payoffRule: z.enum(PAYOFF_RULES),
    requiresCollateral: z.boolean(),
    maxLtvBp: bp(10_000).nullable(),
    coMakersRequired: z.number().int().min(0).max(5),
    active: z.boolean().default(true),
  })
  .refine((p) => p.minPrincipal <= p.maxPrincipal, { message: 'Minimum is above maximum', path: ['minPrincipal'] })
  .refine((p) => p.minInstallments <= p.maxInstallments, { message: 'Minimum is above maximum', path: ['minInstallments'] });
export type ProductBody = z.infer<typeof productSchema>;

export const collateralSchema = z.object({
  kind: z.enum(COLLATERAL_KINDS),
  description: text('Description', 200).min(1, 'Describe the collateral'),
  documentRef: text('Document number', 100).default(''),
});

export const applicationSchema = z.object({
  clientId: id,
  productId: id,
  principal: centavos('Amount').min(MIN_LOAN).max(MAX_LOAN),
  installments: z.number().int().min(1).max(MAX_INSTALLMENTS),
  purpose: text('Purpose', 500).default(''),
  collateral: collateralSchema.nullable().default(null),
  coMakerIds: z.array(id).max(5).default([]),
});
export type ApplicationBody = z.infer<typeof applicationSchema>;

export const appraisalSchema = z.object({ value: centavos('Value').min(1) });
export const submitSchema = z.object({ creditNotes: text('Credit notes', 5_000).min(1, 'Add the credit investigation notes') });
export const documentsSchema = z.object({ releaseDate: civilDate });
export const signSchema = z.object({ termsHash: sha256Hex });

export const releaseSchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  reference: text('Reference', 100).default(''),
});

export const paymentSchema = z.object({
  date: civilDate,
  amount: centavos('Amount').min(1),
  method: z.enum(PAYMENT_METHODS).exclude(['restructure']),
  reference: text('Reference', 100).default(''),
  payoff: z.boolean().default(false),
});
export type PaymentBody = z.infer<typeof paymentSchema>;

export const reasonSchema = z.object({ reason: text('Reason', 2_000).min(1, 'Give a reason') });
export const noteSchema = z.object({ text: text('Note', 2_000).min(1, 'Note cannot be empty') });

export const staffSchema = z.object({
  name: text('Name', 100).min(1),
  role: z.enum(STAFF_ROLES),
  branchId: id.nullable(),
  approvalLimit: centavos('Approval limit').nullable(),
  contact: contactSchema,
  active: z.boolean().default(true),
});
export type StaffBody = z.infer<typeof staffSchema>;

export const branchSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,6}$/, 'Use 2 to 6 letters or digits'),
  name: text('Name', 100).min(1),
  address: text('Address', 300).default(''),
  active: z.boolean().default(true),
});
export type BranchBody = z.infer<typeof branchSchema>;

export const settingsSchema = z.object({
  name: text('Company name', 150).min(1),
  address: text('Address', 300).default(''),
  secRegistration: text('SEC registration', 60).default(''),
  tin: text('TIN', 30).default(''),
  writeOffDpd: z.number().int().min(30).max(1_000),
  reminderDaysBefore: z.number().int().min(0).max(14),
});
export type SettingsBody = z.infer<typeof settingsSchema>;

export const clientSchema = z.object({
  branchId: id,
  firstName: text('First name', 80).min(1, 'Enter the first name'),
  middleName: text('Middle name', 80).default(''),
  lastName: text('Last name', 80).min(1, 'Enter the last name'),
  birthDate: civilDate.nullable().default(null),
  address: text('Address', 300).default(''),
  contact: contactSchema.nullable().default(null),
  idType: text('ID type', 60).default(''),
  idNumber: text('ID number', 60).default(''),
  employer: text('Employer or business', 150).default(''),
  monthlyIncome: centavos('Monthly income').nullable().default(null),
});
export type ClientBody = z.infer<typeof clientSchema>;
