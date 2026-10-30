// components/NotificationBell.jsx
// Bell with an unread count and a dropdown, backed by the canister's notification API.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { getActor } from "../services/actor";

const POLL_MS = 30000;

function timeAgo(nanos) {
  const ms = Date.now() - Number(nanos / 1_000_000n);
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function NotificationBell({ refreshFlag = 0 }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const rootRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const list = await getActor().getNotifications();
      // newest first
      setItems([...list].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
    } catch {
      // The bell is a convenience; a failed refresh must not disturb the page
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, POLL_MS);
    return () => clearInterval(interval);
  }, [load, refreshFlag]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const unread = items.filter((n) => !n.isRead).length;

  const openItem = async (n) => {
    setOpen(false);
    if (!n.isRead) {
      try {
        await getActor().markNotificationAsRead(n.id);
      } catch { /* ignore */ }
      load();
    }
    if (n.relatedLoanId && n.relatedLoanId.length > 0) {
      window.location.hash = `#/loan/${n.relatedLoanId[0].toString()}`;
    }
  };

  const markAll = async () => {
    try {
      await getActor().markAllNotificationsAsRead();
    } catch { /* ignore */ }
    load();
  };

  return (
    <div ref={rootRef} style={{ position: "relative" }}>
      <button
        className="button secondary"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
        style={{ position: "relative", padding: "6px 12px" }}
      >
        🔔
        {unread > 0 && <span className="notification-badge">{unread > 99 ? "99+" : unread}</span>}
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            right: 0,
            top: "calc(100% + 8px)",
            width: "min(360px, 92vw)",
            maxHeight: "420px",
            overflowY: "auto",
            background: "#0b1220",
            border: "1px solid #1f2a44",
            borderRadius: "12px",
            boxShadow: "0 12px 40px rgba(0,0,0,0.45)",
            zIndex: 1000,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", borderBottom: "1px solid #1f2a44" }}>
            <strong>Notifications</strong>
            {unread > 0 && (
              <button onClick={markAll} style={{ background: "none", border: "none", color: "#6ee7b7", cursor: "pointer", fontSize: "0.85em" }}>
                Mark all read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <div className="small" style={{ padding: "20px 16px", textAlign: "center" }}>You're all caught up.</div>
          ) : (
            items.map((n) => (
              <button
                key={n.id}
                onClick={() => openItem(n)}
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  padding: "12px 16px",
                  background: n.isRead ? "transparent" : "rgba(110, 231, 183, 0.08)",
                  border: "none",
                  borderBottom: "1px solid #1f2a44",
                  color: "inherit",
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                  <strong style={{ fontSize: "0.95em" }}>{n.title}</strong>
                  <span className="small">{timeAgo(n.createdAt)}</span>
                </div>
                <div className="small" style={{ marginTop: "4px", lineHeight: 1.4 }}>{n.message}</div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
