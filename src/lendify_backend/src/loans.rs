//! The loan lifecycle as pure functions on a `Loan`. No storage, no notifications:
//! `lib.rs` loads the loan, calls one of these, saves it and tells the people involved.
//!
//!   Pending --accept--> Funded --both sign--> Active --fully repaid--> Completed
//!   Pending --cancel--> Cancelled     Pending/Funded --decline--> Rejected
//!   Funded --cancel--> Cancelled      Pending --30 days--> Expired
//!   Active --past due--> Incomplete   Active/Incomplete --default/claim--> Defaulted

use candid::Principal;
use sha2::{Digest, Sha256};

use crate::finance::{self, CLAIM_GRACE_NANOS, DUE_SOON_NANOS, NANOS_PER_DAY, PENDING_EXPIRY_NANOS};
use crate::types::*;
use crate::validation::{MAX_EVENTS_PER_LOAN, MAX_REPAYMENTS_PER_LOAN, MAX_UNSETTLED_PER_LOAN};

fn conflict(msg: &str) -> Error {
    Error::Conflict(msg.into())
}

fn forbidden(msg: &str) -> Error {
    Error::Forbidden(msg.into())
}

fn push_event(loan: &mut Loan, by: Principal, kind: EventKind, now: Timestamp) {
    loan.timeline.push(Event { at: now, by, kind });
}

pub fn new_loan(id: LoanId, borrower: Principal, input: LoanRequestInput, now: Timestamp) -> Loan {
    let mut loan = Loan {
        id,
        borrower,
        lender: input.lender,
        amount: input.amount,
        rate_bp: input.rate_bp,
        duration_days: input.duration_days,
        purpose: input.purpose.trim().to_string(),
        collateral: input.collateral.map(|c| Collateral {
            kind: c.kind,
            description: c.description.trim().to_string(),
            value: c.value,
            state: CollateralState::Pledged,
        }),
        status: LoanStatus::Pending,
        created_at: now,
        accepted_at: None,
        due_date: None,
        terms_hash: None,
        borrower_signed_at: None,
        lender_signed_at: None,
        repayments: vec![],
        timeline: vec![],
    };
    push_event(&mut loan, borrower, EventKind::Requested, now);
    loan
}

/// Who the caller is on this loan, if they may see it at all
pub fn viewer(loan: &Loan, caller: Principal, is_owner: bool) -> Option<Viewer> {
    if caller == loan.borrower {
        Some(Viewer::Borrower)
    } else if caller == loan.lender {
        Some(Viewer::Lender)
    } else if is_owner {
        Some(Viewer::Owner)
    } else {
        None
    }
}

fn require_borrower(loan: &Loan, caller: Principal) -> Result<()> {
    if caller == loan.borrower { Ok(()) } else { Err(forbidden("Only the borrower can do this")) }
}

fn require_lender(loan: &Loan, caller: Principal) -> Result<()> {
    if caller == loan.lender { Ok(()) } else { Err(forbidden("Only the lender can do this")) }
}

pub fn is_expired(loan: &Loan, now: Timestamp) -> bool {
    loan.status == LoanStatus::Pending && now.saturating_sub(loan.created_at) > PENDING_EXPIRY_NANOS
}

/// The exact terms both parties sign. Any change to them changes the hash.
pub fn terms_hash(loan: &Loan) -> String {
    let collateral = match &loan.collateral {
        Some(c) => format!("{:?}|{}|{}", c.kind, c.description, c.value),
        None => "none".into(),
    };
    let canonical = format!(
        "lendify-terms-v1|loan={}|borrower={}|lender={}|amount={}|rate_bp={}|days={}|due={}|total={}|collateral={}|purpose={}",
        loan.id,
        loan.borrower,
        loan.lender,
        loan.amount,
        loan.rate_bp,
        loan.duration_days,
        loan.due_date.unwrap_or(0),
        finance::term_total(loan),
        collateral,
        loan.purpose,
    );
    hex::encode(Sha256::digest(canonical.as_bytes()))
}

/// The lender accepts. The term starts now; the loan is active once both have signed.
pub fn accept(loan: &mut Loan, caller: Principal, now: Timestamp) -> Result<()> {
    require_lender(loan, caller)?;
    if loan.status != LoanStatus::Pending {
        return Err(conflict("This request is no longer open"));
    }
    if is_expired(loan, now) {
        return Err(conflict("This request has expired"));
    }
    loan.status = LoanStatus::Funded;
    loan.accepted_at = Some(now);
    loan.due_date = Some(now + loan.duration_days as u64 * NANOS_PER_DAY);
    if let Some(c) = loan.collateral.as_mut() {
        c.state = CollateralState::Locked;
    }
    loan.terms_hash = Some(terms_hash(loan));
    push_event(loan, caller, EventKind::Accepted, now);
    Ok(())
}

fn release_collateral(loan: &mut Loan, by: Principal, now: Timestamp) {
    if let Some(c) = loan.collateral.as_mut() {
        if c.state == CollateralState::Locked {
            c.state = CollateralState::Released;
            push_event(loan, by, EventKind::CollateralReleased, now);
        }
    }
}

/// Lender declines a request, or backs out of an accepted one before it is signed
pub fn decline(loan: &mut Loan, caller: Principal, reason: String, now: Timestamp) -> Result<()> {
    require_lender(loan, caller)?;
    if !matches!(loan.status, LoanStatus::Pending | LoanStatus::Funded) {
        return Err(conflict("Only requests that are not yet active can be declined"));
    }
    loan.status = LoanStatus::Rejected;
    push_event(loan, caller, EventKind::Declined { reason }, now);
    release_collateral(loan, caller, now);
    Ok(())
}

/// Borrower withdraws before the loan is active
pub fn cancel(loan: &mut Loan, caller: Principal, now: Timestamp) -> Result<()> {
    require_borrower(loan, caller)?;
    if !matches!(loan.status, LoanStatus::Pending | LoanStatus::Funded) {
        return Err(conflict("Only requests that are not yet active can be cancelled"));
    }
    loan.status = LoanStatus::Cancelled;
    push_event(loan, caller, EventKind::Cancelled, now);
    release_collateral(loan, caller, now);
    Ok(())
}

/// Returns true when this signature activated the loan
pub fn sign(loan: &mut Loan, caller: Principal, hash: &str, now: Timestamp) -> Result<bool> {
    let party = match viewer(loan, caller, false) {
        Some(Viewer::Borrower) => Party::Borrower,
        Some(Viewer::Lender) => Party::Lender,
        _ => return Err(forbidden("Only the borrower or lender can sign")),
    };
    if loan.status != LoanStatus::Funded {
        return Err(conflict("This loan is not waiting for signatures"));
    }
    if loan.terms_hash.as_deref() != Some(hash) {
        return Err(conflict("The terms changed since you loaded them. Reload and review them again."));
    }
    let slot = match party {
        Party::Borrower => &mut loan.borrower_signed_at,
        Party::Lender => &mut loan.lender_signed_at,
    };
    if slot.is_some() {
        return Err(conflict("You have already signed"));
    }
    *slot = Some(now);
    push_event(loan, caller, EventKind::Signed { party }, now);

    let activated = loan.borrower_signed_at.is_some() && loan.lender_signed_at.is_some();
    if activated {
        loan.status = LoanStatus::Active;
        push_event(loan, caller, EventKind::Activated, now);
    }
    Ok(activated)
}

pub fn add_note(loan: &mut Loan, caller: Principal, text: String, now: Timestamp) -> Result<()> {
    if viewer(loan, caller, false).is_none() {
        return Err(forbidden("Only the borrower or lender can add notes"));
    }
    if text.trim().is_empty() {
        return Err(Error::Invalid("Note cannot be empty".into()));
    }
    if loan.timeline.len() >= MAX_EVENTS_PER_LOAN {
        return Err(conflict("This loan's history is full"));
    }
    push_event(loan, caller, EventKind::Note { text: text.trim().to_string() }, now);
    Ok(())
}

/// Borrower logs a payment made outside the app; returns its index
pub fn log_repayment(loan: &mut Loan, caller: Principal, input: RepaymentInput, now: Timestamp) -> Result<u32> {
    require_borrower(loan, caller)?;
    if !loan.status.accepts_repayments() {
        return Err(conflict("This loan is not open for repayments"));
    }
    if loan.repayments.len() >= MAX_REPAYMENTS_PER_LOAN {
        return Err(conflict("This loan has reached its repayment limit"));
    }
    if loan.repayments.iter().filter(|r| r.status.is_unsettled()).count() >= MAX_UNSETTLED_PER_LOAN {
        return Err(conflict("Too many payments are waiting for the lender. Wait for a response."));
    }
    // Confirmed and still-unsettled payments both count against what is owed
    let owed = finance::owed_at(loan, now);
    let committed = finance::paid_total(loan, RepaymentStatus::Confirmed) + finance::unsettled_total(loan);
    if committed + input.amount > owed {
        let remaining = owed.saturating_sub(committed);
        return Err(Error::Invalid(format!("That is more than is still owed. Remaining: ₱{remaining}")));
    }

    let index = loan.repayments.len() as u32;
    loan.repayments.push(Repayment {
        index,
        amount: input.amount,
        method: input.method.trim().to_string(),
        evidence_url: input.evidence_url.filter(|u| !u.is_empty()),
        evidence_fingerprint: input.evidence_fingerprint.map(|f| f.to_lowercase()),
        note: input.note.trim().to_string(),
        submitted_at: now,
        status: RepaymentStatus::Pending,
        response_note: None,
        responded_at: None,
    });
    push_event(loan, caller, EventKind::RepaymentLogged { index, amount: input.amount }, now);
    Ok(index)
}

fn lender_repayment(loan: &mut Loan, caller: Principal, index: u32) -> Result<&mut Repayment> {
    require_lender(loan, caller)?;
    loan.repayments.get_mut(index as usize).ok_or(Error::NotFound)
}

pub struct Confirmed {
    pub amount: Amount,
    /// Submitted on or before the due date
    pub on_time: bool,
    /// This payment settled the loan
    pub completed: bool,
}

pub fn confirm_repayment(loan: &mut Loan, caller: Principal, index: u32, note: String, now: Timestamp) -> Result<Confirmed> {
    if !loan.status.accepts_repayments() {
        return Err(conflict("This loan is not open for repayments"));
    }
    let due = loan.due_date;
    let r = lender_repayment(loan, caller, index)?;
    if !r.status.is_unsettled() {
        return Err(conflict("This payment was already settled"));
    }
    r.status = RepaymentStatus::Confirmed;
    r.response_note = Some(note).filter(|n| !n.is_empty());
    r.responded_at = Some(now);
    let (amount, submitted_at) = (r.amount, r.submitted_at);
    push_event(loan, caller, EventKind::RepaymentConfirmed { index, amount }, now);

    // Settled once confirmed payments cover what was owed when the borrower paid
    let completed = finance::paid_total(loan, RepaymentStatus::Confirmed) >= finance::owed_at(loan, submitted_at);
    if completed {
        loan.status = LoanStatus::Completed;
        release_collateral(loan, caller, now);
        push_event(loan, caller, EventKind::Completed, now);
    }
    Ok(Confirmed { amount, on_time: due.is_some_and(|d| submitted_at <= d), completed })
}

pub fn reject_repayment(loan: &mut Loan, caller: Principal, index: u32, reason: String, now: Timestamp) -> Result<()> {
    let r = lender_repayment(loan, caller, index)?;
    if !r.status.is_unsettled() {
        return Err(conflict("This payment was already settled"));
    }
    r.status = RepaymentStatus::Rejected;
    r.response_note = Some(reason.clone()).filter(|n| !n.is_empty());
    r.responded_at = Some(now);
    push_event(loan, caller, EventKind::RepaymentRejected { index, reason }, now);
    Ok(())
}

pub fn dispute_repayment(loan: &mut Loan, caller: Principal, index: u32, reason: String, now: Timestamp) -> Result<()> {
    let r = lender_repayment(loan, caller, index)?;
    if r.status != RepaymentStatus::Pending {
        return Err(conflict("Only pending payments can be disputed"));
    }
    r.status = RepaymentStatus::Disputed;
    r.response_note = Some(reason.clone()).filter(|n| !n.is_empty());
    r.responded_at = Some(now);
    push_event(loan, caller, EventKind::RepaymentDisputed { index, reason }, now);
    Ok(())
}

/// Active and past due -> Incomplete. True if it moved.
pub fn mark_overdue(loan: &mut Loan, now: Timestamp) -> bool {
    if loan.status != LoanStatus::Active || !finance::is_past_due(loan, now) {
        return false;
    }
    loan.status = LoanStatus::Incomplete;
    let borrower = loan.borrower;
    push_event(loan, borrower, EventKind::Overdue, now);
    true
}

/// Pending for too long -> Expired. True if it moved.
pub fn expire(loan: &mut Loan, now: Timestamp) -> bool {
    if !is_expired(loan, now) {
        return false;
    }
    loan.status = LoanStatus::Expired;
    let borrower = loan.borrower;
    push_event(loan, borrower, EventKind::Expired, now);
    true
}

pub fn can_mark_defaulted(loan: &Loan, caller: Principal, now: Timestamp) -> bool {
    caller == loan.lender && loan.status.accepts_repayments() && finance::is_past_due(loan, now)
}

pub fn can_claim_collateral(loan: &Loan, caller: Principal, is_owner: bool, now: Timestamp) -> bool {
    (caller == loan.lender || is_owner)
        && loan.status.accepts_repayments()
        && loan.collateral.as_ref().is_some_and(|c| c.state == CollateralState::Locked)
        && loan.due_date.is_some_and(|due| now >= due.saturating_add(CLAIM_GRACE_NANOS))
}

/// Lender declares a past-due loan defaulted. Collateral stays locked until claimed.
pub fn mark_defaulted(loan: &mut Loan, caller: Principal, now: Timestamp) -> Result<()> {
    if !can_mark_defaulted(loan, caller, now) {
        require_lender(loan, caller)?;
        return Err(conflict("Only an unpaid loan past its due date can be marked as defaulted"));
    }
    loan.status = LoanStatus::Defaulted;
    push_event(loan, caller, EventKind::Defaulted, now);
    Ok(())
}

/// Lender (or owner) takes the collateral 7+ days past due, which also defaults the loan
pub fn claim_collateral(loan: &mut Loan, caller: Principal, is_owner: bool, now: Timestamp) -> Result<()> {
    if !can_claim_collateral(loan, caller, is_owner, now) {
        if caller != loan.lender && !is_owner {
            return Err(forbidden("Only the lender can claim collateral"));
        }
        return Err(conflict("Collateral can be claimed only on an unpaid, secured loan 7 days past its due date"));
    }
    if let Some(c) = loan.collateral.as_mut() {
        c.state = CollateralState::Claimed;
    }
    loan.status = LoanStatus::Defaulted;
    push_event(loan, caller, EventKind::CollateralClaimed, now);
    push_event(loan, caller, EventKind::Defaulted, now);
    Ok(())
}

pub fn next_action(loan: &Loan, viewer: Viewer, now: Timestamp) -> Option<NextAction> {
    match (viewer, loan.status) {
        (Viewer::Lender, LoanStatus::Pending) if !is_expired(loan, now) => Some(NextAction::Respond),
        (Viewer::Borrower, LoanStatus::Funded) if loan.borrower_signed_at.is_none() => Some(NextAction::Sign),
        (Viewer::Lender, LoanStatus::Funded) if loan.lender_signed_at.is_none() => Some(NextAction::Sign),
        (Viewer::Lender, s) if s.accepts_repayments() && loan.repayments.iter().any(|r| r.status.is_unsettled()) => {
            Some(NextAction::ReviewRepayments)
        }
        (Viewer::Borrower, s) if s.accepts_repayments() => {
            let a = finance::amounts(loan, now);
            let unpaid = a.remaining > a.awaiting_confirmation;
            let due_soon = loan.due_date.is_some_and(|d| now + DUE_SOON_NANOS >= d);
            (unpaid && due_soon).then_some(NextAction::Pay)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: u64 = NANOS_PER_DAY;

    fn p(n: u8) -> Principal {
        Principal::from_slice(&[n; 29])
    }

    fn borrower() -> Principal { p(1) }
    fn lender() -> Principal { p(2) }
    fn stranger() -> Principal { p(3) }

    fn pending(collateral: bool) -> Loan {
        new_loan(
            7,
            borrower(),
            LoanRequestInput {
                lender: lender(),
                amount: 10_000,
                rate_bp: 1_000,
                duration_days: 30,
                purpose: "Stock".into(),
                collateral: collateral.then(|| CollateralInput {
                    kind: CollateralKind::Vehicle,
                    description: "Motorbike".into(),
                    value: 20_000,
                }),
            },
            0,
        )
    }

    fn active(collateral: bool) -> Loan {
        let mut l = pending(collateral);
        accept(&mut l, lender(), DAY).unwrap();
        let h = l.terms_hash.clone().unwrap();
        sign(&mut l, borrower(), &h, DAY).unwrap();
        assert!(sign(&mut l, lender(), &h, DAY).unwrap());
        l
    }

    fn pay(amount: Amount) -> RepaymentInput {
        RepaymentInput { amount, method: "GCash".into(), ..Default::default() }
    }

    #[test]
    fn only_the_addressed_lender_can_accept() {
        let mut l = pending(false);
        assert!(matches!(accept(&mut l, stranger(), 0), Err(Error::Forbidden(_))));
        assert!(matches!(accept(&mut l, borrower(), 0), Err(Error::Forbidden(_))));
        accept(&mut l, lender(), DAY).unwrap();
        assert_eq!(l.status, LoanStatus::Funded);
        assert_eq!(l.due_date, Some(31 * DAY));
        assert!(matches!(accept(&mut l, lender(), DAY), Err(Error::Conflict(_))));
    }

    #[test]
    fn expired_requests_cannot_be_accepted() {
        let mut l = pending(false);
        assert!(accept(&mut l.clone(), lender(), PENDING_EXPIRY_NANOS).is_ok());
        assert!(matches!(accept(&mut l, lender(), PENDING_EXPIRY_NANOS + 1), Err(Error::Conflict(_))));
        assert!(expire(&mut l, PENDING_EXPIRY_NANOS + 1));
        assert_eq!(l.status, LoanStatus::Expired);
    }

    #[test]
    fn accepting_locks_collateral_and_fixes_terms() {
        let mut l = pending(true);
        accept(&mut l, lender(), DAY).unwrap();
        assert_eq!(l.collateral.as_ref().unwrap().state, CollateralState::Locked);
        assert_eq!(l.terms_hash.as_deref().map(str::len), Some(64));
        assert_eq!(l.terms_hash, Some(terms_hash(&l)));
    }

    #[test]
    fn signing_needs_the_current_terms_and_both_parties() {
        let mut l = pending(false);
        accept(&mut l, lender(), DAY).unwrap();
        let h = l.terms_hash.clone().unwrap();
        assert!(matches!(sign(&mut l, borrower(), "stale", DAY), Err(Error::Conflict(_))));
        assert!(matches!(sign(&mut l, stranger(), &h, DAY), Err(Error::Forbidden(_))));
        assert!(!sign(&mut l, borrower(), &h, DAY).unwrap());
        assert!(matches!(sign(&mut l, borrower(), &h, DAY), Err(Error::Conflict(_))));
        assert_eq!(next_action(&l, Viewer::Lender, DAY), Some(NextAction::Sign));
        assert_eq!(next_action(&l, Viewer::Borrower, DAY), None);
        assert!(sign(&mut l, lender(), &h, DAY).unwrap());
        assert_eq!(l.status, LoanStatus::Active);
    }

    #[test]
    fn decline_and_cancel_release_collateral() {
        let mut l = pending(true);
        accept(&mut l, lender(), DAY).unwrap();
        let mut c = l.clone();
        decline(&mut l, lender(), "No".into(), DAY).unwrap();
        assert_eq!(l.status, LoanStatus::Rejected);
        assert_eq!(l.collateral.unwrap().state, CollateralState::Released);
        assert!(matches!(cancel(&mut c, lender(), DAY), Err(Error::Forbidden(_))));
        cancel(&mut c, borrower(), DAY).unwrap();
        assert_eq!(c.collateral.unwrap().state, CollateralState::Released);

        let mut a = active(false);
        assert!(matches!(cancel(&mut a, borrower(), DAY), Err(Error::Conflict(_))));
    }

    #[test]
    fn repayments_cannot_exceed_what_is_owed() {
        let mut l = active(false);
        // 10,000 + 82 interest
        assert!(matches!(log_repayment(&mut l, borrower(), pay(10_083), DAY), Err(Error::Invalid(_))));
        assert!(matches!(log_repayment(&mut l, lender(), pay(1), DAY), Err(Error::Forbidden(_))));
        assert_eq!(log_repayment(&mut l, borrower(), pay(6_000), DAY).unwrap(), 0);
        // the unconfirmed 6,000 still counts
        assert!(log_repayment(&mut l, borrower(), pay(4_083), DAY).is_err());
        assert_eq!(log_repayment(&mut l, borrower(), pay(4_082), DAY).unwrap(), 1);
    }

    #[test]
    fn confirming_the_last_payment_completes_the_loan() {
        let mut l = active(true);
        log_repayment(&mut l, borrower(), pay(5_000), 2 * DAY).unwrap();
        log_repayment(&mut l, borrower(), pay(5_082), 2 * DAY).unwrap();
        assert_eq!(next_action(&l, Viewer::Lender, 2 * DAY), Some(NextAction::ReviewRepayments));
        assert!(matches!(confirm_repayment(&mut l, borrower(), 0, String::new(), 3 * DAY), Err(Error::Forbidden(_))));
        let first = confirm_repayment(&mut l, lender(), 0, String::new(), 3 * DAY).unwrap();
        assert!(first.on_time && !first.completed);
        assert!(matches!(confirm_repayment(&mut l, lender(), 0, String::new(), 3 * DAY), Err(Error::Conflict(_))));
        let last = confirm_repayment(&mut l, lender(), 1, String::new(), 3 * DAY).unwrap();
        assert!(last.completed);
        assert_eq!(l.status, LoanStatus::Completed);
        assert_eq!(l.collateral.unwrap().state, CollateralState::Released);
    }

    #[test]
    fn disputed_payments_can_still_be_settled() {
        let mut l = active(false);
        log_repayment(&mut l, borrower(), pay(100), 2 * DAY).unwrap();
        dispute_repayment(&mut l, lender(), 0, "Not received".into(), 2 * DAY).unwrap();
        assert!(dispute_repayment(&mut l, lender(), 0, String::new(), 2 * DAY).is_err());
        reject_repayment(&mut l, lender(), 0, "Never arrived".into(), 2 * DAY).unwrap();
        assert_eq!(l.repayments[0].status, RepaymentStatus::Rejected);
        assert!(reject_repayment(&mut l, lender(), 9, String::new(), 2 * DAY) == Err(Error::NotFound));
    }

    #[test]
    fn overdue_default_and_claim() {
        let mut l = active(true);
        let due = l.due_date.unwrap();
        assert!(!mark_overdue(&mut l, due));
        assert!(!can_mark_defaulted(&l, lender(), due));
        assert!(mark_overdue(&mut l, due + 1));
        assert_eq!(l.status, LoanStatus::Incomplete);
        assert!(!mark_overdue(&mut l, due + 2));
        assert_eq!(next_action(&l, Viewer::Borrower, due + 1), Some(NextAction::Pay));

        // payments are still accepted while Incomplete
        log_repayment(&mut l, borrower(), pay(100), due + 1).unwrap();

        assert!(!can_claim_collateral(&l, lender(), false, due + CLAIM_GRACE_NANOS - 1));
        assert!(matches!(claim_collateral(&mut l, stranger(), false, due + CLAIM_GRACE_NANOS), Err(Error::Forbidden(_))));
        claim_collateral(&mut l, lender(), false, due + CLAIM_GRACE_NANOS).unwrap();
        assert_eq!(l.status, LoanStatus::Defaulted);
        assert_eq!(l.collateral.as_ref().unwrap().state, CollateralState::Claimed);
        assert!(log_repayment(&mut l, borrower(), pay(1), due + CLAIM_GRACE_NANOS).is_err());
    }

    #[test]
    fn unsecured_loans_have_nothing_to_claim() {
        let mut l = active(false);
        let late = l.due_date.unwrap() + CLAIM_GRACE_NANOS;
        assert!(matches!(claim_collateral(&mut l, lender(), false, late), Err(Error::Conflict(_))));
        mark_defaulted(&mut l, lender(), late).unwrap();
        assert_eq!(l.status, LoanStatus::Defaulted);
    }
}
