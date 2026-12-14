//! What a loan costs. The frontend mirrors this in `lib/finance.ts`.
//!
//! Interest is simple interest on the principal, rounded to the nearest peso:
//!   interest = amount * rate_bp * days / (365 * 10_000)
//! Once the due date has passed, a late charge accrues per full day overdue at
//! (rate_bp + LATE_PENALTY_BP) on the principal.

use crate::types::{Amount, Amounts, Loan, RepaymentStatus, Timestamp};

pub const NANOS_PER_DAY: u64 = 86_400_000_000_000;
/// +5.00% a year while overdue
pub const LATE_PENALTY_BP: u32 = 500;
/// The lender may claim collateral this long after the due date
pub const CLAIM_GRACE_NANOS: u64 = 7 * NANOS_PER_DAY;
/// Unanswered requests expire after this long
pub const PENDING_EXPIRY_NANOS: u64 = 30 * NANOS_PER_DAY;
/// "Pay" shows up as the next action this close to the due date
pub const DUE_SOON_NANOS: u64 = 7 * NANOS_PER_DAY;

const DENOMINATOR: u128 = 365 * 10_000;

pub fn interest(amount: Amount, rate_bp: u32, days: u64) -> Amount {
    let n = amount as u128 * rate_bp as u128 * days as u128;
    ((n + DENOMINATOR / 2) / DENOMINATOR) as Amount
}

/// Principal + interest for the whole term
pub fn term_total(loan: &Loan) -> Amount {
    loan.amount + interest(loan.amount, loan.rate_bp, loan.duration_days as u64)
}

/// Late charge accrued at `now` (0 until a full day past due)
pub fn late_charge(loan: &Loan, now: Timestamp) -> Amount {
    match loan.due_date {
        Some(due) if now > due => {
            let days_late = (now - due) / NANOS_PER_DAY;
            interest(loan.amount, loan.rate_bp + LATE_PENALTY_BP, days_late)
        }
        _ => 0,
    }
}

/// Everything owed if settled at `now`
pub fn owed_at(loan: &Loan, now: Timestamp) -> Amount {
    term_total(loan) + late_charge(loan, now)
}

pub fn is_past_due(loan: &Loan, now: Timestamp) -> bool {
    loan.due_date.is_some_and(|due| now > due)
}

pub fn paid_total(loan: &Loan, status: RepaymentStatus) -> Amount {
    loan.repayments.iter().filter(|r| r.status == status).map(|r| r.amount).sum()
}

pub fn unsettled_total(loan: &Loan) -> Amount {
    loan.repayments.iter().filter(|r| r.status.is_unsettled()).map(|r| r.amount).sum()
}

pub fn amounts(loan: &Loan, now: Timestamp) -> Amounts {
    let interest = interest(loan.amount, loan.rate_bp, loan.duration_days as u64);
    // Late charges stop growing once the loan is settled
    let late = if loan.status.accepts_repayments() { late_charge(loan, now) } else { 0 };
    let total_due = loan.amount + interest + late;
    let confirmed = paid_total(loan, RepaymentStatus::Confirmed);
    Amounts {
        principal: loan.amount,
        interest,
        late_charge: late,
        total_due,
        confirmed,
        awaiting_confirmation: unsettled_total(loan),
        remaining: total_due.saturating_sub(confirmed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::LoanStatus;
    use candid::Principal;

    fn loan(amount: Amount, rate_bp: u32, days: u32, due: Option<Timestamp>) -> Loan {
        Loan {
            id: 0,
            borrower: Principal::anonymous(),
            lender: Principal::anonymous(),
            amount,
            rate_bp,
            duration_days: days,
            purpose: String::new(),
            collateral: None,
            status: LoanStatus::Active,
            created_at: 0,
            accepted_at: Some(0),
            due_date: due,
            terms_hash: None,
            borrower_signed_at: None,
            lender_signed_at: None,
            repayments: vec![],
            timeline: vec![],
        }
    }

    #[test]
    fn interest_rounds_to_nearest_peso() {
        // 3000 at 12% for 30 days = 29.589... -> 30 (matches the old canister)
        assert_eq!(interest(3_000, 1_200, 30), 30);
        // 10,000 at 10% for a year = 1,000
        assert_eq!(interest(10_000, 1_000, 365), 1_000);
        assert_eq!(interest(10_000, 0, 365), 0);
        // .5 rounds up: 1825 * 1 bp * 1000 days / 3,650,000 = 0.5
        assert_eq!(interest(1_825, 1, 1_000), 1);
    }

    #[test]
    fn largest_inputs_do_not_overflow() {
        let v = interest(10_000_000, 10_000 + LATE_PENALTY_BP, 1_000_000);
        assert!(v > 0);
    }

    #[test]
    fn late_charge_needs_a_full_day() {
        let due = 100 * NANOS_PER_DAY;
        let l = loan(10_000, 1_000, 30, Some(due));
        assert_eq!(late_charge(&l, due), 0);
        assert_eq!(late_charge(&l, due + NANOS_PER_DAY - 1), 0);
        // one day at 15%: 10,000 * 1500 / 3,650,000 = 4.1 -> 4
        assert_eq!(late_charge(&l, due + NANOS_PER_DAY), 4);
        assert_eq!(owed_at(&l, due + NANOS_PER_DAY), 10_000 + 82 + 4);
    }

    #[test]
    fn no_due_date_means_no_late_charge() {
        let l = loan(10_000, 1_000, 30, None);
        assert_eq!(late_charge(&l, u64::MAX), 0);
        assert!(!is_past_due(&l, u64::MAX));
    }

    #[test]
    fn amounts_remaining_never_negative() {
        let mut l = loan(1_000, 0, 30, Some(10));
        l.repayments.push(crate::types::Repayment {
            index: 0,
            amount: 5_000,
            method: "Cash".into(),
            evidence_url: None,
            evidence_fingerprint: None,
            note: String::new(),
            submitted_at: 0,
            status: RepaymentStatus::Confirmed,
            response_note: None,
            responded_at: None,
        });
        let a = amounts(&l, 0);
        assert_eq!(a.confirmed, 5_000);
        assert_eq!(a.remaining, 0);
    }
}
