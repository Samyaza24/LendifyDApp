// lib/Types.mo - All type definitions
import Time "mo:base/Time";
import Principal "mo:base/Principal";

module {
  // Base types
  public type Timestamp = Int;
  public type LoanId = Nat;
  public type UserId = Principal;

  // User Account type (Enhanced with dual role support)
  public type UserAccount = {
    id: UserId;
    name: Text;
    email: Text;
    createdAt: Timestamp;
    isVerified: Bool;
    creditScore: Nat; // 0-1000
    totalBorrowed: Nat;
    totalLent: Nat;
    activeLoans: Nat;
    fullName: ?Text; // Borrower's full legal name
    phoneNumber: ?Text;
    address: ?Text;
    employmentStatus: ?Text;
    monthlyIncome: ?Nat;
    bankAccount: ?Text;
    identityVerified: Bool;
    allowPublicListing: Bool;
    shareFinancialDetails: Bool;
    
    // New enhanced fields
    borrowerStats: ?BorrowerStats;
    lenderStats: ?LenderStats;
    badges: [Badge];
    hasDefaulted: Bool; // Soft-liquidation marker
    defaultedLoans: [LoanId]; // List of defaulted loan IDs
  };

  // Event type
  public type Event = {
    id: Nat;
    kind: Text;
    caller: Principal;
    payload: Text;
    timestamp: Timestamp;
    eventHash: Text;
  };

  // Signature type
  public type Signature = {
    signer: Principal;
    sigText: Text;
    timestamp: Timestamp;
    sigHash: Text;
  };

  // Repayment Log Entry (by borrower)
  public type RepaymentLog = {
    id: Text; // Unique repayment_id hash
    loanId: LoanId;
    amount: Nat;
    timestamp: Timestamp;
    paymentMethod: Text; // "Cash", "GCash", "Bank", etc.
    evidenceUrl: ?Text; // Optional: link to uploaded evidence
    evidenceHash: ?Text; // Hash of evidence for verification
    notes: Text;
    submittedBy: Principal; // Borrower who logged it
    status: Text; // "pending", "confirmed", "rejected", "disputed"
    lenderResponse: ?LenderResponse;
    disputeDetails: ?Text;
  };

  // Lender response to repayment log
  public type LenderResponse = {
    respondedBy: Principal; // Lender
    action: Text; // "confirm", "reject", "dispute"
    timestamp: Timestamp;
    notes: Text;
  };

  // Legacy repayment type (for backward compatibility)
  public type Repayment = {
    amount: Nat;
    note: Text;
    timestamp: Timestamp;
    eventHash: Text;
  };

  // Repayment installment
  public type RepaymentInstallment = {
    installmentNumber: Nat;
    amount: Nat;
    dueDate: Timestamp;
    paidDate: ?Timestamp;
    isPaid: Bool;
    isOverdue: Bool;
    penaltyApplied: Nat;
  };

  // Repayment schedule
  public type RepaymentSchedule = {
    loanId: LoanId;
    totalAmount: Nat;
    installments: [RepaymentInstallment];
    nextDueDate: Timestamp;
    overdueAmount: Nat;
    penaltyAmount: Nat;
  };

  // Collateral escrow
  public type CollateralEscrow = {
    loanId: LoanId;
    collateralType: Text;
    collateralAmount: Nat;
    escrowAddress: Text;
    isLocked: Bool;
    lockTimestamp: ?Timestamp;
    releaseCondition: Text;
  };

  // Smart contract action
  public type SmartContractAction = {
    loanId: LoanId;
    actionType: Text;
    executedAt: Timestamp;
    executedBy: Text;
    details: Text;
    success: Bool;
  };

  // Loan agreement
  public type LoanAgreement = {
    loanId: LoanId;
    borrower: Principal;
    lender: Principal;
    principalAmount: Nat;
    interestRate: Nat;
    duration: Nat;
    repaymentSchedule: Text;
    latePaymentPenalty: Nat;
    collateralDetails: ?Text;
    termsAndConditions: Text;
    createdAt: Timestamp;
    borrowerSigned: Bool;
    lenderSigned: Bool;
    isActive: Bool;
    autoEnforcement: Bool;
    escrowAddress: ?Text;
    liquidationThreshold: Nat;
  };

  // Loan request (main loan type)
  public type LoanRequest = {
    id: LoanId;
    borrower: Principal;
    targetLender: Principal;
    amount: Nat;
    interestRate: Nat;
    duration: Nat;
    purpose: Text;
    collateralType: Text;
    collateralAmount: Nat;
    riskLevel: Text;
    status: Text;
    createdAt: Timestamp;
    fundedAt: ?Timestamp;
    dueDate: ?Timestamp; // When loan payment is due
    lender: ?Principal;
    agreement: ?LoanAgreement;
    borrowerProfile: ?Text;
    creditCheckRequired: Bool;
    minimumLenderRating: ?Nat;
    events: [Event];
    signatures: [Signature];
    repayments: [Repayment]; // Legacy repayments
    repaymentLogs: [RepaymentLog]; // New repayment logging system
    totalRepaid: Nat; // Track total confirmed repayments
    isOverdue: Bool;
    isDefaulted: Bool;
  };

  // Alias for backward compatibility
  public type Loan = LoanRequest;

  // Admin view of a user (owner-only listing)
  public type AdminUserView = {
    id: Principal;
    name: Text;
    createdAt: Timestamp;
    identityVerified: Bool;
    creditScore: Nat;
  };

  // Loan status constants
  public let STATUS_PENDING = "PENDING";
  public let STATUS_CANCELLED = "CANCELLED"; // withdrawn by the borrower while pending
  public let STATUS_REJECTED = "REJECTED"; // declined by the target lender while pending
  public let STATUS_FUNDED = "FUNDED"; // accepted by the lender, awaiting both signatures
  public let STATUS_ACTIVE = "ACTIVE";
  public let STATUS_OVERDUE = "OVERDUE";
  public let STATUS_INCOMPLETE = "INCOMPLETE"; // Past due date but still accepting payments
  public let STATUS_COMPLETED = "COMPLETED";
  public let STATUS_DEFAULTED = "DEFAULTED";
  public let STATUS_DISPUTE = "DISPUTE";

  // Event types
  public let EVENT_CREATED = "CREATED";
  public let EVENT_SIGNED = "SIGNED";
  public let EVENT_ACTIVATED = "ACTIVATED";
  public let EVENT_FUNDED = "FUNDED";
  public let EVENT_REPAYMENT = "REPAYMENT";
  public let EVENT_REPAYMENT_CONFIRMED = "REPAYMENT_CONFIRMED";
  public let EVENT_REPAYMENT_REJECTED = "REPAYMENT_REJECTED";
  public let EVENT_REPAYMENT_DISPUTED = "REPAYMENT_DISPUTED";
  public let EVENT_DISPUTE = "DISPUTE";
  public let EVENT_NOTE = "NOTE"; // the only kind participants may add themselves
  public let EVENT_CANCELLED = "CANCELLED";
  public let EVENT_REJECTED = "REJECTED";
  public let EVENT_OVERDUE = "OVERDUE";
  public let EVENT_DEFAULTED = "DEFAULTED";
  public let EVENT_COMPLETED = "COMPLETED";

  // Risk levels
  public let RISK_LOW = "LOW";
  public let RISK_MEDIUM = "MEDIUM";
  public let RISK_HIGH = "HIGH";

  // Collateral types
  public let COLLATERAL_NONE = "NONE";
  public let COLLATERAL_CRYPTO = "CRYPTO";
  public let COLLATERAL_ASSET = "ASSET";

  // Smart contract action types
  public let ACTION_LOCK_COLLATERAL = "LOCK_COLLATERAL";
  public let ACTION_RELEASE_FUNDS = "RELEASE_FUNDS";
  public let ACTION_APPLY_PENALTY = "APPLY_PENALTY";
  public let ACTION_LIQUIDATE = "LIQUIDATE";
  public let ACTION_CREATE_SCHEDULE = "CREATE_SCHEDULE";

  // Release conditions
  public let RELEASE_LOAN_REPAID = "LOAN_REPAID";
  public let RELEASE_LOAN_DEFAULTED = "LOAN_DEFAULTED";

  // ============ NEW ENHANCED SYSTEM TYPES ============

  // Reputation Badge
  public type Badge = {
    id: Text;
    name: Text;
    description: Text;
    icon: Text;
    earnedAt: Timestamp;
  };

  // Enhanced Borrower Stats
  public type BorrowerStats = {
    totalLoansReceived: Nat;
    totalAmountBorrowed: Nat;
    activeLoans: Nat;
    completedLoans: Nat;
    defaultedLoans: Nat;
    onTimePaymentRatio: Nat; // 0-100 percentage
    latePayments: Nat;
    disputes: Nat;
    averageRepaymentTime: Nat; // in days
    lastBorrowedAt: ?Timestamp;
  };

  // Enhanced Lender Stats
  public type LenderStats = {
    totalLoansProvided: Nat;
    totalCapitalInvested: Nat;
    activeInvestments: Nat;
    completedInvestments: Nat;
    profitEarned: Nat;
    averageResponseTime: Nat; // in hours
    confirmationReliability: Nat; // 0-100 percentage
    disputesInvolved: Nat;
    lastLentAt: ?Timestamp;
  };

  // Notification Type
  public type Notification = {
    id: Text;
    userId: Principal;
    category: Text; // "borrower", "lender", "system"
    type_: Text; // "payment_due", "repayment_confirmed", "loan_funded", etc.
    title: Text;
    message: Text;
    relatedLoanId: ?LoanId;
    relatedRepaymentId: ?Text;
    isRead: Bool;
    createdAt: Timestamp;
    actionUrl: ?Text;
  };

  // Notification categories
  public let NOTIF_CATEGORY_BORROWER = "borrower";
  public let NOTIF_CATEGORY_LENDER = "lender";
  public let NOTIF_CATEGORY_SYSTEM = "system";

  // Notification types - Borrower
  public let NOTIF_PAYMENT_DUE_TODAY = "payment_due_today";
  public let NOTIF_PAYMENT_DUE_SOON = "payment_due_soon";
  public let NOTIF_REPAYMENT_CONFIRMED = "repayment_confirmed";
  public let NOTIF_REPAYMENT_REJECTED = "repayment_rejected";
  public let NOTIF_LOAN_FUNDED = "loan_funded";
  public let NOTIF_LOAN_REJECTED = "loan_rejected";

  // Notification types - Lender
  public let NOTIF_LOAN_REQUESTED = "loan_requested";
  public let NOTIF_REPAYMENT_SUBMITTED = "repayment_submitted";
  public let NOTIF_EVIDENCE_AVAILABLE = "evidence_available";
  public let NOTIF_BORROWER_DEFAULTING = "borrower_defaulting";

  // Notification types - System
  public let NOTIF_PROFILE_VERIFIED = "profile_verified";
  public let NOTIF_SCORE_UPDATED = "score_updated";
  public let NOTIF_DISPUTE_RESOLVED = "dispute_resolved";
  public let NOTIF_BADGE_EARNED = "badge_earned";

  // Repayment log status
  public let REPAYMENT_STATUS_PENDING = "pending";
  public let REPAYMENT_STATUS_CONFIRMED = "confirmed";
  public let REPAYMENT_STATUS_REJECTED = "rejected";
  public let REPAYMENT_STATUS_DISPUTED = "disputed";

  // ============ SECURITY / 2FA TYPES ============

  // Per-user TOTP state stored separately from UserAccount to keep upgrades simple
  public type TotpState = {
    userId: Principal;
    enabled: Bool;
    secret: ?Text; // base32-encoded secret (encrypted or plain depending on policy)
    backupCodesHashed: [Text]; // e.g., SHA-256 hex of backup codes
    lastUsedStep: ?Nat; // last accepted timestep to prevent replay
    skew: Nat; // allowed +/- window in steps (e.g., 1)
  };
}
