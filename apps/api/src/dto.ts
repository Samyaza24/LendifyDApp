// What the API returns. Imported by the web app as types only, so both sides
// change together. Times are milliseconds since the epoch; money is centavos.

import type {
  Amounts,
  BorrowLimit,
  Centavos,
  Collateral,
  ErrorKind,
  LoanEvent,
  LoanStatus,
  Millis,
  NextAction,
  RepaymentStatus,
  TrackRecord,
  Viewer,
} from '@lendify/domain';

export type Role = 'user' | 'support' | 'admin';

export interface ErrorDto {
  error: { kind: ErrorKind | 'signup_required'; message: string; details?: Record<string, unknown> };
}

export interface PersonDto {
  id: string;
  handle: string | null;
  displayName: string;
}

export interface PublicProfileDto extends PersonDto {
  legalName: string | null;
  verified: boolean;
  creditScore: number;
  defaulted: boolean;
  memberSince: Millis;
  record: TrackRecord;
}

export interface MeDto extends PublicProfileDto {
  role: Role;
  verifiedUntil: Millis | null;
  contact: { channel: 'sms' | 'email'; masked: string };
  limit: BorrowLimit;
  unreadNotifications: number;
  /** Loans waiting on something from me */
  actionCount: number;
}

export interface PrivateProfileDto {
  contact: { channel: 'sms' | 'email'; value: string };
  employment: string | null;
  monthlyIncome: Centavos | null;
  bankAccount: string | null;
}

export interface RepaymentDto {
  index: number;
  amount: Centavos;
  method: string;
  note: string;
  hasReceipt: boolean;
  receiptSha256: string | null;
  submittedAt: Millis;
  status: RepaymentStatus;
  responseNote: string | null;
  respondedAt: Millis | null;
  contest: {
    reason: string;
    openedAt: Millis;
    resolvedAt: Millis | null;
    outcome: 'borrower' | 'lender' | null;
    resolutionNote: string | null;
  } | null;
}

export interface LoanDto {
  id: string;
  amount: Centavos;
  rateBp: number;
  durationDays: number;
  purpose: string;
  collateral: Collateral | null;
  status: LoanStatus;
  createdAt: Millis;
  acceptedAt: Millis | null;
  dueAt: Millis | null;
  termsHash: string | null;
  borrowerSignedAt: Millis | null;
  lenderSignedAt: Millis | null;
  repayments: RepaymentDto[];
  events: LoanEvent[];
}

export interface LoanSummaryDto {
  id: string;
  viewer: Viewer;
  counterparty: PersonDto;
  amount: Centavos;
  rateBp: number;
  durationDays: number;
  purpose: string;
  status: LoanStatus;
  createdAt: Millis;
  dueAt: Millis | null;
  amounts: Amounts;
  nextAction: NextAction | null;
}

export interface LoanDetailDto {
  loan: LoanDto;
  viewer: Viewer;
  amounts: Amounts;
  borrower: PublicProfileDto;
  lender: PublicProfileDto;
  nextAction: NextAction | null;
  canMarkDefaulted: boolean;
  canClaimCollateral: boolean;
  hasOpenContest: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface NotificationDto {
  id: number;
  kind: string;
  loanId: string | null;
  title: string;
  body: string;
  read: boolean;
  createdAt: Millis;
}

export interface AdminUserDto extends PersonDto {
  legalName: string | null;
  role: Role;
  verified: boolean;
  verifiedUntil: Millis | null;
  creditScore: number;
  defaulted: boolean;
  createdAt: Millis;
  deleted: boolean;
}

export interface VerificationDto {
  id: string;
  method: string;
  evidenceNote: string;
  verifiedBy: PersonDto;
  verifiedAt: Millis;
  expiresAt: Millis;
  revokedAt: Millis | null;
}

export interface ContestDto {
  loanId: string;
  index: number;
  amount: Centavos;
  method: string;
  borrower: PersonDto;
  lender: PersonDto;
  reason: string;
  rejectionReason: string | null;
  openedAt: Millis;
}

export interface AuditEntryDto {
  id: number;
  at: Millis;
  actor: PersonDto | null;
  action: string;
  entityType: string;
  entityId: string;
  data: Record<string, unknown>;
}

export interface UploadDto {
  key: string;
  sha256: string;
}
