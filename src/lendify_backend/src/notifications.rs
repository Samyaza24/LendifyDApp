//! Per-user inbox, newest first, capped so it cannot grow without bound.

use candid::Principal;

use crate::state;
use crate::types::{LoanId, Notification, NotificationKind, Timestamp};
use crate::validation::MAX_NOTIFICATIONS_PER_USER;

pub fn push(to: Principal, kind: NotificationKind, loan_id: Option<LoanId>, title: &str, message: String, now: Timestamp) {
    let mut items = state::inbox(&to);
    items.insert(0, Notification {
        id: state::next_notification_id(),
        at: now,
        kind,
        loan_id,
        title: title.to_string(),
        message,
        read: false,
    });
    items.truncate(MAX_NOTIFICATIONS_PER_USER);
    state::put_inbox(to, items);
}

pub fn unread_count(who: &Principal) -> u32 {
    state::inbox(who).iter().filter(|n| !n.read).count() as u32
}

/// Marks one notification (or all, with `None`) as read
pub fn mark_read(who: Principal, id: Option<u64>) {
    let mut items = state::inbox(&who);
    let mut changed = false;
    for n in items.iter_mut().filter(|n| !n.read && id.is_none_or(|id| n.id == id)) {
        n.read = true;
        changed = true;
    }
    if changed {
        state::put_inbox(who, items);
    }
}
