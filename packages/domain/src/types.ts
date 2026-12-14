// The loan record and everything it carries. Shared by the API, the worker and the web app.

/** Money is always integer centavos (₱1.00 = 100) */
export type Centavos = number;
/** Milliseconds since the Unix epoch */
export type Millis = number;
export type UserId = string;
export type LoanId = string;

export const LOAN_STATUSES = [
  'pending', // sent to the lender, waiting for an answer
  'funded', // accepted; waiting for both signatures
  'active',
  'overdue', // past the due date, still accepting payments
  'completed',
  'defaulted',
  'cancelled', // withdrawn by the borrower before activation
  'declined', // declined by the lender before activation
  'expired', // no answer within 30 days
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const COLLATERAL_KINDS = ['property', 'vehicle', 'jewelry', 'electronics', 'business_asset', 'crypto', 'other'] as const;
export type CollateralKind = (typeof COLLATERAL_KINDS)[number];

/** Collateral is a record both parties keep, not an asset the system holds */
export type CollateralState = 'pledged' | 'held' | 'returned' | 'claimed';

export interface Collateral {
  kind: CollateralKind;
  description: string;
  value: Centavos;
  state: CollateralState;
}

export type RepaymentStatus =
  | 'pending'
  | 'confirmed'
  | 'rejected'
  /** The lender asked about it; it can still be confirmed or rejected */
  | 'questioned';

/** A borrower's challenge to a rejected payment, settled by an administrator */
export interface Contest {
  reason: string;
  openedAt: Millis;
  resolvedAt: Millis | null;
  /** Who the administrator sided with */
  outcome: 'borrower' | 'lender' | null;
  resolvedBy: UserId | null;
  resolutionNote: string | null;
}

export interface Repayment {
  index: number;
  amount: Centavos;
  method: string;
  note: string;
  /** Object-storage key of an uploaded receipt, readable only by the two parties */
  receiptKey: string | null;
  /** SHA-256 hex of the receipt file */
  receiptSha256: string | null;
  submittedAt: Millis;
  status: RepaymentStatus;
  responseNote: string | null;
  respondedAt: Millis | null;
  contest: Contest | null;
}

export type Party = 'borrower' | 'lender';

/** Written by the system only, so the history cannot be forged */
export type EventKind =
  | { type: 'requested' }
  | { type: 'accepted' }
  | { type: 'declined'; reason: string }
  | { type: 'cancelled' }
  | { type: 'expired' }
  | { type: 'signed'; party: Party }
  | { type: 'activated' }
  | { type: 'repayment_logged'; index: number; amount: Centavos }
  | { type: 'repayment_confirmed'; index: number; amount: Centavos }
  | { type: 'repayment_rejected'; index: number; reason: string }
  | { type: 'repayment_questioned'; index: number; reason: string }
  | { type: 'contest_opened'; index: number; reason: string }
  | { type: 'contest_resolved'; index: number; outcome: 'borrower' | 'lender'; note: string }
  | { type: 'note'; text: string }
  | { type: 'overdue' }
  | { type: 'defaulted' }
  | { type: 'collateral_returned' }
  | { type: 'collateral_claimed' }
  | { type: 'completed' };

export interface LoanEvent {
  at: Millis;
  /** The person who caused it; the system's sweep acts as the borrower */
  by: UserId;
  kind: EventKind;
}

export interface Loan {
  id: LoanId;
  borrowerId: UserId;
  /** The lender the request was addressed to */
  lenderId: UserId;
  amount: Centavos;
  /** Annual simple interest in basis points (1200 = 12%) */
  rateBp: number;
  durationDays: number;
  purpose: string;
  collateral: Collateral | null;
  status: LoanStatus;
  createdAt: Millis;
  acceptedAt: Millis | null;
  dueAt: Millis | null;
  /** SHA-256 hex of the canonical terms, fixed when the lender accepts */
  termsHash: string | null;
  borrowerSignedAt: Millis | null;
  lenderSignedAt: Millis | null;
  repayments: Repayment[];
  events: LoanEvent[];
}

export type Viewer = 'borrower' | 'lender' | 'admin';

/** The one thing the viewer should do next on a loan */
export type NextAction = 'respond' | 'sign' | 'review_repayments' | 'pay';

export interface Amounts {
  principal: Centavos;
  interest: Centavos;
  lateCharge: Centavos;
  /** principal + interest + lateCharge */
  totalDue: Centavos;
  confirmed: Centavos;
  /** Logged but not yet settled */
  awaitingConfirmation: Centavos;
  /** totalDue - confirmed, never below 0 */
  remaining: Centavos;
}
