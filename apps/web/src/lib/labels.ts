// Display labels and tones for domain enums.

import type { CollateralKind, CollateralStatus, EventKind, LoanStatus, PaymentMethod, PaymentStatus, StaffRole } from '@lendify/domain';
import { peso } from './format';

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'bad' | 'accent';

export const STATUS: Record<LoanStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  submitted: { label: 'For approval', tone: 'info' },
  approved: { label: 'Approved', tone: 'info' },
  for_release: { label: 'For release', tone: 'warn' },
  active: { label: 'Active', tone: 'accent' },
  closed: { label: 'Paid', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  restructured: { label: 'Restructured', tone: 'neutral' },
  written_off: { label: 'Written off', tone: 'bad' },
};

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: Tone }> = {
  posted: { label: 'Posted', tone: 'ok' },
  for_remittance: { label: 'For remittance', tone: 'warn' },
  reversed: { label: 'Reversed', tone: 'bad' },
};

export const PAYMENT_METHOD: Record<PaymentMethod, string> = {
  cash: 'Cash',
  bank: 'Bank transfer',
  gcash: 'GCash',
  maya: 'Maya',
  check: 'Check',
  payroll: 'Salary deduction',
  restructure: 'Restructure',
};

export const COLLATERAL_KIND: Record<CollateralKind, string> = {
  vehicle: 'Vehicle',
  real_estate: 'Real estate',
  other: 'Other',
};

export const COLLATERAL_STATUS: Record<CollateralStatus, { label: string; tone: Tone }> = {
  recorded: { label: 'Recorded', tone: 'info' },
  held: { label: 'Held', tone: 'warn' },
  released: { label: 'Released', tone: 'ok' },
  foreclosed: { label: 'Foreclosed', tone: 'bad' },
};

export const ROLE: Record<StaffRole, string> = {
  admin: 'Administrator',
  manager: 'Manager',
  officer: 'Loan officer',
  cashier: 'Cashier',
  collector: 'Collector',
};

const quoted = (s: string) => (s ? `: “${s}”` : '');

export function describeEvent(kind: EventKind): string {
  switch (kind.type) {
    case 'created':
      return 'Application created';
    case 'updated':
      return 'Application edited';
    case 'collateral_appraised':
      return `Collateral appraised at ${peso(kind.value)}`;
    case 'submitted':
      return 'Submitted for approval';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return `Rejected${quoted(kind.reason)}`;
    case 'cancelled':
      return `Cancelled${quoted(kind.reason)}`;
    case 'documents_prepared':
      return `Documents prepared for release on ${kind.releaseDate}`;
    case 'signed':
      return 'Client signed the documents';
    case 'released':
      return `Released; net proceeds ${peso(kind.netProceeds)}`;
    case 'payment_posted':
      return `Payment of ${peso(kind.amount)} posted`;
    case 'payment_remitted':
      return `Payment #${kind.index + 1} remitted`;
    case 'payment_reversed':
      return `Payment #${kind.index + 1} reversed${quoted(kind.reason)}`;
    case 'reopened':
      return 'Reopened after a reversal';
    case 'closed':
      return 'Fully paid';
    case 'restructured':
      return 'Restructured into a new loan';
    case 'written_off':
      return `Written off at ${kind.dpd} days past due`;
    case 'collateral_released':
      return 'Collateral released';
    case 'collateral_foreclosed':
      return 'Collateral foreclosed';
    case 'note':
      return kind.text;
  }
}

export function eventTone(kind: EventKind): Tone {
  switch (kind.type) {
    case 'released':
    case 'closed':
    case 'approved':
      return 'ok';
    case 'written_off':
    case 'payment_reversed':
    case 'collateral_foreclosed':
      return 'bad';
    case 'rejected':
    case 'reopened':
      return 'warn';
    default:
      return 'neutral';
  }
}
