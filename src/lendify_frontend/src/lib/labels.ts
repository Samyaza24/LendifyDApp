// Words and tones for the canister's enums, in one place.

import {
  CollateralKind,
  CollateralState,
  LoanStatus,
  NextAction,
  Party,
  RepaymentStatus,
  type EventKind,
} from '../bindings/lendify_backend';
import { peso } from './format';

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'bad' | 'accent';

export const STATUS: Record<LoanStatus, { label: string; tone: Tone; hint: string }> = {
  [LoanStatus.Pending]: { label: 'Awaiting lender', tone: 'info', hint: 'Sent to the lender, waiting for an answer.' },
  [LoanStatus.Funded]: { label: 'Awaiting signatures', tone: 'warn', hint: 'Accepted. Both parties must sign to activate it.' },
  [LoanStatus.Active]: { label: 'Active', tone: 'accent', hint: 'Signed by both parties. Repayments are open.' },
  [LoanStatus.Incomplete]: { label: 'Overdue', tone: 'bad', hint: 'Past the due date. Late charges are accruing; payments are still accepted.' },
  [LoanStatus.Completed]: { label: 'Repaid', tone: 'ok', hint: 'Fully repaid and closed.' },
  [LoanStatus.Defaulted]: { label: 'Defaulted', tone: 'bad', hint: 'Marked as defaulted by the lender.' },
  [LoanStatus.Cancelled]: { label: 'Cancelled', tone: 'neutral', hint: 'Withdrawn by the borrower.' },
  [LoanStatus.Rejected]: { label: 'Declined', tone: 'neutral', hint: 'Declined by the lender.' },
  [LoanStatus.Expired]: { label: 'Expired', tone: 'neutral', hint: 'No answer within 30 days.' },
};

export const OPEN_STATUSES: LoanStatus[] = [LoanStatus.Pending, LoanStatus.Funded, LoanStatus.Active, LoanStatus.Incomplete];

export const REPAYMENT_STATUS: Record<RepaymentStatus, { label: string; tone: Tone }> = {
  [RepaymentStatus.Pending]: { label: 'Awaiting confirmation', tone: 'warn' },
  [RepaymentStatus.Confirmed]: { label: 'Confirmed', tone: 'ok' },
  [RepaymentStatus.Rejected]: { label: 'Rejected', tone: 'bad' },
  [RepaymentStatus.Disputed]: { label: 'Questioned', tone: 'warn' },
};

export const COLLATERAL_KIND: Record<CollateralKind, string> = {
  [CollateralKind.Property]: 'Property',
  [CollateralKind.Vehicle]: 'Vehicle',
  [CollateralKind.Jewelry]: 'Jewelry',
  [CollateralKind.Electronics]: 'Electronics',
  [CollateralKind.BusinessAsset]: 'Business asset',
  [CollateralKind.Crypto]: 'Crypto',
  [CollateralKind.Other]: 'Other',
};

export const COLLATERAL_STATE: Record<CollateralState, { label: string; tone: Tone }> = {
  [CollateralState.Pledged]: { label: 'Pledged', tone: 'info' },
  [CollateralState.Locked]: { label: 'Held', tone: 'warn' },
  [CollateralState.Released]: { label: 'Returned', tone: 'ok' },
  [CollateralState.Claimed]: { label: 'Claimed by lender', tone: 'bad' },
};

export const NEXT_ACTION: Record<NextAction, string> = {
  [NextAction.Respond]: 'Review request',
  [NextAction.Sign]: 'Sign agreement',
  [NextAction.ReviewRepayments]: 'Review payment',
  [NextAction.Pay]: 'Payment due',
};

export const PAYMENT_METHODS = ['Bank transfer', 'GCash', 'Maya', 'Cash', 'Check', 'Other'];

/** One line for the loan timeline */
export function describeEvent(kind: EventKind): string {
  switch (kind.__kind__) {
    case 'Requested':
      return 'Loan requested';
    case 'Accepted':
      return 'Lender accepted the request';
    case 'Declined':
      return kind.Declined.reason ? `Lender declined: “${kind.Declined.reason}”` : 'Lender declined the request';
    case 'Cancelled':
      return 'Borrower withdrew the request';
    case 'Expired':
      return 'Request expired without an answer';
    case 'Signed':
      return `${kind.Signed.party === Party.Borrower ? 'Borrower' : 'Lender'} signed the agreement`;
    case 'Activated':
      return 'Loan activated';
    case 'RepaymentLogged':
      return `Payment of ${peso(kind.RepaymentLogged.amount)} logged`;
    case 'RepaymentConfirmed':
      return `Payment of ${peso(kind.RepaymentConfirmed.amount)} confirmed`;
    case 'RepaymentRejected':
      return `Payment #${kind.RepaymentRejected.index + 1} rejected${kind.RepaymentRejected.reason ? `: “${kind.RepaymentRejected.reason}”` : ''}`;
    case 'RepaymentDisputed':
      return `Payment #${kind.RepaymentDisputed.index + 1} questioned${kind.RepaymentDisputed.reason ? `: “${kind.RepaymentDisputed.reason}”` : ''}`;
    case 'Note':
      return kind.Note.text;
    case 'Overdue':
      return 'Due date passed; late charges started';
    case 'Defaulted':
      return 'Loan marked as defaulted';
    case 'CollateralReleased':
      return 'Collateral returned to the borrower';
    case 'CollateralClaimed':
      return 'Lender claimed the collateral';
    case 'Completed':
      return 'Loan fully repaid';
  }
}

export function eventTone(kind: EventKind): Tone {
  switch (kind.__kind__) {
    case 'Completed':
    case 'RepaymentConfirmed':
    case 'Activated':
      return 'ok';
    case 'Overdue':
    case 'Defaulted':
    case 'CollateralClaimed':
    case 'RepaymentRejected':
      return 'bad';
    case 'RepaymentDisputed':
    case 'Declined':
      return 'warn';
    default:
      return 'neutral';
  }
}
