// components/Admin.jsx
// Owner-only screen: review accounts and set the identity-verified flag, which
// raises a borrower's limit and lets them take unsecured loans. The canister
// enforces owner-only access; this screen is only shown to the owner.
import React, { useCallback, useEffect, useState } from "react";
import { getActor } from "../services/actor";
import { friendlyError } from "../utils/errors";
import Toast from "./Toast";

export default function Admin() {
  const [users, setUsers] = useState(null);
  const [busy, setBusy] = useState(null);
  const [toast, setToast] = useState(null);
  const [filter, setFilter] = useState("");

  const load = useCallback(async () => {
    try {
      const list = await getActor().listUsersForAdmin();
      setUsers([...list].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
    } catch (err) {
      setToast({ type: "error", message: friendlyError(err, "Could not load users.") });
      setUsers([]);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const toggle = async (user) => {
    const id = user.id.toString();
    setBusy(id);
    try {
      const next = !user.identityVerified;
      const ok = await getActor().setIdentityVerified(user.id, next);
      if (!ok) throw new Error("The canister refused the change. Are you still the owner?");
      setToast({ type: "success", message: next ? "User verified." : "Verification removed." });
      await load();
    } catch (err) {
      setToast({ type: "error", message: friendlyError(err, "Could not update the user.") });
    } finally {
      setBusy(null);
    }
  };

  const needle = filter.trim().toLowerCase();
  const shown = (users || []).filter(
    (u) => !needle || u.name.toLowerCase().includes(needle) || u.id.toString().toLowerCase().includes(needle)
  );

  return (
    <div className="card">
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <h2 style={{ marginTop: 0 }}>🛡️ Administration</h2>
      <p className="small">
        Verify a user after you have checked their identity outside the app. Verified users can borrow more and
        take unsecured loans. Everyone else stays on the ₱5,000 secured-only limit.
      </p>

      <input
        className="input"
        placeholder="Search by name or principal"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        style={{ marginBottom: 16, width: '100%', boxSizing: 'border-box' }}
      />

      {users === null ? (
        <div className="small">Loading users…</div>
      ) : shown.length === 0 ? (
        <div className="small">No users found.</div>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {shown.map((u) => {
            const id = u.id.toString();
            return (
              <div
                key={id}
                className="loan-item"
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>
                    {u.name} {u.identityVerified && <span style={{ color: "#6ee7b7" }}>✓ Verified</span>}
                  </div>
                  <code className="small" style={{ wordBreak: "break-all" }}>{id}</code>
                  <div className="small">Credit score {u.creditScore.toString()}</div>
                </div>
                <button
                  className={u.identityVerified ? "button secondary" : "button"}
                  disabled={busy === id}
                  onClick={() => toggle(u)}
                >
                  {busy === id ? "Saving…" : u.identityVerified ? "Remove verification" : "Verify identity"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
