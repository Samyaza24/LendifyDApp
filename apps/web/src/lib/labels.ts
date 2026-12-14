// Words and tones for the server's enums, in one place.

import type { CollateralKind, CollateralState, EventKind, LoanStatus, NextAction, RepaymentStatus } from '@lendify/domain';
import { peso } from './format';

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'bad' | 'accent';

export const STATUS: Record<LoanStatus, { label: string; tone: Tone; hint: string }> = {
  pending: { label: 'Awaiting lender', tone: 'info', hint: 'Sent to the lender, waiting for an answer.' },
  funded: { label: 'Awaiting signatures', tone: 'warn', hint: 'Accepted. Both parties must sign to activate it.' },
  active: { label: 'Active', tone: 'accent', hint: 'Signed by both parties. Repayments are open.' },
  overdue: { label: 'Overdue', tone: 'bad', hint: 'Past the due date. Late charges are adding up; payments are still accepted.' },
  completed: { label: 'Repaid', tone: 'ok', hint: 'Fully repaid and closed.' },
  defaulted: { label: 'Defaulted', tone: 'bad', hint: 'Marked as defaulted by the lender.' },
  cancelled: { label: 'Cancelled', tone: 'neutral', hint: 'Withdrawn by the borrower.' },
  declined: { label: 'Declined', tone: 'neutral', hint: 'Declined by the lender.' },
  expired: { label: 'Expired', tone: 'neutral', hint: 'No answer within 30 days.' },
};

export const REPAYMENT_STATUS: Record<RepaymentStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Awaiting confirmation', tone: 'warn' },
  confirmed: { label: 'Confirmed', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'bad' },
  questioned: { label: 'Questioned', tone: 'warn' },
};

export const COLLATERAL_KIND: Record<CollateralKind, string> = {
  property: 'Property',
  vehicle: 'Vehicle',
  jewelry: 'Jewelry',
  electronics: 'Electronics',
  business_asset: 'Business asset',
  crypto: 'Crypto',
  other: 'Other',
};

export const COLLATERAL_STATE: Record<CollateralState, { label: string; tone: Tone }> = {
  pledged: { label: 'Pledged', tone: 'info' },
  held: { label: 'Held', tone: 'warn' },
  returned: { label: 'Returned', tone: 'ok' },
  claimed: { label: 'Claimed by lender', tone: 'bad' },
};

export const NEXT_ACTION: Record<NextAction, string> = {
  respond: 'Review request',
  sign: 'Sign agreement',
  review_repayments: 'Review payment',
  pay: 'Payment due',
};

export const PAYMENT_METHODS = ['Bank transfer', 'GCash', 'Maya', 'Cash', 'Check', 'Other'];

const quoted = (s: string) => (s ? `: “${s}”` : '');

/** One line for the loan timeline */
export function describeEvent(kind: EventKind): string {
  switch (kind.type) {
    case 'requested':
      return 'Loan requested';
    case 'accepted':
      return 'Lender accepted the request';
    case 'declined':
      return `Lender declined the request${quoted(kind.reason)}`;
    case 'cancelled':
      return 'Borrower withdrew the request';
    case 'expired':
      return 'Request expired without an answer';
    case 'signed':
      return `${kind.party === 'borrower' ? 'Borrower' : 'Lender'} signed the agreement`;
    case 'activated':
      return 'Loan activated';
    case 'repayment_logged':
      return `Payment of ${peso(kind.amount)} logged`;
    case 'repayment_confirmed':
      return `Payment of ${peso(kind.amount)} confirmed`;
    case 'repayment_rejected':
      return `Payment #${kind.index + 1} rejected${quoted(kind.reason)}`;
    case 'repayment_questioned':
      return `Payment #${kind.index + 1} questioned${quoted(kind.reason)}`;
    case 'contest_opened':
      return `Borrower contested payment #${kind.index + 1}${quoted(kind.reason)}`;
    case 'contest_resolved':
      return `Administrator sided with the ${kind.outcome} on payment #${kind.index + 1}${quoted(kind.note)}`;
    case 'note':
      return kind.text;
    case 'overdue':
      return 'Due date passed; late charges started';
    case 'defaulted':
      return 'Loan marked as defaulted';
    case 'collateral_returned':
      return 'Collateral returned to the borrower';
    case 'collateral_claimed':
      return 'Lender claimed the collateral';
    case 'completed':
      return 'Loan fully repaid';
  }
}

export function eventTone(kind: EventKind): Tone {
  switch (kind.type) {
    case 'completed':
    case 'repayment_confirmed':
    case 'activated':
      return 'ok';
    case 'overdue':
    case 'defaulted':
    case 'collateral_claimed':
    case 'repayment_rejected':
      return 'bad';
    case 'repayment_questioned':
    case 'declined':
    case 'contest_opened':
      return 'warn';
    case 'contest_resolved':
      return 'info';
    default:
      return 'neutral';
  }
}
