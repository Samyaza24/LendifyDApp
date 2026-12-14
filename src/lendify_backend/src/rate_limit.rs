//! Fixed-window rate limits per (principal, bucket). Kept on the heap: windows are
//! short, so losing them on an upgrade only gives callers a fresh window.

use std::cell::RefCell;
use std::collections::HashMap;

use candid::Principal;

use crate::types::{Error, Result, Timestamp};

const HOUR: u64 = 3_600_000_000_000;
/// Drop stale windows once the table grows past this
const EVICT_AT: usize = 5_000;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Bucket {
    /// New loan requests
    Request,
    /// Logged repayments
    Repayment,
    /// Everything else that changes a loan or profile
    Action,
}

impl Bucket {
    fn max_per_hour(self) -> u32 {
        match self {
            Bucket::Request => 10,
            Bucket::Repayment => 50,
            Bucket::Action => 60,
        }
    }
}

thread_local! {
    static WINDOWS: RefCell<HashMap<(Principal, Bucket), (Timestamp, u32)>> = RefCell::default();
}

pub fn check(who: Principal, bucket: Bucket, now: Timestamp) -> Result<()> {
    WINDOWS.with_borrow_mut(|w| {
        if w.len() > EVICT_AT {
            w.retain(|_, (start, _)| now.saturating_sub(*start) < HOUR);
        }
        let entry = w.entry((who, bucket)).or_insert((now, 0));
        if now.saturating_sub(entry.0) >= HOUR {
            *entry = (now, 0);
        }
        if entry.1 >= bucket.max_per_hour() {
            return Err(Error::RateLimited);
        }
        entry.1 += 1;
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_resets_after_an_hour() {
        let who = Principal::from_slice(&[4; 29]);
        for _ in 0..10 {
            check(who, Bucket::Request, 0).unwrap();
        }
        assert_eq!(check(who, Bucket::Request, HOUR - 1), Err(Error::RateLimited));
        // other buckets are independent
        check(who, Bucket::Action, 0).unwrap();
        check(who, Bucket::Request, HOUR).unwrap();
    }
}
