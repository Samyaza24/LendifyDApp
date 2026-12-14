//! End-to-end tests against the real wasm in PocketIC, including the time-based
//! paths (overdue, default, collateral claim, expiry) that a local replica cannot
//! fast-forward to.
//!
//! Build the wasm first: `bash scripts/build-backend.sh` (or set LENDIFY_WASM).

use std::time::Duration;

use candid::{decode_one, encode_args, CandidType, Principal};
use lendify_backend::types::*;
use pocket_ic::PocketIc;
use serde::de::DeserializeOwned;

const DAY: Duration = Duration::from_secs(86_400);

fn wasm() -> Vec<u8> {
    let path = std::env::var("LENDIFY_WASM").unwrap_or_else(|_| {
        let target = std::env::var("CARGO_TARGET_DIR").unwrap_or_else(|_| "target".into());
        format!("{target}/wasm32-unknown-unknown/release/lendify_backend.wasm")
    });
    std::fs::read(&path).unwrap_or_else(|e| panic!("cannot read {path}: {e}. Run scripts/build-backend.sh first."))
}

fn user(n: u8) -> Principal {
    Principal::from_slice(&[n; 29])
}

struct App {
    pic: PocketIc,
    id: Principal,
    owner: Principal,
}

impl App {
    fn new() -> Self {
        let pic = PocketIc::new();
        let owner = user(100);
        let id = pic.create_canister_with_settings(Some(owner), None);
        pic.add_cycles(id, 2_000_000_000_000);
        pic.install_canister(id, wasm(), encode_args(()).unwrap(), Some(owner));
        App { pic, id, owner }
    }

    fn update<T: DeserializeOwned + CandidType>(&self, from: Principal, method: &str, args: impl candid::utils::ArgumentEncoder) -> T {
        let bytes = self.pic.update_call(self.id, from, method, encode_args(args).unwrap())
            .unwrap_or_else(|e| panic!("{method} rejected: {e:?}"));
        decode_one(&bytes).unwrap()
    }

    fn query<T: DeserializeOwned + CandidType>(&self, from: Principal, method: &str, args: impl candid::utils::ArgumentEncoder) -> T {
        let bytes = self.pic.query_call(self.id, from, method, encode_args(args).unwrap())
            .unwrap_or_else(|e| panic!("{method} rejected: {e:?}"));
        decode_one(&bytes).unwrap()
    }

    fn me(&self, who: Principal) -> Me {
        self.query::<Result<Me>>(who, "me", ()).unwrap()
    }

    fn loan(&self, who: Principal, id: LoanId) -> Result<LoanDetail> {
        self.query(who, "get_loan", (id,))
    }

    fn request(&self, borrower: Principal, lender: Principal, amount: Amount, collateral: bool) -> Result<LoanId> {
        let input = LoanRequestInput {
            lender,
            amount,
            rate_bp: 1_200,
            duration_days: 30,
            purpose: "Inventory".into(),
            collateral: collateral.then(|| CollateralInput {
                kind: CollateralKind::Vehicle,
                description: "Motorbike".into(),
                value: amount * 2,
            }),
        };
        self.update(borrower, "request_loan", (input,))
    }

    /// Request, accept and sign: an Active loan
    fn active_loan(&self, borrower: Principal, lender: Principal, amount: Amount, collateral: bool) -> LoanId {
        let id = self.request(borrower, lender, amount, collateral).unwrap();
        self.update::<Result<()>>(lender, "accept_loan", (id,)).unwrap();
        let hash = self.loan(borrower, id).unwrap().loan.terms_hash.unwrap();
        self.update::<Result<LoanStatus>>(borrower, "sign_loan", (id, hash.clone())).unwrap();
        let status = self.update::<Result<LoanStatus>>(lender, "sign_loan", (id, hash)).unwrap();
        assert_eq!(status, LoanStatus::Active);
        id
    }

    fn pay(&self, borrower: Principal, id: LoanId, amount: Amount) -> Result<u32> {
        let input = RepaymentInput { amount, method: "GCash".into(), note: "ref 123".into(), ..Default::default() };
        self.update(borrower, "log_repayment", (id, input))
    }

    fn sweep(&self) -> Vec<LoanId> {
        self.update::<Result<Vec<LoanId>>>(self.owner, "run_overdue_sweep", ()).unwrap()
    }
}

#[test]
fn full_lifecycle_with_access_control() {
    let app = App::new();
    let (alice, bob, eve) = (user(1), user(2), user(3));

    // Unverified borrowers must pledge collateral
    assert!(matches!(app.request(alice, bob, 3_000, false), Err(Error::Invalid(_))));
    assert!(matches!(app.request(alice, alice, 3_000, true), Err(Error::Invalid(_))));
    let id = app.request(alice, bob, 3_000, true).unwrap();

    // Requests are private to the two parties
    assert_eq!(app.loan(eve, id).unwrap_err(), Error::NotFound);
    assert!(app.query::<Result<Vec<LoanSummary>>>(eve, "my_loans", ()).unwrap().is_empty());
    let bobs = app.query::<Result<Vec<LoanSummary>>>(bob, "my_loans", ()).unwrap();
    assert_eq!(bobs[0].next_action, Some(NextAction::Respond));
    assert_eq!(app.me(bob).action_count, 1);
    assert_eq!(app.me(bob).unread_notifications, 1);

    // Only the addressed lender can accept
    assert!(matches!(app.update::<Result<()>>(eve, "accept_loan", (id,)), Err(Error::Forbidden(_))));
    app.update::<Result<()>>(bob, "accept_loan", (id,)).unwrap();

    // Signing needs the current terms hash; the second signature activates
    let detail = app.loan(alice, id).unwrap();
    assert_eq!(detail.next_action, Some(NextAction::Sign));
    assert_eq!(detail.loan.collateral.as_ref().unwrap().state, CollateralState::Locked);
    let hash = detail.loan.terms_hash.unwrap();
    assert!(matches!(app.update::<Result<LoanStatus>>(alice, "sign_loan", (id, "nope".to_string())), Err(Error::Conflict(_))));
    assert_eq!(app.update::<Result<LoanStatus>>(alice, "sign_loan", (id, hash.clone())).unwrap(), LoanStatus::Funded);
    assert_eq!(app.update::<Result<LoanStatus>>(bob, "sign_loan", (id, hash)).unwrap(), LoanStatus::Active);

    // 3,000 at 12% for 30 days = 3,030
    let amounts = app.loan(alice, id).unwrap().amounts;
    assert_eq!(amounts.total_due, 3_030);

    // Only the borrower logs; only the lender responds; no overpaying
    assert!(matches!(app.pay(bob, id, 100), Err(Error::Forbidden(_))));
    assert!(matches!(app.pay(alice, id, 3_031), Err(Error::Invalid(_))));
    let first = app.pay(alice, id, 1_000).unwrap();
    assert!(matches!(app.update::<Result<LoanStatus>>(alice, "confirm_repayment", (id, first, String::new())), Err(Error::Forbidden(_))));
    app.update::<Result<()>>(bob, "reject_repayment", (id, first, "Not received".to_string())).unwrap();

    let second = app.pay(alice, id, 3_030).unwrap();
    assert_eq!(app.loan(bob, id).unwrap().next_action, Some(NextAction::ReviewRepayments));
    let status = app.update::<Result<LoanStatus>>(bob, "confirm_repayment", (id, second, "Thanks".to_string())).unwrap();
    assert_eq!(status, LoanStatus::Completed);

    let done = app.loan(alice, id).unwrap();
    assert_eq!(done.amounts.remaining, 0);
    assert_eq!(done.loan.collateral.unwrap().state, CollateralState::Released);
    // +10 on-time payment, +50 completed
    assert_eq!(app.me(alice).user.unwrap().credit_score, 560);
    assert_eq!(app.me(alice).stats.completed_as_borrower, 1);
    // The owner can audit any loan
    assert_eq!(app.loan(app.owner, id).unwrap().viewer, Viewer::Owner);
}

#[test]
fn limits_verification_and_admin() {
    let app = App::new();
    let (alice, bob) = (user(1), user(2));

    assert_eq!(app.request(alice, bob, 5_001, true).unwrap_err(), Error::LimitExceeded { max: 5_000, available: 5_000 });
    app.request(alice, bob, 4_000, true).unwrap();
    // The limit counts pending requests too
    assert_eq!(app.request(alice, bob, 1_001, true).unwrap_err(), Error::LimitExceeded { max: 5_000, available: 1_000 });

    // Only the owner verifies
    assert!(matches!(app.update::<Result<()>>(alice, "set_verified", (alice, true)), Err(Error::Forbidden(_))));
    assert!(matches!(app.query::<Result<Vec<AdminUser>>>(alice, "admin_list_users", ()), Err(Error::Forbidden(_))));
    app.update::<Result<()>>(app.owner, "set_verified", (alice, true)).unwrap();
    let users = app.query::<Result<Vec<AdminUser>>>(app.owner, "admin_list_users", ()).unwrap();
    assert!(users.iter().any(|u| u.id == alice && u.verified));

    let me = app.me(alice);
    assert_eq!((me.limit.max, me.limit.available, me.limit.requires_collateral), (15_000, 11_000, false));
    app.request(alice, bob, 11_000, false).unwrap();
    assert!(matches!(app.request(alice, bob, 1_000, false), Err(Error::LimitExceeded { .. })));

    // Ownership moves; the old owner loses access
    app.update::<Result<()>>(app.owner, "transfer_ownership", (bob,)).unwrap();
    assert!(app.me(bob).is_owner);
    assert!(matches!(app.update::<Result<Vec<LoanId>>>(app.owner, "run_overdue_sweep", ()), Err(Error::Forbidden(_))));
}

#[test]
fn anonymous_callers_are_refused() {
    let app = App::new();
    let anon = Principal::anonymous();
    assert_eq!(app.query::<Result<Me>>(anon, "me", ()).unwrap_err(), Error::Unauthenticated);
    assert_eq!(app.request(anon, user(2), 1_000, true).unwrap_err(), Error::Unauthenticated);
}

#[test]
fn overdue_then_collateral_claim() {
    let app = App::new();
    let (alice, bob) = (user(1), user(2));
    let id = app.active_loan(alice, bob, 4_000, true);

    // Nothing to do before the due date
    assert!(app.sweep().is_empty());
    assert!(matches!(app.update::<Result<()>>(bob, "mark_defaulted", (id,)), Err(Error::Conflict(_))));

    // Jumping past the due date lets the daily timer run the sweep
    app.pic.advance_time(DAY * 31);
    app.pic.tick();
    assert!(app.sweep().is_empty(), "each loan transitions once");
    let detail = app.loan(alice, id).unwrap();
    assert_eq!(detail.loan.status, LoanStatus::Incomplete);
    assert!(detail.amounts.late_charge > 0);
    assert_eq!(detail.next_action, Some(NextAction::Pay));
    assert_eq!(app.me(alice).user.unwrap().credit_score, 470);

    // Payments are still accepted while overdue
    app.pay(alice, id, 100).unwrap();

    // Collateral only after the 7-day grace
    assert!(!app.loan(bob, id).unwrap().can_claim_collateral);
    assert!(matches!(app.update::<Result<()>>(bob, "claim_collateral", (id,)), Err(Error::Conflict(_))));
    app.pic.advance_time(DAY * 7);
    // Queries see the time of the last executed round
    app.pic.tick();
    assert!(app.loan(bob, id).unwrap().can_claim_collateral);
    app.update::<Result<()>>(bob, "claim_collateral", (id,)).unwrap();

    let detail = app.loan(alice, id).unwrap();
    assert_eq!(detail.loan.status, LoanStatus::Defaulted);
    assert_eq!(detail.loan.collateral.unwrap().state, CollateralState::Claimed);
    let me = app.me(alice);
    assert!(me.limit.blocked && me.user.unwrap().defaulted);
    assert!(matches!(app.request(alice, bob, 100, true), Err(Error::Forbidden(_))));
}

#[test]
fn unsecured_loan_marked_defaulted() {
    let app = App::new();
    let (alice, bob) = (user(1), user(2));
    let saved = app.update::<Result<User>>(alice, "update_profile", (ProfileInput { display_name: " Alice ".into(), ..Default::default() },)).unwrap();
    assert_eq!(saved.display_name, "Alice");
    app.update::<Result<()>>(app.owner, "set_verified", (alice, true)).unwrap();
    let id = app.active_loan(alice, bob, 10_000, false);
    assert_eq!(app.query::<Result<Vec<LoanSummary>>>(bob, "my_loans", ()).unwrap()[0].counterparty_name, "Alice");

    app.pic.advance_time(DAY * 31);
    app.pic.tick();
    assert!(app.loan(bob, id).unwrap().can_mark_defaulted);
    assert!(matches!(app.update::<Result<()>>(alice, "mark_defaulted", (id,)), Err(Error::Forbidden(_))));
    app.update::<Result<()>>(bob, "mark_defaulted", (id,)).unwrap();
    assert_eq!(app.loan(alice, id).unwrap().loan.status, LoanStatus::Defaulted);
    // -30 overdue, -100 default
    assert_eq!(app.me(alice).user.unwrap().credit_score, 370);
}

#[test]
fn daily_timer_runs_the_sweep() {
    let app = App::new();
    let id = app.active_loan(user(1), user(2), 1_000, true);
    // The timer fires every 24h; after 32 days it has run past the due date
    for _ in 0..32 {
        app.pic.advance_time(DAY);
        app.pic.tick();
    }
    assert_eq!(app.loan(user(1), id).unwrap().loan.status, LoanStatus::Incomplete);
}

#[test]
fn unanswered_requests_expire() {
    let app = App::new();
    let (alice, bob) = (user(1), user(2));
    let id = app.request(alice, bob, 1_000, true).unwrap();
    app.pic.advance_time(DAY * 31);
    assert!(matches!(app.update::<Result<()>>(bob, "accept_loan", (id,)), Err(Error::Conflict(_))));
    app.pic.tick();
    assert!(app.sweep().is_empty());
    assert_eq!(app.loan(alice, id).unwrap().loan.status, LoanStatus::Expired);
    // Expired requests no longer count against the limit
    assert_eq!(app.me(alice).limit.committed, 0);
}

#[test]
fn decline_and_cancel() {
    let app = App::new();
    let (alice, bob) = (user(1), user(2));
    let a = app.request(alice, bob, 1_000, true).unwrap();
    let b = app.request(alice, bob, 1_000, true).unwrap();
    assert!(matches!(app.update::<Result<()>>(alice, "decline_loan", (a, String::new())), Err(Error::Forbidden(_))));
    app.update::<Result<()>>(bob, "decline_loan", (a, "Not now".to_string())).unwrap();
    assert!(matches!(app.update::<Result<()>>(bob, "cancel_loan", (b,)), Err(Error::Forbidden(_))));
    app.update::<Result<()>>(alice, "cancel_loan", (b,)).unwrap();
    assert_eq!(app.loan(alice, a).unwrap().loan.status, LoanStatus::Rejected);
    assert_eq!(app.loan(alice, b).unwrap().loan.status, LoanStatus::Cancelled);
    let inbox = app.query::<Result<Vec<Notification>>>(alice, "notifications", ()).unwrap();
    assert!(inbox.iter().any(|n| n.kind == NotificationKind::LoanDeclined && n.message.contains("Not now")));
    app.update::<Result<()>>(alice, "mark_all_read", ()).unwrap();
    assert_eq!(app.me(alice).unread_notifications, 0);
}

#[test]
fn state_survives_upgrade() {
    let app = App::new();
    let id = app.active_loan(user(1), user(2), 2_000, true);
    app.pic.upgrade_canister(app.id, wasm(), encode_args(()).unwrap(), Some(app.owner)).unwrap();
    assert_eq!(app.loan(user(1), id).unwrap().loan.status, LoanStatus::Active);
    assert!(app.me(app.owner).is_owner);
    // New ids continue after the old ones
    assert_eq!(app.request(user(1), user(2), 1_000, true).unwrap(), id + 1);
}
