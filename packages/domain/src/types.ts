// Domain types shared by the API, worker and web app.

/** Money is always integer centavos (₱1.00 = 100) */
export type Centavos = number;
/** Milliseconds since the Unix epoch, for when something happened */
export type Millis = number;
/** A calendar date in Manila, 'YYYY-MM-DD', for business dates: release, due and payment dates */
export type CivilDate = string;
export type StaffId = string;
export type ClientId = string;
export type LoanId = string;

export const STAFF_ROLES = ['admin', 'manager', 'officer', 'cashier', 'collector'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** The staff member performing an action */
export interface Actor {
  id: StaffId;
  role: StaffRole;
  /** Largest principal this person may approve; null means no limit */
  approvalLimit: Centavos | null;
}

export const PRODUCT_KINDS = ['personal', 'microfinance', 'secured'] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

/** flat: add-on interest on the original principal; diminishing: interest on the remaining balance */
export const INTEREST_METHODS = ['flat', 'diminishing'] as const;
export type InterestMethod = (typeof INTEREST_METHODS)[number];

export const FREQUENCIES = ['weekly', 'semi_monthly', 'monthly'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

/** Interest charged on early full payment */
export const PAYOFF_RULES = ['full_interest', 'waive_future_interest'] as const;
export type PayoffRule = (typeof PAYOFF_RULES)[number];

/** A charge deducted from the proceeds at release */
export type Fee =
  | { name: string; kind: 'percent'; bp: number }
  | { name: string; kind: 'fixed'; amount: Centavos }
  /** `amount` for each `per` of principal or part of it, e.g. documentary stamp tax */
  | { name: string; kind: 'per_bracket'; per: Centavos; amount: Centavos };

export interface PenaltyRule {
  /** Per month, on the overdue installment amount */
  rateBp: number;
  /** Days after the due date before penalties start */
  graceDays: number;
  /** Total penalties never exceed this share of the principal */
  capBp: number;
}

/** A loan product offered by the company */
export interface Product {
  id: string;
  name: string;
  kind: ProductKind;
  method: InterestMethod;
  frequency: Frequency;
  ratePerMonthBp: number;
  minPrincipal: Centavos;
  maxPrincipal: Centavos;
  minInstallments: number;
  maxInstallments: number;
  fees: Fee[];
  penalty: PenaltyRule;
  payoffRule: PayoffRule;
  requiresCollateral: boolean;
  /** Largest loan as a share of the appraised collateral value; null when not secured */
  maxLtvBp: number | null;
  coMakersRequired: number;
  active: boolean;
}

/** Snapshot of the product's rules taken when the loan is created */
export interface LoanTerms {
  productId: string;
  productName: string;
  kind: ProductKind;
  method: InterestMethod;
  frequency: Frequency;
  ratePerMonthBp: number;
  principal: Centavos;
  installments: number;
  fees: Fee[];
  penalty: PenaltyRule;
  payoffRule: PayoffRule;
  maxLtvBp: number | null;
}

export const COLLATERAL_KINDS = ['vehicle', 'real_estate', 'other'] as const;
export type CollateralKind = (typeof COLLATERAL_KINDS)[number];

/** recorded → held (at release) → released | foreclosed */
export type CollateralStatus = 'recorded' | 'held' | 'released' | 'foreclosed';

export interface Collateral {
  kind: CollateralKind;
  /** e.g. "2019 Honda Click 125, plate ABC 1234" */
  description: string;
  /** OR/CR number, TCT number, etc. */
  documentRef: string;
  appraisedValue: Centavos | null;
  appraisedBy: StaffId | null;
  appraisedAt: Millis | null;
  status: CollateralStatus;
}

export interface Installment {
  number: number;
  dueDate: CivilDate;
  principal: Centavos;
  interest: Centavos;
  /** principal + interest */
  amount: Centavos;
}

export const PAYMENT_METHODS = ['cash', 'bank', 'gcash', 'maya', 'check', 'payroll', 'restructure'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** `for_remittance`: collected in the field, not yet turned over to the cashier */
export type PaymentStatus = 'posted' | 'for_remittance' | 'reversed';

export interface Payment {
  index: number;
  /** When the client paid */
  date: CivilDate;
  amount: Centavos;
  method: PaymentMethod;
  reference: string;
  receiptNo: string;
  /** Interest waived by an early full payment (see PayoffRule) */
  rebate: Centavos;
  status: PaymentStatus;
  postedBy: StaffId;
  postedAt: Millis;
  remittedBy: StaffId | null;
  remittedAt: Millis | null;
  reversedBy: StaffId | null;
  reversedAt: Millis | null;
  reverseReason: string | null;
}

export const LOAN_STATUSES = [
  'draft', // being prepared by a loan officer
  'submitted', // waiting for approval
  'approved', // approved; documents are prepared for a release date
  'for_release', // client signed; waiting for the cashier
  'active', // released; being repaid
  'closed', // fully paid
  'rejected',
  'cancelled',
  'restructured', // replaced by a new loan for the remaining balance
  'written_off',
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export interface Release {
  method: PaymentMethod;
  reference: string;
  by: StaffId;
  at: Millis;
}

/** Loan history entries, written only by domain rules */
export type EventKind =
  | { type: 'created' }
  | { type: 'updated' }
  | { type: 'collateral_appraised'; value: Centavos }
  | { type: 'submitted' }
  | { type: 'approved' }
  | { type: 'rejected'; reason: string }
  | { type: 'cancelled'; reason: string }
  | { type: 'documents_prepared'; releaseDate: CivilDate; termsHash: string }
  | { type: 'signed' }
  | { type: 'released'; netProceeds: Centavos }
  | { type: 'payment_posted'; index: number; amount: Centavos }
  | { type: 'payment_remitted'; index: number }
  | { type: 'payment_reversed'; index: number; reason: string }
  | { type: 'reopened' }
  | { type: 'closed' }
  | { type: 'restructured'; into: LoanId }
  | { type: 'written_off'; dpd: number }
  | { type: 'collateral_released' }
  | { type: 'collateral_foreclosed' }
  | { type: 'note'; text: string };

export interface LoanEvent {
  at: Millis;
  by: StaffId;
  kind: EventKind;
}

export interface Loan {
  id: LoanId;
  clientId: ClientId;
  branchId: string;
  terms: LoanTerms;
  purpose: string;
  collateral: Collateral | null;
  coMakerIds: ClientId[];
  /** Credit investigation notes by the officer */
  creditNotes: string;
  /** The loan this one replaces, for a restructure */
  restructureOf: LoanId | null;
  status: LoanStatus;
  preparedBy: StaffId;
  createdAt: Millis;
  submittedAt: Millis | null;
  approvedBy: StaffId | null;
  approvedAt: Millis | null;
  /** Set when documents are prepared; the schedule starts here */
  releaseDate: CivilDate | null;
  schedule: Installment[];
  /** SHA-256 hex of the canonical terms the client signs */
  termsHash: string | null;
  signedAt: Millis | null;
  release: Release | null;
  payments: Payment[];
  closedAt: Millis | null;
  events: LoanEvent[];
}
