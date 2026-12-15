// API response shapes, imported by the web app as types. Times are epoch milliseconds; money is centavos;
// business dates are 'YYYY-MM-DD'.

import type {
  AgingBucket,
  Centavos,
  CivilDate,
  Disclosure,
  ErrorKind,
  Ledger,
  Loan,
  LoanStatus,
  Millis,
  PaymentMethod,
  PaymentStatus,
  PayoffQuote,
  Product,
  StaffRole,
} from '@lendify/domain';

export interface ErrorDto {
  error: { kind: ErrorKind | 'signup_required'; message: string; details?: Record<string, unknown> };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ContactDto {
  channel: 'sms' | 'email';
  /** Masked unless the caller may see it in full */
  value: string;
}

/** The signed-in staff member */
export interface MeDto {
  id: string;
  name: string;
  role: StaffRole;
  branchId: string | null;
  approvalLimit: Centavos | null;
  contact: ContactDto;
  unreadNotifications: number;
}

export interface SettingsDto {
  name: string;
  address: string;
  secRegistration: string;
  tin: string;
  writeOffDpd: number;
  reminderDaysBefore: number;
}

export interface BranchDto {
  id: string;
  code: string;
  name: string;
  address: string;
  active: boolean;
}

export interface StaffDto {
  id: string;
  name: string;
  role: StaffRole;
  branchId: string | null;
  approvalLimit: Centavos | null;
  contact: ContactDto;
  active: boolean;
}

export type ProductDto = Product;

export interface ClientSummaryDto {
  id: string;
  clientNo: string;
  branchId: string;
  name: string;
}

export interface ClientDto extends ClientSummaryDto {
  firstName: string;
  middleName: string;
  lastName: string;
  birthDate: CivilDate | null;
  address: string;
  contact: { channel: 'sms' | 'email'; destination: string } | null;
  idType: string;
  idNumber: string;
  employer: string;
  monthlyIncome: Centavos | null;
  createdAt: Millis;
  anonymized: boolean;
}

export interface LoanSummaryDto {
  id: string;
  loanNo: string;
  client: ClientSummaryDto;
  branchId: string;
  productName: string;
  principal: Centavos;
  status: LoanStatus;
  createdAt: Millis;
  releaseDate: CivilDate | null;
  outstanding: Centavos;
  dueNow: Centavos;
  dpd: number;
  nextDueDate: CivilDate | null;
  collectorId: string | null;
}

export interface DocumentDto {
  id: string;
  kind: string;
  contentType: string;
  sha256: string;
  size: number;
  uploadedBy: string;
  createdAt: Millis;
}

export interface LoanDetailDto {
  loanNo: string;
  collectorId: string | null;
  loan: Loan;
  client: ClientSummaryDto;
  coMakers: ClientSummaryDto[];
  /** Business date the figures are computed for */
  today: CivilDate;
  /** From release on */
  ledger: Ledger | null;
  /** Once documents are prepared */
  disclosure: Disclosure | null;
  payoff: PayoffQuote | null;
  documents: DocumentDto[];
  /** Staff names by id for everyone named on the loan */
  staffNames: Record<string, string>;
}

export interface ActivityDto {
  id: string;
  staffId: string;
  kind: 'call' | 'sms' | 'visit' | 'other';
  outcome: string;
  note: string;
  at: Millis;
}

export interface PromiseDto {
  id: string;
  staffId: string;
  promisedDate: CivilDate;
  amount: Centavos;
  status: 'open' | 'kept' | 'broken';
  createdAt: Millis;
}

export interface CollectionItemDto extends LoanSummaryDto {
  lastActivity: ActivityDto | null;
  openPromise: PromiseDto | null;
}

export interface RemittanceDto {
  loanId: string;
  loanNo: string;
  clientName: string;
  index: number;
  date: CivilDate;
  amount: Centavos;
  method: PaymentMethod;
  receiptNo: string;
  postedBy: string;
  postedAt: Millis;
}

export interface PortfolioReportDto {
  asOf: CivilDate;
  activeLoans: number;
  principalOutstanding: Centavos;
  totalOutstanding: Centavos;
  aging: { bucket: AgingBucket; loans: number; principal: Centavos }[];
  par30: number;
  par60: number;
  par90: number;
  writtenOff: { loans: number; outstanding: Centavos };
}

export interface CollectionsReportDto {
  from: CivilDate;
  to: CivilDate;
  /** Scheduled installments falling due in the period */
  due: Centavos;
  collected: Centavos;
  /** collected / due; null when nothing was due */
  efficiency: number | null;
}

export interface DisbursementsReportDto {
  from: CivilDate;
  to: CivilDate;
  loans: number;
  principal: Centavos;
  fees: Centavos;
  netProceeds: Centavos;
  byProduct: { productName: string; loans: number; principal: Centavos }[];
}

export interface CashReportDto {
  date: CivilDate;
  collections: { staffId: string; method: PaymentMethod; status: PaymentStatus; count: number; amount: Centavos }[];
  releases: { staffId: string; method: PaymentMethod; count: number; netProceeds: Centavos }[];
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

// ---------- client portal ----------

export interface PortalMeDto {
  id: string;
  name: string;
  clientNo: string;
  companyName: string;
}

export interface PortalLoanDto {
  id: string;
  loanNo: string;
  status: LoanStatus;
  productName: string;
  principal: Centavos;
  releaseDate: CivilDate | null;
  outstanding: Centavos;
  dueNow: Centavos;
  dpd: number;
  nextDueDate: CivilDate | null;
}

export interface PortalPaymentDto {
  index: number;
  date: CivilDate;
  amount: Centavos;
  method: PaymentMethod;
  receiptNo: string;
  status: PaymentStatus;
  /** Verification code for the receipt, once recorded */
  verifyHash: string | null;
}

export interface PortalLoanDetailDto extends PortalLoanDto {
  today: CivilDate;
  terms: Loan['terms'];
  ledger: Ledger | null;
  disclosure: Disclosure | null;
  payoff: PayoffQuote | null;
  payments: PortalPaymentDto[];
  /** Verification code for the signed terms */
  termsVerifyHash: string | null;
}

/** Public proof that an audit entry is unchanged and was published on a blockchain */
export interface VerificationDto {
  entry: {
    id: number;
    at: Millis;
    action: string;
    entityType: string;
    hash: string;
    intact: boolean;
    /** Non-personal facts a document holder can compare: terms fingerprint, payment amount */
    details: Record<string, string | number>;
  };
  anchor: {
    merkleRoot: string;
    network: string;
    txHash: string;
    blockNumber: number;
    confirmedAt: Millis;
    explorerUrl: string | null;
    proof: { hash: string; side: 'left' | 'right' }[];
    proofValid: boolean;
  } | null;
}

export interface AnchorDto {
  id: number;
  fromAuditId: number;
  toAuditId: number;
  merkleRoot: string;
  network: string;
  txHash: string | null;
  blockNumber: number | null;
  status: 'pending' | 'confirmed' | 'failed';
  createdAt: Millis;
  confirmedAt: Millis | null;
}

export interface AuditEntryDto {
  id: number;
  at: Millis;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  data: Record<string, unknown>;
  hash: string;
}
