// App.jsx
import React, { useEffect, useState } from "react";
import { initActor, logout, getPrincipal, getActor, isSessionValid, SESSION_EXPIRED_EVENT } from "./services/actor";
import AuthScreen from "./components/AuthScreen";
import CreateLoan from "./components/CreateLoan";
import LoanList from "./components/LoanList";
import LoanDetail from "./components/LoanDetail";
import LoanRequests from "./components/LoanRequests";
import Profile from "./components/Profile";
import Admin from "./components/Admin";
import NotificationBell from "./components/NotificationBell";
import Toast from "./components/Toast";

function App() {
  const [authReady, setAuthReady] = useState(false);
  const [principal, setPrincipal] = useState(null);
  const [isOwner, setIsOwner] = useState(false);
  const [refreshFlag, setRefreshFlag] = useState(0);
  const [routeLoanId, setRouteLoanId] = useState(null);
  const [currentTab, setCurrentTab] = useState("borrow"); // "borrow", "lend", "myloans", "profile"
  const [newRequestsCount, setNewRequestsCount] = useState(0);
  const [needsSignatureCount, setNeedsSignatureCount] = useState(0);
  const [toast, setToast] = useState(null);

  // Back to the login screen (idle timeout, expired delegation, or logout)
  const endSession = (message) => {
    setAuthReady(false);
    setPrincipal(null);
    setIsOwner(false);
    setCurrentTab("borrow");
    setRouteLoanId(null);
    if (message) setToast({ type: 'info', message });
  };

  // Load notification counts. The canister only returns loans the caller is party to.
  const loadNotificationCounts = async () => {
    try {
      const actor = getActor();
      const loans = await actor.listAllLoans();
      const myPrincipal = getPrincipal();

      // Count new loan requests (pending loans targeted at ME)
      const newRequests = loans.filter(loan => {
        if (loan.status !== 'PENDING') return false;
        // Check if targetLender matches my principal (Principal, not Opt)
        const target = (loan.targetLender && typeof loan.targetLender.toString === 'function')
          ? loan.targetLender.toString()
          : null;
        if (!target) return false;
        // Do not count requests I created as borrower
        if (loan.borrower && typeof loan.borrower.toString === 'function' && loan.borrower.toString() === myPrincipal) return false;
        return target === myPrincipal;
      }).length;

      // Count loans that need my signature (funded but not fully signed)
      const needsSignature = loans.filter(loan => {
        if (loan.status !== 'FUNDED') return false;

        const myPrincipalStr = myPrincipal;
        const isBorrower = loan.borrower.toString() === myPrincipalStr;
        const isLender = loan.lender && loan.lender[0] && loan.lender[0].toString() === myPrincipalStr;

        // Check if borrower or lender hasn't signed yet
        const borrowerSigned = loan.signatures && loan.signatures.some(sig =>
          sig.signer.toString() === loan.borrower.toString()
        );
        const lenderSigned = loan.lender && loan.lender[0] && loan.signatures && loan.signatures.some(sig =>
          sig.signer.toString() === loan.lender[0].toString()
        );

        if (isBorrower && !borrowerSigned) return true;
        if (isLender && !lenderSigned) return true;

        return false;
      }).length;

      setNewRequestsCount(newRequests);
      setNeedsSignatureCount(needsSignature);
    } catch (error) {
      // Counts are a convenience; keep the last values on a failed refresh
    }
  };

  // The owner (whoever installed the canister) gets the Admin tab
  const checkOwner = async () => {
    try {
      const owner = await getActor().getOwner();
      setIsOwner(owner.toString() === getPrincipal());
    } catch {
      setIsOwner(false);
    }
  };

  useEffect(() => {
    (async () => {
      let res;
      try {
        res = await initActor();
      } catch (err) {
        res = { authenticated: false };
      }
      if (res.authenticated) {
        setAuthReady(true);
        setPrincipal(res.principal || getPrincipal());
      } else {
        setAuthReady(false);
      }

      // Set route from hash
      const onHash = () => {
        if (window.location.hash.startsWith("#/loan/")) {
          const loanId = window.location.hash.split("/")[2];
          setRouteLoanId(loanId);
          setCurrentTab("myloans"); // Auto-switch to My Loans tab
        } else {
          setRouteLoanId(null);
        }
      };

      // Listen for custom navigation event
      const onSwitchToMyLoans = (event) => {
        setCurrentTab("myloans");
        setRouteLoanId(event.detail.loanId);
      };

      window.addEventListener("hashchange", onHash);
      window.addEventListener("switchToMyLoans", onSwitchToMyLoans);
      onHash();
      return () => {
        window.removeEventListener("hashchange", onHash);
        window.removeEventListener("switchToMyLoans", onSwitchToMyLoans);
      };
    })();
  }, []);

  // Sign out on idle timeout and when the login delegation runs out
  useEffect(() => {
    if (!authReady) return;
    const onExpired = () => endSession('You were signed out after a period of inactivity.');
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    const timer = setInterval(() => {
      if (!isSessionValid()) {
        logout().finally(() => endSession('Your session expired. Please sign in again.'));
      }
    }, 60000);
    checkOwner();
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
      clearInterval(timer);
    };
  }, [authReady]);

  // Poll for notification counts every 30 seconds
  useEffect(() => {
    let isMounted = true;

    const loadCounts = async () => {
      if (!isMounted) return;
      await loadNotificationCounts();
    };

    if (authReady) {
      loadCounts();
      const interval = setInterval(loadCounts, 30000); // 30 seconds
      return () => {
        isMounted = false;
        clearInterval(interval);
      };
    }
  }, [authReady, refreshFlag]);

  const onCreated = () => setRefreshFlag(f => f + 1);
  const onAction = () => setRefreshFlag(f => f + 1);
  const onLoanFunded = () => {
    setRefreshFlag(f => f + 1);
    setToast({ type: 'success', message: 'Loan funded! Both parties must sign to activate.' });
    setTimeout(() => setToast(null), 6000);
  };

  // Show auth screen when not authenticated
  if (!authReady) {
    return (
      <>
        {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
        <AuthScreen onLogin={(res) => {
          setAuthReady(true);
          setPrincipal(res?.principal || getPrincipal());
        }} />
      </>
    );
  }

  // Main app when authenticated
  return (
    <div className="container">
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
      <div className="header">
        <div className="brand">
          <div className="logo" />
          <div>
            <div className="title">Lendify</div>
            <div className="small">Decentralized lending on Internet Computer</div>
          </div>
        </div>

        <div className="controls">
          <div className="small" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            Signed-in: <code style={{ color: "#9be7d9" }}>{principal?.slice(0, 15)}...</code>
            <button
              onClick={() => {
                navigator.clipboard.writeText(principal);
                // Show temporary notification
                const btn = document.getElementById('copy-principal-btn');
                const originalText = btn.textContent;
                btn.textContent = '✓';
                btn.style.color = '#6ee7b7';
                setTimeout(() => {
                  btn.textContent = originalText;
                  btn.style.color = '';
                }, 1500);
              }}
              id="copy-principal-btn"
              title="Copy Principal ID"
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                fontSize: '16px',
                padding: '2px 6px',
                color: '#9be7d9',
                transition: 'all 0.2s ease'
              }}
            >
              📋
            </button>
          </div>
          <NotificationBell refreshFlag={refreshFlag} />
          <button className="button secondary" onClick={async () => {
            await logout();
            endSession();
          }}>Logout</button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div style={{
        display: "flex",
        gap: 8,
        marginBottom: 20,
        borderBottom: "1px solid #e5e7eb",
        paddingBottom: 0
      }}>
        <button
          className={`tab-button ${currentTab === "borrow" ? "active" : ""}`}
          onClick={() => setCurrentTab("borrow")}
        >
          🏦 Request Loan
        </button>
        <button
          className={`tab-button ${currentTab === "lend" ? "active" : ""}`}
          onClick={() => setCurrentTab("lend")}
          style={{ position: 'relative' }}
        >
          💰 Lend & Earn
          {newRequestsCount > 0 && (
            <span className="notification-badge">{newRequestsCount}</span>
          )}
        </button>
        <button
          className={`tab-button ${currentTab === "myloans" ? "active" : ""}`}
          onClick={() => {
            setCurrentTab("myloans");
            setRouteLoanId(null); // Clear loan detail when switching to My Loans tab
            window.location.hash = ""; // Clear hash
          }}
          style={{ position: 'relative' }}
        >
          📋 My Loans
          {needsSignatureCount > 0 && (
            <span className="notification-badge">{needsSignatureCount}</span>
          )}
        </button>
        <button
          className={`tab-button ${currentTab === "profile" ? "active" : ""}`}
          onClick={() => setCurrentTab("profile")}
        >
          👤 Profile
        </button>
        {isOwner && (
          <button
            className={`tab-button ${currentTab === "admin" ? "active" : ""}`}
            onClick={() => setCurrentTab("admin")}
          >
            🛡️ Admin
          </button>
        )}
      </div>

      {/* Tab Content */}
      {currentTab === "borrow" && (
        <CreateLoan onCreated={onCreated} />
      )}

      {currentTab === "lend" && (
        <LoanRequests onLoanFunded={onLoanFunded} />
      )}

      {currentTab === "myloans" && (
        <div>
          {!routeLoanId ? (
            <LoanList
              refreshFlag={refreshFlag}
              onViewDetails={(loanId) => {
                setRouteLoanId(loanId);
              }}
            />
          ) : (
            <LoanDetail
              loanId={routeLoanId}
              onAction={onAction}
              onBack={() => {
                setRouteLoanId(null);
                window.location.hash = "";
              }}
            />
          )}
        </div>
      )}

      {currentTab === "profile" && (
        <Profile refreshFlag={refreshFlag} />
      )}

      {currentTab === "admin" && isOwner && <Admin />}

      <div className="footer small">
        <span>© 2025 All Rights Reserved. Lendify keeps the record of your loan agreements; payments happen outside the app.</span>
      </div>
    </div>
  );
}

export default App;
