//! Input bounds. Every free-text field is bounded so a caller cannot grow state without limit.

use crate::types::{Error, LoanRequestInput, ProfileInput, RepaymentInput, Result};

pub const MIN_LOAN: u64 = 100;
pub const MAX_LOAN: u64 = 10_000_000;
/// 100% a year
pub const MAX_RATE_BP: u32 = 10_000;
pub const MAX_DURATION_DAYS: u32 = 3_650;
pub const MAX_COLLATERAL_VALUE: u64 = MAX_LOAN * 10;
pub const MAX_MONTHLY_INCOME: u64 = 100_000_000;

pub const MAX_NAME: usize = 100;
pub const MAX_SHORT_TEXT: usize = 200;
pub const MAX_LONG_TEXT: usize = 2_000;
pub const MAX_URL: usize = 2_048;
pub const MIN_PHONE: usize = 10;
pub const MAX_PHONE: usize = 20;

pub const MAX_EVENTS_PER_LOAN: usize = 200;
pub const MAX_REPAYMENTS_PER_LOAN: usize = 100;
/// Pending or disputed at once
pub const MAX_UNSETTLED_PER_LOAN: usize = 10;
pub const MAX_OPEN_REQUESTS: usize = 10;
pub const MAX_NOTIFICATIONS_PER_USER: usize = 200;

fn invalid(msg: impl Into<String>) -> Error {
    Error::Invalid(msg.into())
}

pub fn max_len(label: &str, value: &str, max: usize) -> Result<()> {
    if value.chars().count() > max {
        return Err(invalid(format!("{label} cannot be longer than {max} characters")));
    }
    Ok(())
}

fn opt_max_len(label: &str, value: &Option<String>, max: usize) -> Result<()> {
    value.as_deref().map_or(Ok(()), |v| max_len(label, v, max))
}

fn has_whitespace(s: &str) -> bool {
    s.chars().any(char::is_whitespace)
}

pub fn loan_request(input: &LoanRequestInput) -> Result<()> {
    if input.amount < MIN_LOAN || input.amount > MAX_LOAN {
        return Err(invalid(format!("Amount must be between ₱{MIN_LOAN} and ₱{MAX_LOAN}")));
    }
    if input.rate_bp > MAX_RATE_BP {
        return Err(invalid("Interest rate cannot exceed 100% a year"));
    }
    if input.duration_days == 0 || input.duration_days > MAX_DURATION_DAYS {
        return Err(invalid(format!("Duration must be between 1 and {MAX_DURATION_DAYS} days")));
    }
    max_len("Purpose", &input.purpose, 500)?;
    if let Some(c) = &input.collateral {
        if c.value == 0 || c.value > MAX_COLLATERAL_VALUE {
            return Err(invalid("Collateral value must be greater than 0 and realistic"));
        }
        max_len("Collateral description", &c.description, MAX_SHORT_TEXT)?;
    }
    Ok(())
}

pub fn profile(input: &ProfileInput) -> Result<()> {
    let name = input.display_name.trim();
    if name.is_empty() {
        return Err(invalid("Display name cannot be empty"));
    }
    max_len("Display name", name, MAX_NAME)?;
    opt_max_len("Full name", &input.full_name, MAX_NAME)?;
    opt_max_len("Employment", &input.employment, MAX_SHORT_TEXT)?;
    opt_max_len("Bank account", &input.bank_account, MAX_SHORT_TEXT)?;
    if let Some(email) = input.email.as_deref().filter(|e| !e.is_empty()) {
        max_len("Email", email, 255)?;
        let mut parts = email.split('@');
        let ok = matches!((parts.next(), parts.next(), parts.next()), (Some(l), Some(d), None) if !l.is_empty() && !d.is_empty());
        if !ok || has_whitespace(email) {
            return Err(invalid("Email must look like name@example.com"));
        }
    }
    if let Some(phone) = input.phone.as_deref().filter(|p| !p.is_empty()) {
        let len = phone.chars().count();
        if !(MIN_PHONE..=MAX_PHONE).contains(&len) {
            return Err(invalid(format!("Phone number must be {MIN_PHONE} to {MAX_PHONE} characters")));
        }
    }
    if input.monthly_income.is_some_and(|i| i > MAX_MONTHLY_INCOME) {
        return Err(invalid("Monthly income is unrealistically high"));
    }
    Ok(())
}

pub fn repayment(input: &RepaymentInput) -> Result<()> {
    if input.amount == 0 {
        return Err(invalid("Amount must be greater than 0"));
    }
    if input.method.trim().is_empty() {
        return Err(invalid("Choose a payment method"));
    }
    max_len("Payment method", &input.method, MAX_SHORT_TEXT)?;
    max_len("Note", &input.note, MAX_LONG_TEXT)?;
    if let Some(url) = &input.evidence_url {
        max_len("Evidence link", url, MAX_URL)?;
        // https only: the link is shown to the other party
        if !url.starts_with("https://") || has_whitespace(url) {
            return Err(invalid("Evidence link must be an https:// address"));
        }
    }
    if let Some(fp) = &input.evidence_fingerprint {
        if fp.len() != 64 || !fp.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(invalid("Evidence fingerprint must be a SHA-256 hex digest"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{CollateralInput, CollateralKind};
    use candid::Principal;

    fn request() -> LoanRequestInput {
        LoanRequestInput {
            lender: Principal::anonymous(),
            amount: 1_000,
            rate_bp: 1_200,
            duration_days: 30,
            purpose: "Tuition".into(),
            collateral: None,
        }
    }

    #[test]
    fn loan_bounds() {
        assert!(loan_request(&request()).is_ok());
        assert!(loan_request(&LoanRequestInput { amount: 99, ..request() }).is_err());
        assert!(loan_request(&LoanRequestInput { rate_bp: 10_001, ..request() }).is_err());
        assert!(loan_request(&LoanRequestInput { duration_days: 0, ..request() }).is_err());
        let zero_collateral = CollateralInput { kind: CollateralKind::Vehicle, description: "Car".into(), value: 0 };
        assert!(loan_request(&LoanRequestInput { collateral: Some(zero_collateral), ..request() }).is_err());
    }

    #[test]
    fn profile_checks() {
        let ok = ProfileInput { display_name: "Alice".into(), ..Default::default() };
        assert!(profile(&ok).is_ok());
        assert!(profile(&ProfileInput { display_name: "  ".into(), ..Default::default() }).is_err());
        assert!(profile(&ProfileInput { email: Some("a@b@c".into()), ..ok.clone() }).is_err());
        assert!(profile(&ProfileInput { email: Some("a@b.co".into()), ..ok.clone() }).is_ok());
        assert!(profile(&ProfileInput { phone: Some("123".into()), ..ok.clone() }).is_err());
        assert!(profile(&ProfileInput { phone: Some(String::new()), ..ok }).is_ok());
    }

    #[test]
    fn repayment_checks() {
        let ok = RepaymentInput { amount: 10, method: "GCash".into(), ..Default::default() };
        assert!(repayment(&ok).is_ok());
        assert!(repayment(&RepaymentInput { evidence_url: Some("http://x".into()), ..ok.clone() }).is_err());
        assert!(repayment(&RepaymentInput { evidence_url: Some("https://x.y/r".into()), ..ok.clone() }).is_ok());
        assert!(repayment(&RepaymentInput { evidence_fingerprint: Some("abc".into()), ..ok.clone() }).is_err());
        assert!(repayment(&RepaymentInput { evidence_fingerprint: Some("a".repeat(64)), ..ok }).is_ok());
    }
}
