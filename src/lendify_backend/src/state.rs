//! Storage. Everything lives in stable memory, so upgrades need no pre/post hooks.

use std::borrow::Cow;
use std::cell::RefCell;

use candid::{CandidType, Principal};
use ic_stable_structures::memory_manager::{MemoryId, MemoryManager, VirtualMemory};
use ic_stable_structures::storable::Bound;
use ic_stable_structures::{DefaultMemoryImpl, StableBTreeMap, StableCell, Storable};
use serde::{Deserialize, Serialize};

use crate::types::{Loan, LoanId, Notification, User};

type Memory = VirtualMemory<DefaultMemoryImpl>;

#[derive(CandidType, Serialize, Deserialize, Clone, Debug)]
pub struct Config {
    pub owner: Principal,
    pub next_loan_id: LoanId,
    pub next_notification_id: u64,
}

#[derive(CandidType, Serialize, Deserialize, Clone, Debug, Default)]
pub struct Inbox(pub Vec<Notification>);

macro_rules! candid_storable {
    ($($t:ty),*) => {$(
        impl Storable for $t {
            fn to_bytes(&self) -> Cow<'_, [u8]> {
                Cow::Owned(candid::encode_one(self).expect("encode"))
            }
            fn into_bytes(self) -> Vec<u8> {
                candid::encode_one(&self).expect("encode")
            }
            fn from_bytes(bytes: Cow<[u8]>) -> Self {
                candid::decode_one(&bytes).expect("decode")
            }
            const BOUND: Bound = Bound::Unbounded;
        }
    )*};
}

candid_storable!(Config, User, Loan, Inbox);

const CONFIG: MemoryId = MemoryId::new(0);
const USERS: MemoryId = MemoryId::new(1);
const LOANS: MemoryId = MemoryId::new(2);
const LOANS_BY_USER: MemoryId = MemoryId::new(3);
const INBOXES: MemoryId = MemoryId::new(4);

thread_local! {
    static MEMORY: RefCell<MemoryManager<DefaultMemoryImpl>> =
        RefCell::new(MemoryManager::init(DefaultMemoryImpl::default()));

    static CONFIG_CELL: RefCell<StableCell<Config, Memory>> = RefCell::new(StableCell::init(
        MEMORY.with_borrow(|m| m.get(CONFIG)),
        Config { owner: Principal::anonymous(), next_loan_id: 0, next_notification_id: 0 },
    ));

    static USER_MAP: RefCell<StableBTreeMap<Principal, User, Memory>> =
        RefCell::new(StableBTreeMap::init(MEMORY.with_borrow(|m| m.get(USERS))));

    static LOAN_MAP: RefCell<StableBTreeMap<LoanId, Loan, Memory>> =
        RefCell::new(StableBTreeMap::init(MEMORY.with_borrow(|m| m.get(LOANS))));

    /// (participant, loan id): every loan a principal borrows, lends or was asked to lend
    static LOAN_INDEX: RefCell<StableBTreeMap<(Principal, LoanId), (), Memory>> =
        RefCell::new(StableBTreeMap::init(MEMORY.with_borrow(|m| m.get(LOANS_BY_USER))));

    static INBOX_MAP: RefCell<StableBTreeMap<Principal, Inbox, Memory>> =
        RefCell::new(StableBTreeMap::init(MEMORY.with_borrow(|m| m.get(INBOXES))));
}

// ---- config ----

pub fn config() -> Config {
    CONFIG_CELL.with_borrow(|c| c.get().clone())
}

pub fn update_config(f: impl FnOnce(&mut Config)) {
    CONFIG_CELL.with_borrow_mut(|c| {
        let mut cfg = c.get().clone();
        f(&mut cfg);
        c.set(cfg);
    });
}

pub fn owner() -> Principal {
    config().owner
}

// ---- users ----

pub fn user(id: &Principal) -> Option<User> {
    USER_MAP.with_borrow(|m| m.get(id))
}

pub fn put_user(user: User) {
    USER_MAP.with_borrow_mut(|m| m.insert(user.id, user));
}

pub fn all_users() -> Vec<User> {
    USER_MAP.with_borrow(|m| m.values().collect())
}

// ---- loans ----

pub fn loan(id: LoanId) -> Option<Loan> {
    LOAN_MAP.with_borrow(|m| m.get(&id))
}

/// Insert or replace a loan and keep the participant index in step
pub fn put_loan(loan: Loan) {
    LOAN_INDEX.with_borrow_mut(|idx| {
        idx.insert((loan.borrower, loan.id), ());
        idx.insert((loan.lender, loan.id), ());
    });
    LOAN_MAP.with_borrow_mut(|m| m.insert(loan.id, loan));
}

pub fn next_loan_id() -> LoanId {
    let id = config().next_loan_id;
    update_config(|c| c.next_loan_id += 1);
    id
}

/// Loans the principal is a party to, newest first
pub fn loans_of(who: Principal) -> Vec<Loan> {
    let ids: Vec<LoanId> = LOAN_INDEX.with_borrow(|idx| {
        idx.range((who, 0)..=(who, LoanId::MAX)).map(|e| e.key().1).collect()
    });
    let mut loans: Vec<Loan> = ids.into_iter().filter_map(loan).collect();
    loans.sort_by(|a, b| b.id.cmp(&a.id));
    loans
}

pub fn all_loans() -> Vec<Loan> {
    LOAN_MAP.with_borrow(|m| m.values().collect())
}

// ---- notifications ----

pub fn inbox(who: &Principal) -> Vec<Notification> {
    INBOX_MAP.with_borrow(|m| m.get(who)).unwrap_or_default().0
}

pub fn put_inbox(who: Principal, items: Vec<Notification>) {
    INBOX_MAP.with_borrow_mut(|m| m.insert(who, Inbox(items)));
}

pub fn next_notification_id() -> u64 {
    let id = config().next_notification_id;
    update_config(|c| c.next_notification_id += 1);
    id
}
