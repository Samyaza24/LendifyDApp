//! Candid types: what the canister stores and what its API returns.

use candid::{CandidType, Principal};
use serde::{Deserialize, Serialize};

pub type LoanId = u64;
/// Nanoseconds since the Unix epoch (`ic_cdk::api::time`)
pub type Timestamp = u64;
/// Whole pesos
pub type Amount = u64;

// ============ Users ============

#[derive(CandidType, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct User {
    pub id: Principal,
    pub created_at: Timestamp,
    pub display_name: String,
    pub full_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub employment: Option<String>,
    pub monthly_income: Option<Amount>,
    pub bank_account: Option<String>,
    /// Set by the owner after checking the person's identity outside the app
    pub verified: bool,
    /// 0..=1000, starts at 500
    pub credit_score: u16,
    /// Set for good once a loan defaults; blocks new borrowing
    pub defaulted: bool,
}

#[derive(CandidType, Deserialize, Clone, Debug, Default)]
pub struct ProfileInput {
    pub display_name: String,
    pub full_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub employment: Option<String>,
    pub monthly_income: Option<Amount>,
    pub bank_account: Option<String>,
}

/// Counts derived from the loan book, never stored
#[derive(CandidType, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct UserStats {
    pub completed_as_borrower: u32,
    pub defaulted_as_borrower: u32,
    pub active_as_borrower: u32,
    pub active_as_lender: u32,
    pub total_borrowed: Amount,
    pub total_lent: Amount,
}

#[derive(CandidType, Deserialize, Clone, Debug, PartialEq)]
pub struct BorrowLimit {
    pub max: Amount,
    /// Principal of pending requests and unsettled loans
    pub committed: Amount,
    pub available: Amount,
    pub requires_collateral: bool,
    /// True after a default: no new requests
    pub blocked: bool,
}

/// What the counterparty sees: trust signals, no contact or financial details
#[derive(CandidType, Deserialize, Clone, Debug)]
pub struct PublicProfile {
    pub id: Principal,
    pub display_name: String,
    pub full_name: Option<String>,
    pub verified: bool,
    pub credit_score: u16,
    pub defaulted: bool,
    pub member_since: Option<Timestamp>,
    pub stats: UserStats,
}

#[derive(CandidType, Deserialize, Clone, Debug)]
pub struct Me {
    pub id: Principal,
    /// None until the first profile save or loan action
    pub user: Option<User>,
    pub is_owner: bool,
    pub limit: BorrowLimit,
    pub stats: UserStats,
    pub unread_notifications: u32,
    /// Loans waiting on something from the caller
    pub action_count: u32,
}

#[derive(CandidType, Deserialize, Clone, Debug)]
pub struct AdminUser {
    pub id: Principal,
    pub display_name: String,
    pub full_name: Option<String>,
    pub created_at: Timestamp,
    pub verified: bool,
    pub credit_score: u16,
    pub defaulted: bool,
}

// ============ Loans ============

#[derive(CandidType, Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum LoanStatus {
    /// Sent to the lender, waiting for an answer
    Pending,
    /// Accepted by the lender; waiting for both signatures
    Funded,
    Active,
    /// Past the due date, still accepting payments
    Incomplete,
    Completed,
    Defaulted,
    /// Withdrawn by the borrower before it became active
    Cancelled,
    /// Declined by the lender before it became active
    Rejected,
    /// Pending for too long without an answer
    Expired,
}

impl LoanStatus {
    pub fn accepts_repayments(self) -> bool {
        matches!(self, LoanStatus::Active | LoanStatus::Incomplete)
    }

    /// Funded and not yet settled
    pub fn is_live(self) -> bool {
        self == LoanStatus::Funded || self.accepts_repayments()
    }

    /// Counts against the borrower's limit
    pub fn is_open(self) -> bool {
        self == LoanStatus::Pending || self.is_live()
    }
}

#[derive(CandidType, Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum CollateralKind {
    Property,
    Vehicle,
    Jewelry,
    Electronics,
    BusinessAsset,
    Crypto,
    Other,
}

#[derive(CandidType, Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum CollateralState {
    /// Declared in the request
    Pledged,
    /// Held while the loan is live
    Locked,
    /// Returned to the borrower
    Released,
    /// Taken by the lender after a default
    Claimed,
}

/// Collateral is a record kept by both parties, not an asset the canister holds
#[derive(CandidType, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Collateral {
    pub kind: CollateralKind,
    pub description: String,
    pub value: Amount,
    pub state: CollateralState,
}

#[derive(CandidType, Deserialize, Clone, Debug)]
pub struct CollateralInput {
    pub kind: CollateralKind,
    pub description: String,
    pub value: Amount,
}

#[derive(CandidType, Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum RepaymentStatus {
    Pending,
    Confirmed,
    Rejected,
    /// Questioned by the lender; can still be confirmed or rejected
    Disputed,
}

impl RepaymentStatus {
    pub fn is_unsettled(self) -> bool {
        matches!(self, RepaymentStatus::Pending | RepaymentStatus::Disputed)
    }
}

/// A payment the borrower made outside the app and logged here
#[derive(CandidType, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Repayment {
    pub index: u32,
    pub amount: Amount,
    pub method: String,
    pub evidence_url: Option<String>,
    /// SHA-256 of a receipt file the borrower kept, as hex. A fingerprint to compare, not a proof.
    pub evidence_fingerprint: Option<String>,
    pub note: String,
    pub submitted_at: Timestamp,
    pub status: RepaymentStatus,
    pub response_note: Option<String>,
    pub responded_at: Option<Timestamp>,
}

#[derive(CandidType, Deserialize, Clone, Debug, Default)]
pub struct RepaymentInput {
    pub amount: Amount,
    pub method: String,
    pub evidence_url: Option<String>,
    pub evidence_fingerprint: Option<String>,
    pub note: String,
}

#[derive(CandidType, Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Party {
    Borrower,
    Lender,
}

/// Written by the canister only, so the history cannot be forged
#[derive(CandidType, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub enum EventKind {
    Requested,
    Accepted,
    Declined { reason: String },
    Cancelled,
    Expired,
    Signed { party: Party },
    Activated,
    RepaymentLogged { index: u32, amount: Amount },
    RepaymentConfirmed { index: u32, amount: Amount },
    RepaymentRejected { index: u32, reason: String },
    RepaymentDisputed { index: u32, reason: String },
    Note { text: String },
    Overdue,
    Defaulted,
    CollateralReleased,
    CollateralClaimed,
    Completed,
}

#[derive(CandidType, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Event {
    pub at: Timestamp,
    pub by: Principal,
    pub kind: EventKind,
}

#[derive(CandidType, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Loan {
    pub id: LoanId,
    pub borrower: Principal,
    /// The lender the request was addressed to
    pub lender: Principal,
    pub amount: Amount,
    /// Annual simple interest in basis points (1200 = 12%)
    pub rate_bp: u32,
    pub duration_days: u32,
    pub purpose: String,
    pub collateral: Option<Collateral>,
    pub status: LoanStatus,
    pub created_at: Timestamp,
    pub accepted_at: Option<Timestamp>,
    pub due_date: Option<Timestamp>,
    /// SHA-256 (hex) of the terms both parties sign, fixed when the lender accepts
    pub terms_hash: Option<String>,
    pub borrower_signed_at: Option<Timestamp>,
    pub lender_signed_at: Option<Timestamp>,
    pub repayments: Vec<Repayment>,
    pub timeline: Vec<Event>,
}

#[derive(CandidType, Deserialize, Clone, Debug)]
pub struct LoanRequestInput {
    pub lender: Principal,
    pub amount: Amount,
    pub rate_bp: u32,
    pub duration_days: u32,
    pub purpose: String,
    pub collateral: Option<CollateralInput>,
}

/// What a loan costs, computed at the time of the call
#[derive(CandidType, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Amounts {
    pub principal: Amount,
    pub interest: Amount,
    pub late_charge: Amount,
    /// principal + interest + late_charge
    pub total_due: Amount,
    pub confirmed: Amount,
    /// Logged but not yet confirmed
    pub awaiting_confirmation: Amount,
    /// total_due - confirmed, floored at 0
    pub remaining: Amount,
}

#[derive(CandidType, Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Viewer {
    Borrower,
    Lender,
    /// The canister owner looking at someone else's loan
    Owner,
}

/// The one thing the caller should do next on a loan, if anything
#[derive(CandidType, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum NextAction {
    /// Lender: accept or decline the request
    Respond,
    Sign,
    /// Lender: confirm or reject logged payments
    ReviewRepayments,
    /// Borrower: due within 7 days or already overdue
    Pay,
}

#[derive(CandidType, Deserialize, Clone, Debug)]
pub struct LoanSummary {
    pub id: LoanId,
    pub viewer: Viewer,
    pub counterparty: Principal,
    pub counterparty_name: String,
    pub amount: Amount,
    pub rate_bp: u32,
    pub duration_days: u32,
    pub purpose: String,
    pub status: LoanStatus,
    pub created_at: Timestamp,
    pub due_date: Option<Timestamp>,
    pub amounts: Amounts,
    pub next_action: Option<NextAction>,
}

#[derive(CandidType, Deserialize, Clone, Debug)]
pub struct LoanDetail {
    pub loan: Loan,
    pub viewer: Viewer,
    pub amounts: Amounts,
    pub borrower: PublicProfile,
    pub lender: PublicProfile,
    pub next_action: Option<NextAction>,
    pub can_mark_defaulted: bool,
    pub can_claim_collateral: bool,
}

// ============ Notifications ============

#[derive(CandidType, Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotificationKind {
    LoanRequested,
    LoanAccepted,
    LoanDeclined,
    LoanCancelled,
    LoanExpired,
    LoanActivated,
    RepaymentLogged,
    RepaymentConfirmed,
    RepaymentRejected,
    RepaymentDisputed,
    LoanCompleted,
    LoanOverdue,
    LoanDefaulted,
    CollateralClaimed,
    VerificationChanged,
}

#[derive(CandidType, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Notification {
    pub id: u64,
    pub at: Timestamp,
    pub kind: NotificationKind,
    pub loan_id: Option<LoanId>,
    pub title: String,
    pub message: String,
    pub read: bool,
}

// ============ Errors ============

#[derive(CandidType, Deserialize, Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// The anonymous principal cannot do this
    Unauthenticated,
    NotFound,
    /// The caller is not allowed to do this (message says why)
    Forbidden(String),
    /// Bad input (message says which field and why)
    Invalid(String),
    /// Not possible in the loan's current state
    Conflict(String),
    LimitExceeded { max: Amount, available: Amount },
    RateLimited,
}

pub type Result<T> = std::result::Result<T, Error>;
