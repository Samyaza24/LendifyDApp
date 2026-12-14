//! Accounts, credit score and borrowing limits. Stats are derived from the loan
//! book on every read, so they cannot drift from it.

use candid::Principal;

use crate::types::*;

pub const INITIAL_SCORE: u16 = 500;
pub const MAX_SCORE: u16 = 1_000;

pub const SCORE_COMPLETED: i32 = 50;
pub const SCORE_ON_TIME_PAYMENT: i32 = 10;
pub const SCORE_OVERDUE: i32 = -30;
pub const SCORE_DEFAULT: i32 = -100;

pub const UNVERIFIED_LIMIT: Amount = 5_000;

pub fn new_user(id: Principal, now: Timestamp) -> User {
    let text = id.to_text();
    User {
        id,
        created_at: now,
        display_name: format!("User {}", &text[..text.len().min(5)]),
        full_name: None,
        email: None,
        phone: None,
        employment: None,
        monthly_income: None,
        bank_account: None,
        verified: false,
        credit_score: INITIAL_SCORE,
        defaulted: false,
    }
}

/// Self-reported fields only; verification, score and default flag are system-managed
pub fn apply_profile(user: &mut User, input: ProfileInput) {
    fn clean(v: Option<String>) -> Option<String> {
        v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    }
    user.display_name = input.display_name.trim().to_string();
    user.full_name = clean(input.full_name);
    user.email = clean(input.email);
    user.phone = clean(input.phone);
    user.employment = clean(input.employment);
    user.monthly_income = input.monthly_income;
    user.bank_account = clean(input.bank_account);
}

pub fn adjust_score(user: &mut User, delta: i32) {
    user.credit_score = (user.credit_score as i32 + delta).clamp(0, MAX_SCORE as i32) as u16;
}

/// `loans` is every loan the user is a party to
pub fn stats(user: Principal, loans: &[Loan]) -> UserStats {
    let mut s = UserStats::default();
    for loan in loans {
        let funded = loan.accepted_at.is_some()
            && !matches!(loan.status, LoanStatus::Cancelled | LoanStatus::Rejected);
        if loan.borrower == user {
            match loan.status {
                LoanStatus::Completed => s.completed_as_borrower += 1,
                LoanStatus::Defaulted => s.defaulted_as_borrower += 1,
                st if st.is_live() => s.active_as_borrower += 1,
                _ => {}
            }
            if funded {
                s.total_borrowed += loan.amount;
            }
        } else if loan.lender == user {
            if loan.status.is_live() {
                s.active_as_lender += 1;
            }
            if funded {
                s.total_lent += loan.amount;
            }
        }
    }
    s
}

pub fn max_amount(verified: bool, completed: u32) -> Amount {
    if !verified {
        return UNVERIFIED_LIMIT;
    }
    match completed {
        0 => 15_000,
        1..=2 => 50_000,
        3..=4 => 100_000,
        5..=9 => 250_000,
        _ => 500_000,
    }
}

/// The limit covers everything the borrower has committed, not each loan alone
pub fn borrow_limit(user: Option<&User>, id: Principal, loans: &[Loan]) -> BorrowLimit {
    let verified = user.is_some_and(|u| u.verified);
    let blocked = user.is_some_and(|u| u.defaulted);
    let max = max_amount(verified, stats(id, loans).completed_as_borrower);
    let committed: Amount = loans
        .iter()
        .filter(|l| l.borrower == id && l.status.is_open())
        .map(|l| l.amount)
        .sum();
    BorrowLimit {
        max,
        committed,
        available: if blocked { 0 } else { max.saturating_sub(committed) },
        requires_collateral: !verified,
        blocked,
    }
}

pub fn public_profile(id: Principal, user: Option<&User>, loans: &[Loan]) -> PublicProfile {
    PublicProfile {
        id,
        display_name: user.map(|u| u.display_name.clone()).unwrap_or_else(|| new_user(id, 0).display_name),
        full_name: user.and_then(|u| u.full_name.clone()),
        verified: user.is_some_and(|u| u.verified),
        credit_score: user.map_or(INITIAL_SCORE, |u| u.credit_score),
        defaulted: user.is_some_and(|u| u.defaulted),
        member_since: user.map(|u| u.created_at),
        stats: stats(id, loans),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tiers() {
        assert_eq!(max_amount(false, 50), 5_000);
        assert_eq!(max_amount(true, 0), 15_000);
        assert_eq!(max_amount(true, 2), 50_000);
        assert_eq!(max_amount(true, 3), 100_000);
        assert_eq!(max_amount(true, 9), 250_000);
        assert_eq!(max_amount(true, 10), 500_000);
    }

    #[test]
    fn score_is_clamped() {
        let mut u = new_user(Principal::anonymous(), 0);
        adjust_score(&mut u, -10_000);
        assert_eq!(u.credit_score, 0);
        adjust_score(&mut u, 10_000);
        assert_eq!(u.credit_score, MAX_SCORE);
    }

    #[test]
    fn default_name_is_short() {
        let u = new_user(Principal::from_slice(&[9; 29]), 0);
        assert!(u.display_name.starts_with("User ") && u.display_name.len() == 10);
    }
}
