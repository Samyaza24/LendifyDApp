//! Lendify keeps the agreement, repayment and reputation record for peer-to-peer
//! loans. It does not move money: payments happen off-chain, the borrower logs them
//! and the lender confirms them. Collateral is a record, not a held asset.
//!
//! This file is the public API only. Each endpoint checks the caller, runs the rule
//! in `loans` / `users`, saves, and notifies the people involved.

mod finance;
mod loans;
mod notifications;
mod rate_limit;
mod state;
pub mod types;
mod users;
mod validation;

use std::time::Duration;

use candid::Principal;
use ic_cdk::api::{msg_caller, time};
use ic_cdk::{init, post_upgrade, query, update};

use rate_limit::Bucket;
use types::*;

// ============ helpers ============

fn caller() -> Result<Principal> {
    let c = msg_caller();
    if c == Principal::anonymous() { Err(Error::Unauthenticated) } else { Ok(c) }
}

fn is_owner(who: Principal) -> bool {
    who == state::owner()
}

fn require_owner() -> Result<Principal> {
    let c = caller()?;
    if is_owner(c) { Ok(c) } else { Err(Error::Forbidden("Only the administrator can do this".into())) }
}

/// Callers get an account the first time they do something
fn ensure_user(who: Principal, now: Timestamp) -> User {
    state::user(&who).unwrap_or_else(|| {
        let u = users::new_user(who, now);
        state::put_user(u.clone());
        u
    })
}

fn update_user(who: Principal, now: Timestamp, f: impl FnOnce(&mut User)) {
    let mut u = ensure_user(who, now);
    f(&mut u);
    state::put_user(u);
}

fn name_of(who: Principal) -> String {
    state::user(&who).map(|u| u.display_name).unwrap_or_else(|| users::new_user(who, 0).display_name)
}

fn peso(amount: Amount) -> String {
    let digits = amount.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    format!("₱{out}")
}

/// Load a loan, apply a rule to it, save it. Callers who are not a party get NotFound.
fn change_loan<T>(id: LoanId, f: impl FnOnce(&mut Loan) -> Result<T>) -> Result<(Loan, T)> {
    let mut loan = state::loan(id).ok_or(Error::NotFound)?;
    let out = f(&mut loan)?;
    state::put_loan(loan.clone());
    Ok((loan, out))
}

fn notify(to: Principal, kind: NotificationKind, loan: &Loan, title: &str, message: String) {
    notifications::push(to, kind, Some(loan.id), title, message, time());
}

fn other_party(loan: &Loan, me: Principal) -> Principal {
    if me == loan.borrower { loan.lender } else { loan.borrower }
}

/// Bookkeeping shared by both ways into Defaulted
fn after_default(loan: &Loan, now: Timestamp) {
    update_user(loan.borrower, now, |u| {
        users::adjust_score(u, users::SCORE_DEFAULT);
        u.defaulted = true;
    });
    notify(loan.borrower, NotificationKind::LoanDefaulted, loan, "Loan marked as defaulted",
        format!("Loan #{} was marked as defaulted. Your credit score was reduced and you cannot borrow again.", loan.id));
}

// ============ lifecycle hooks ============

fn start_timers() {
    // Serial: a late run is skipped rather than stacked on top of the previous one
    ic_cdk_timers::set_timer_interval_serial(Duration::from_secs(24 * 60 * 60), async || {
        run_sweep(time());
    });
}

#[init]
fn init() {
    let installer = msg_caller();
    state::update_config(|c| c.owner = installer);
    start_timers();
}

#[post_upgrade]
fn post_upgrade() {
    // State is in stable memory already; timers do not survive upgrades
    start_timers();
}

// ============ account ============

#[query]
fn me() -> Result<Me> {
    let id = caller()?;
    let now = time();
    let my_loans = state::loans_of(id);
    let user = state::user(&id);
    let action_count = my_loans
        .iter()
        .filter_map(|l| loans::viewer(l, id, false).and_then(|v| loans::next_action(l, v, now)))
        .count() as u32;
    Ok(Me {
        id,
        limit: users::borrow_limit(user.as_ref(), id, &my_loans),
        stats: users::stats(id, &my_loans),
        user,
        is_owner: is_owner(id),
        unread_notifications: notifications::unread_count(&id),
        action_count,
    })
}

#[update]
fn update_profile(input: ProfileInput) -> Result<User> {
    let id = caller()?;
    validation::profile(&input)?;
    rate_limit::check(id, Bucket::Action, time())?;
    let mut user = ensure_user(id, time());
    users::apply_profile(&mut user, input);
    state::put_user(user.clone());
    Ok(user)
}

/// Trust signals for a counterparty. Contact and financial details stay private.
#[query]
fn public_profile(id: Principal) -> Result<PublicProfile> {
    caller()?;
    if id == Principal::anonymous() {
        return Err(Error::NotFound);
    }
    Ok(users::public_profile(id, state::user(&id).as_ref(), &state::loans_of(id)))
}

// ============ loans ============

#[update]
fn request_loan(input: LoanRequestInput) -> Result<LoanId> {
    let borrower = caller()?;
    let now = time();
    validation::loan_request(&input)?;
    if input.lender == Principal::anonymous() {
        return Err(Error::Invalid("Enter the lender's principal ID".into()));
    }
    if input.lender == borrower {
        return Err(Error::Invalid("You cannot request a loan from yourself".into()));
    }
    rate_limit::check(borrower, Bucket::Request, now)?;

    let user = ensure_user(borrower, now);
    if user.defaulted {
        return Err(Error::Forbidden("You have a defaulted loan and cannot borrow again".into()));
    }
    if !user.verified && input.collateral.is_none() {
        return Err(Error::Invalid(
            "Unverified borrowers must offer collateral. Ask the administrator to verify you for unsecured loans.".into(),
        ));
    }
    let mine = state::loans_of(borrower);
    let open_requests = mine.iter().filter(|l| l.borrower == borrower && l.status == LoanStatus::Pending).count();
    if open_requests >= validation::MAX_OPEN_REQUESTS {
        return Err(Error::Conflict("You have too many open requests. Cancel one or wait for a reply.".into()));
    }
    let limit = users::borrow_limit(Some(&user), borrower, &mine);
    if input.amount > limit.available {
        return Err(Error::LimitExceeded { max: limit.max, available: limit.available });
    }

    let loan = loans::new_loan(state::next_loan_id(), borrower, input, now);
    state::put_loan(loan.clone());
    notify(loan.lender, NotificationKind::LoanRequested, &loan, "New loan request",
        format!("{} asked you for a loan of {}.", user.display_name, peso(loan.amount)));
    Ok(loan.id)
}

#[update]
fn accept_loan(id: LoanId) -> Result<()> {
    let lender = caller()?;
    let now = time();
    rate_limit::check(lender, Bucket::Action, now)?;
    let (loan, _) = change_loan(id, |l| loans::accept(l, lender, now))?;
    ensure_user(lender, now);
    notify(loan.borrower, NotificationKind::LoanAccepted, &loan, "Loan request accepted",
        format!("{} accepted your request for {}. Sign the agreement to activate it.", name_of(lender), peso(loan.amount)));
    Ok(())
}

#[update]
fn decline_loan(id: LoanId, reason: String) -> Result<()> {
    let lender = caller()?;
    let now = time();
    validation::max_len("Reason", &reason, validation::MAX_LONG_TEXT)?;
    rate_limit::check(lender, Bucket::Action, now)?;
    let reason = reason.trim().to_string();
    let (loan, _) = change_loan(id, |l| loans::decline(l, lender, reason.clone(), now))?;
    let why = if reason.is_empty() { String::new() } else { format!(" Reason: {reason}") };
    notify(loan.borrower, NotificationKind::LoanDeclined, &loan, "Loan request declined",
        format!("{} declined your request for {}.{why}", name_of(lender), peso(loan.amount)));
    Ok(())
}

#[update]
fn cancel_loan(id: LoanId) -> Result<()> {
    let borrower = caller()?;
    let now = time();
    rate_limit::check(borrower, Bucket::Action, now)?;
    let (loan, _) = change_loan(id, |l| loans::cancel(l, borrower, now))?;
    notify(loan.lender, NotificationKind::LoanCancelled, &loan, "Request withdrawn",
        format!("{} withdrew the request for {}.", name_of(borrower), peso(loan.amount)));
    Ok(())
}

/// `terms_hash` must be the hash shown in `get_loan`, proving the signer saw the current terms
#[update]
fn sign_loan(id: LoanId, terms_hash: String) -> Result<LoanStatus> {
    let signer = caller()?;
    let now = time();
    rate_limit::check(signer, Bucket::Action, now)?;
    let (loan, activated) = change_loan(id, |l| loans::sign(l, signer, &terms_hash, now))?;
    if activated {
        for who in [loan.borrower, loan.lender] {
            notify(who, NotificationKind::LoanActivated, &loan, "Loan is active",
                format!("Both parties signed loan #{}. It is now active.", loan.id));
        }
    }
    Ok(loan.status)
}

#[update]
fn add_note(id: LoanId, text: String) -> Result<()> {
    let who = caller()?;
    let now = time();
    validation::max_len("Note", &text, validation::MAX_LONG_TEXT)?;
    rate_limit::check(who, Bucket::Action, now)?;
    change_loan(id, |l| loans::add_note(l, who, text, now))?;
    Ok(())
}

#[query]
fn my_loans() -> Result<Vec<LoanSummary>> {
    let id = caller()?;
    let now = time();
    Ok(state::loans_of(id)
        .into_iter()
        .filter_map(|loan| {
            let viewer = loans::viewer(&loan, id, false)?;
            let counterparty = other_party(&loan, id);
            Some(LoanSummary {
                id: loan.id,
                viewer,
                counterparty,
                counterparty_name: name_of(counterparty),
                amount: loan.amount,
                rate_bp: loan.rate_bp,
                duration_days: loan.duration_days,
                purpose: loan.purpose.clone(),
                status: loan.status,
                created_at: loan.created_at,
                due_date: loan.due_date,
                amounts: finance::amounts(&loan, now),
                next_action: loans::next_action(&loan, viewer, now),
            })
        })
        .collect())
}

#[query]
fn get_loan(id: LoanId) -> Result<LoanDetail> {
    let who = caller()?;
    let now = time();
    let loan = state::loan(id).ok_or(Error::NotFound)?;
    let owner = is_owner(who);
    // Strangers learn nothing, not even that the loan exists
    let viewer = loans::viewer(&loan, who, owner).ok_or(Error::NotFound)?;
    let profile = |p: Principal| users::public_profile(p, state::user(&p).as_ref(), &state::loans_of(p));
    Ok(LoanDetail {
        amounts: finance::amounts(&loan, now),
        borrower: profile(loan.borrower),
        lender: profile(loan.lender),
        next_action: loans::next_action(&loan, viewer, now),
        can_mark_defaulted: loans::can_mark_defaulted(&loan, who, now),
        can_claim_collateral: loans::can_claim_collateral(&loan, who, owner, now),
        viewer,
        loan,
    })
}

// ============ repayments ============

#[update]
fn log_repayment(id: LoanId, input: RepaymentInput) -> Result<u32> {
    let borrower = caller()?;
    let now = time();
    validation::repayment(&input)?;
    rate_limit::check(borrower, Bucket::Repayment, now)?;
    let amount = input.amount;
    let (loan, index) = change_loan(id, |l| loans::log_repayment(l, borrower, input, now))?;
    notify(loan.lender, NotificationKind::RepaymentLogged, &loan, "Payment to review",
        format!("{} logged a payment of {} on loan #{}. Confirm it once you have received it.",
            name_of(borrower), peso(amount), loan.id));
    Ok(index)
}

#[update]
fn confirm_repayment(id: LoanId, index: u32, note: String) -> Result<LoanStatus> {
    let lender = caller()?;
    let now = time();
    validation::max_len("Note", &note, validation::MAX_LONG_TEXT)?;
    rate_limit::check(lender, Bucket::Action, now)?;
    let (loan, done) = change_loan(id, |l| loans::confirm_repayment(l, lender, index, note.trim().to_string(), now))?;

    let mut delta = 0;
    if done.on_time {
        delta += users::SCORE_ON_TIME_PAYMENT;
    }
    if done.completed {
        delta += users::SCORE_COMPLETED;
    }
    update_user(loan.borrower, now, |u| users::adjust_score(u, delta));

    notify(loan.borrower, NotificationKind::RepaymentConfirmed, &loan, "Payment confirmed",
        format!("Your payment of {} on loan #{} was confirmed.", peso(done.amount), loan.id));
    if done.completed {
        for who in [loan.borrower, loan.lender] {
            notify(who, NotificationKind::LoanCompleted, &loan, "Loan fully repaid",
                format!("Loan #{} has been fully repaid and is now closed.", loan.id));
        }
    }
    Ok(loan.status)
}

fn respond_note(text: &str) -> Result<String> {
    validation::max_len("Reason", text, validation::MAX_LONG_TEXT)?;
    Ok(text.trim().to_string())
}

#[update]
fn reject_repayment(id: LoanId, index: u32, reason: String) -> Result<()> {
    let lender = caller()?;
    let now = time();
    let reason = respond_note(&reason)?;
    rate_limit::check(lender, Bucket::Action, now)?;
    let (loan, _) = change_loan(id, |l| loans::reject_repayment(l, lender, index, reason.clone(), now))?;
    notify(loan.borrower, NotificationKind::RepaymentRejected, &loan, "Payment rejected",
        format!("The lender rejected a payment on loan #{}. Reason: {}", loan.id, if reason.is_empty() { "none given" } else { &reason }));
    Ok(())
}

#[update]
fn dispute_repayment(id: LoanId, index: u32, reason: String) -> Result<()> {
    let lender = caller()?;
    let now = time();
    let reason = respond_note(&reason)?;
    rate_limit::check(lender, Bucket::Action, now)?;
    let (loan, _) = change_loan(id, |l| loans::dispute_repayment(l, lender, index, reason.clone(), now))?;
    notify(loan.borrower, NotificationKind::RepaymentDisputed, &loan, "Payment questioned",
        format!("The lender questioned a payment on loan #{}. Reason: {}", loan.id, if reason.is_empty() { "none given" } else { &reason }));
    Ok(())
}

// ============ default ============

#[update]
fn mark_defaulted(id: LoanId) -> Result<()> {
    let lender = caller()?;
    let now = time();
    let (loan, _) = change_loan(id, |l| loans::mark_defaulted(l, lender, now))?;
    after_default(&loan, now);
    Ok(())
}

#[update]
fn claim_collateral(id: LoanId) -> Result<()> {
    let who = caller()?;
    let now = time();
    let owner = is_owner(who);
    let (loan, _) = change_loan(id, |l| loans::claim_collateral(l, who, owner, now))?;
    after_default(&loan, now);
    notify(loan.borrower, NotificationKind::CollateralClaimed, &loan, "Collateral claimed",
        format!("The lender claimed the collateral on loan #{}.", loan.id));
    Ok(())
}

/// Expire stale requests and move past-due loans to Incomplete. Each loan
/// transitions once, so penalties and notices are applied once.
fn run_sweep(now: Timestamp) -> Vec<LoanId> {
    let mut moved = vec![];
    for mut loan in state::all_loans() {
        if loans::expire(&mut loan, now) {
            state::put_loan(loan.clone());
            notify(loan.borrower, NotificationKind::LoanExpired, &loan, "Request expired",
                format!("Your request for {} expired without an answer.", peso(loan.amount)));
            moved.push(loan.id);
        } else if loans::mark_overdue(&mut loan, now) {
            state::put_loan(loan.clone());
            update_user(loan.borrower, now, |u| users::adjust_score(u, users::SCORE_OVERDUE));
            notify(loan.borrower, NotificationKind::LoanOverdue, &loan, "Payment overdue",
                format!("Loan #{} is past its due date. Late charges are now accruing.", loan.id));
            notify(loan.lender, NotificationKind::LoanOverdue, &loan, "Borrower is overdue",
                format!("Loan #{} is past its due date.", loan.id));
            moved.push(loan.id);
        }
    }
    moved
}

// ============ notifications ============

#[query]
fn notifications() -> Result<Vec<Notification>> {
    Ok(state::inbox(&caller()?))
}

#[update]
fn mark_read(id: u64) -> Result<()> {
    notifications::mark_read(caller()?, Some(id));
    Ok(())
}

#[update]
fn mark_all_read() -> Result<()> {
    notifications::mark_read(caller()?, None);
    Ok(())
}

// ============ administrator ============

#[query]
fn admin_list_users() -> Result<Vec<AdminUser>> {
    require_owner()?;
    let mut list: Vec<AdminUser> = state::all_users()
        .into_iter()
        .map(|u| AdminUser {
            id: u.id,
            display_name: u.display_name,
            full_name: u.full_name,
            created_at: u.created_at,
            verified: u.verified,
            credit_score: u.credit_score,
            defaulted: u.defaulted,
        })
        .collect();
    list.sort_by_key(|u| u.created_at);
    Ok(list)
}

/// The administrator verifies a person after checking their identity outside the app
#[update]
fn set_verified(id: Principal, verified: bool) -> Result<()> {
    require_owner()?;
    let now = time();
    let mut user = state::user(&id).ok_or(Error::NotFound)?;
    if user.verified == verified {
        return Ok(());
    }
    user.verified = verified;
    state::put_user(user);
    let (title, message) = if verified {
        ("You are verified", "Your identity was verified. You can now request unsecured loans and higher amounts.")
    } else {
        ("Verification removed", "Your verification was removed. New requests need collateral and are limited to ₱5,000.")
    };
    notifications::push(id, NotificationKind::VerificationChanged, None, title, message.into(), now);
    Ok(())
}

#[update]
fn transfer_ownership(new_owner: Principal) -> Result<()> {
    require_owner()?;
    if new_owner == Principal::anonymous() {
        return Err(Error::Invalid("The new administrator cannot be anonymous".into()));
    }
    state::update_config(|c| c.owner = new_owner);
    Ok(())
}

/// Also runs daily on a timer
#[update]
fn run_overdue_sweep() -> Result<Vec<LoanId>> {
    require_owner()?;
    Ok(run_sweep(time()))
}

ic_cdk::export_candid!();
