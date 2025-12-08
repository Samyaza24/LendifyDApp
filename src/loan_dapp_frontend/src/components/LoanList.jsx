// components/LoanList.jsx
import React, { useEffect, useState } from "react";
import { getActor, getPrincipal } from "../services/actor";
import { Principal } from "@dfinity/principal";

export default function LoanList({ refreshFlag, onViewDetails }) {
  const [loans, setLoans] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filterStatus, setFilterStatus] = useState("all"); // "all", "active", "completed"
  const [filterRole, setFilterRole] = useState("all"); // "all", "borrower", "lender"
  const [profiles, setProfiles] = useState({}); // Store counterparty profiles by principal

  async function load() {
    setLoading(true);
    try {
      const actor = getActor();
      if (!actor) {
        console.log('❌ LoanList: No actor available');
        return;
      }
      const principalStr = getPrincipal();
      console.log('🔍 LoanList: Loading loans for principal:', principalStr);
      const principalObj = Principal.fromText(principalStr);
      const ids = await actor.listLoansFor(principalObj);
      console.log('📋 LoanList: Received loan IDs:', ids);
      const loansArr = [];
      const profilesMap = {};

      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const loanResult = await actor.getLoan(id);
        if (loanResult && loanResult.length > 0) {
          const loan = loanResult[0]; // Extract from Motoko optional array format
          loansArr.push(loan);

          // Fetch counterparty profile (borrower or lender, depending on who the user is)
          const counterpartyPrincipal = loan.borrower.toString() === principalStr
            ? loan.lender?.[0] // User is borrower, get lender name
            : loan.borrower;    // User is lender, get borrower name

          if (counterpartyPrincipal && !profilesMap[counterpartyPrincipal.toString()]) {
            try {
              const profileResult = await actor.getAccount(counterpartyPrincipal);
              if (profileResult && profileResult.length > 0) {
                const profile = profileResult[0];
                // Handle fullName as optional array from Motoko
                const fullNameVal = (profile.fullName && Array.isArray(profile.fullName) && profile.fullName.length > 0)
                  ? profile.fullName[0]
                  : (profile.fullName || "Anonymous");
                profilesMap[counterpartyPrincipal.toString()] = fullNameVal;
              }
            } catch (err) {
              profilesMap[counterpartyPrincipal.toString()] = "Anonymous";
            }
          }
        }
      }
      console.log('✅ LoanList: Successfully loaded', loansArr.length, 'loans');
      setLoans(loansArr);
      setProfiles(profilesMap);
    } catch (err) {
      console.error("❌ LoanList - Error loading loans:", err);
    }
    setLoading(false);
  }

  useEffect(() => { load(); }, [refreshFlag]);

  // Filter loans based on selected status and role
  const filteredLoans = loans.filter(loan => {
    const principalStr = getPrincipal();
    const isBorrower = loan.borrower.toString() === principalStr;

    // Role filter
    if (filterRole === "borrower" && !isBorrower) return false;
    if (filterRole === "lender" && isBorrower) return false;

    // Status filter
    const isPending = loan.status === "PENDING" || loan.status === "AWAITING_FUNDING";
    const isCompleted = loan.status === "COMPLETED" || loan.status === "REPAID" || loan.status === "CLOSED";
    const isIncomplete = loan.status === "INCOMPLETE";
    const isOverdue = loan.status === "OVERDUE";
    const isDefaulted = loan.status === "DEFAULTED";
    const isActive = !isPending && !isCompleted && !isIncomplete && !isOverdue && !isDefaulted;

    if (filterStatus === "all") return true;
    if (filterStatus === "pending") return isPending;
    if (filterStatus === "active") return isActive;
    if (filterStatus === "incomplete") return isIncomplete;
    if (filterStatus === "overdue") return isOverdue;
    if (filterStatus === "defaulted") return isDefaulted;
    if (filterStatus === "completed") return isCompleted;
    return true;
  });

  const formatCurrency = (amountInCents) => {
    const amount = Number(amountInCents) / 100;
    return `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatInterestRate = (rateInBasisPoints) => {
    const rate = Number(rateInBasisPoints) / 100;
    return `${rate.toFixed(2)}%`;
  };

  const formatCollateralType = (type) => {
    if (!type || type === "NONE") return "None";

    // Convert from BUSINESS_ASSET to "Business Asset"
    return type
      .split('_')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  };

  const getStatusColor = (status) => {
    switch (status?.toUpperCase()) {
      case 'ACTIVE':
      case 'FUNDED':
        return { bg: 'rgba(110, 231, 183, 0.2)', color: '#6ee7b7', border: '#6ee7b7', shadow: '0 0 20px rgba(110, 231, 183, 0.6)' };
      case 'PENDING':
      case 'AWAITING_FUNDING':
        return { bg: 'rgba(251, 191, 36, 0.2)', color: '#fbbf24', border: '#fbbf24', shadow: '0 0 20px rgba(251, 191, 36, 0.6)' };
      case 'INCOMPLETE':
      case 'OVERDUE':
        return { bg: 'rgba(251, 146, 60, 0.2)', color: '#fb923c', border: '#fb923c', shadow: '0 0 20px rgba(251, 146, 60, 0.6)' };
      case 'COMPLETED':
      case 'REPAID':
      case 'CLOSED':
        return { bg: 'rgba(96, 165, 250, 0.2)', color: '#60a5fa', border: '#60a5fa', shadow: '0 0 20px rgba(96, 165, 250, 0.6)' };
      case 'DEFAULTED':
        return { bg: 'rgba(239, 68, 68, 0.2)', color: '#ef4444', border: '#ef4444', shadow: '0 0 20px rgba(239, 68, 68, 0.6)' };
      default:
        return { bg: 'rgba(160, 174, 192, 0.15)', color: '#a0aec0', border: '#a0aec0', shadow: 'none' };
    }
  };

  return (
    <div style={{ padding: '20px' }}>
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '20px',
        gap: '12px'
      }}>
        <h3 style={{ fontSize: "1.3rem", margin: 0, color: 'white', fontWeight: '700' }}>
          My Loans ({filteredLoans.length})
        </h3>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          {/* Role Filter */}
          <select
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
            style={{
              fontSize: '0.9rem',
              padding: '8px 32px 8px 12px',
              borderRadius: '8px',
              border: '2px solid #4a5568',
              backgroundColor: '#1a202c',
              color: 'white',
              cursor: 'pointer',
              outline: 'none',
              transition: 'all 0.2s',
              appearance: 'none',
              backgroundImage: "url(\"data:image/svg+xml;charset=UTF-8,%3csvg width='14' height='8' viewBox='0 0 14 8' fill='none' xmlns='http://www.w3.org/2000/svg'%3e%3cpath d='M1 1l6 6 6-6' stroke='%23ffffff' stroke-width='2' stroke-linecap='round'/%3e%3c/svg%3e\")",
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'right 12px center'
            }}
            onMouseOver={(e) => e.target.style.borderColor = '#fbbf24'}
            onMouseOut={(e) => e.target.style.borderColor = '#4a5568'}
          >
            <option value="all">All Roles</option>
            <option value="borrower">🤝 As Borrower</option>
            <option value="lender">💰 As Lender</option>
          </select>

          {/* Status Filter */}
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            style={{
              fontSize: '0.9rem',
              padding: '8px 32px 8px 12px',
              borderRadius: '8px',
              border: '2px solid #4a5568',
              backgroundColor: '#1a202c',
              color: 'white',
              cursor: 'pointer',
              outline: 'none',
              transition: 'all 0.2s',
              appearance: 'none',
              backgroundImage: "url(\"data:image/svg+xml;charset=UTF-8,%3csvg width='14' height='8' viewBox='0 0 14 8' fill='none' xmlns='http://www.w3.org/2000/svg'%3e%3cpath d='M1 1l6 6 6-6' stroke='%23ffffff' stroke-width='2' stroke-linecap='round'/%3e%3c/svg%3e\")",
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'right 12px center'
            }}
            onMouseOver={(e) => e.target.style.borderColor = '#6ee7b7'}
            onMouseOut={(e) => e.target.style.borderColor = '#4a5568'}
          >
            <option value="all">All Status</option>
            <option value="pending">⏳ Pending</option>
            <option value="active">✅ Active</option>
            <option value="incomplete">⚠️ Incomplete</option>
            <option value="overdue">⏰ Overdue</option>
            <option value="defaulted">❌ Defaulted</option>
            <option value="completed">🎉 Completed</option>
          </select>
        </div>
      </div>

      {loading && (
        <div style={{
          textAlign: 'center',
          padding: '40px',
          color: '#a0aec0',
          fontSize: '1rem'
        }}>
          <div style={{ fontSize: '2rem', marginBottom: '12px' }}>⏳</div>
          Loading your loans...
        </div>
      )}

      {filteredLoans.length === 0 && !loading && (
        <div style={{
          textAlign: 'center',
          padding: '40px 20px',
          background: 'rgba(255,255,255,0.03)',
          borderRadius: '12px',
          border: '2px solid #4a5568'
        }}>
          <div style={{ fontSize: '2.5rem', marginBottom: '12px' }}>📭</div>
          <div style={{ fontSize: '1rem', color: '#a0aec0' }}>
            {loans.length === 0 ? "No loans yet" : `No ${filterStatus} loans`}
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '16px' }}>
        {filteredLoans.map((ln, index) => {
          const amount = ln.amount ? formatCurrency(ln.amount) : 'N/A';
          const statusColors = getStatusColor(ln.status);
          const interestRate = ln.interestRate ? formatInterestRate(ln.interestRate) : 'N/A';
          const duration = ln.duration ? `${ln.duration}d` : 'N/A';

          // Determine if user is borrower or lender
          const principalStr = getPrincipal();
          const isBorrower = ln.borrower.toString() === principalStr;
          const counterpartyPrincipal = isBorrower
            ? ln.lender?.[0]?.toString()
            : ln.borrower.toString();
          const counterpartyName = counterpartyPrincipal ? profiles[counterpartyPrincipal] || "Loading..." : "N/A";
          const roleLabel = isBorrower ? "Lender" : "Borrower";

          return (
            <div
              key={ln.id.toString()}
              onClick={() => {
                const currentHash = window.location.hash;
                const targetHash = `#/loan/${ln.id.toString()}`;

                if (currentHash === targetHash) {
                  window.location.hash = "";
                  if (onViewDetails) onViewDetails(null);
                } else {
                  if (onViewDetails) {
                    onViewDetails(ln.id.toString());
                  } else {
                    const event = new CustomEvent('switchToMyLoans', { detail: { loanId: ln.id.toString() } });
                    window.dispatchEvent(event);
                  }
                  window.location.hash = targetHash;
                }
              }}
              style={{
                background: isBorrower
                  ? 'linear-gradient(135deg, #1e3a5f 0%, #2d3748 100%)'
                  : 'linear-gradient(135deg, #3d2e1f 0%, #2d3748 100%)',
                border: '2px solid #4a5568',
                borderRadius: '12px',
                padding: '20px',
                transition: 'all 0.2s',
                cursor: 'pointer'
              }}
              onMouseOver={(e) => {
                e.currentTarget.style.transform = 'translateY(-4px)';
                e.currentTarget.style.borderColor = isBorrower ? '#6ee7b7' : '#fbbf24';
                e.currentTarget.style.boxShadow = isBorrower
                  ? '0 8px 20px rgba(110, 231, 183, 0.25)'
                  : '0 8px 20px rgba(251, 191, 36, 0.25)';
              }}
              onMouseOut={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.borderColor = '#4a5568';
                e.currentTarget.style.boxShadow = 'none';
              }}
            >

              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <div style={{
                  display: "inline-block",
                  padding: "6px 12px",
                  backgroundColor: statusColors.bg,
                  color: statusColors.color,
                  border: `2px solid ${statusColors.border}`,
                  borderRadius: 8,
                  fontSize: "0.75rem",
                  fontWeight: "700",
                  boxShadow: statusColors.shadow,
                  animation: statusColors.shadow !== 'none' ? 'pulse 2s ease-in-out infinite' : 'none'
                }}>
                  {ln.status?.toUpperCase() || 'UNKNOWN'}
                </div>
              </div>

              {/* Role Badge */}
              <div style={{
                marginBottom: '12px',
                padding: '10px 14px',
                background: isBorrower
                  ? 'linear-gradient(135deg, rgba(110, 231, 183, 0.2) 0%, rgba(110, 231, 183, 0.1) 100%)'
                  : 'linear-gradient(135deg, rgba(251, 191, 36, 0.2) 0%, rgba(251, 191, 36, 0.1) 100%)',
                borderRadius: '8px',
                border: isBorrower ? '2px solid rgba(110, 231, 183, 0.4)' : '2px solid rgba(251, 191, 36, 0.4)',
                textAlign: 'center'
              }}>
                <div style={{
                  fontSize: '0.95rem',
                  color: isBorrower ? '#6ee7b7' : '#fbbf24',
                  fontWeight: '700',
                  letterSpacing: '0.5px'
                }}>
                  {isBorrower ? ' YOUR LOAN REQUEST' : ' YOUR INVESTMENT'}
                </div>
              </div>


              {/* Counterparty Name */}
              <div style={{
                marginBottom: '16px',
                padding: '12px',
                background: 'rgba(110, 231, 183, 0.1)',
                borderRadius: '8px',
                border: '1px solid rgba(110, 231, 183, 0.3)'
              }}>
                <div style={{ fontSize: '0.7rem', color: '#a0aec0', marginBottom: '4px' }}>
                  {isBorrower ? '💼 LENDER' : '🤝 BORROWER'}
                </div>
                <div style={{ fontSize: '0.95rem', color: '#6ee7b7', fontWeight: '700' }}>
                  {counterpartyName}
                </div>
              </div>

              {/* Amount */}
              <div style={{ marginBottom: '16px' }}>
                <div style={{ fontSize: '0.75rem', color: '#a0aec0', marginBottom: '4px' }}>Loan Amount</div>
                <div style={{ fontSize: '1.8rem', fontWeight: 'bold', color: '#6ee7b7' }}>
                  {amount}
                </div>
              </div>

              {/* Quick Info Grid */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '12px',
                marginBottom: '16px'
              }}>
                <div style={{
                  background: 'rgba(251, 191, 36, 0.1)',
                  padding: '12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(251, 191, 36, 0.3)'
                }}>
                  <div style={{ fontSize: '0.7rem', color: '#a0aec0', marginBottom: '4px' }}>💰 INTEREST RATE</div>
                  <div style={{ fontSize: '0.95rem', color: '#fbbf24', fontWeight: '700' }}>{interestRate}</div>
                </div>
                <div style={{
                  background: 'rgba(96, 165, 250, 0.1)',
                  padding: '12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(96, 165, 250, 0.3)'
                }}>
                  <div style={{ fontSize: '0.7rem', color: '#a0aec0', marginBottom: '4px' }}>⏱️ DURATION</div>
                  <div style={{ fontSize: '0.95rem', color: '#60a5fa', fontWeight: '700' }}>
                    {ln.duration ? `${ln.duration} Days` : 'N/A'}
                  </div>
                </div>
                <div style={{
                  background: 'rgba(160, 174, 192, 0.1)',
                  padding: '12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(160, 174, 192, 0.3)'
                }}>
                  <div style={{ fontSize: '0.7rem', color: '#a0aec0', marginBottom: '4px' }}>🛡️ COLLATERAL</div>
                  <div style={{ fontSize: '0.85rem', color: 'white', fontWeight: '700' }}>
                    {formatCollateralType(ln.collateralType)}
                  </div>
                </div>
              </div>

              {/* View Details Hint */}
              <div style={{
                padding: '10px',
                background: 'rgba(110, 231, 183, 0.1)',
                borderRadius: '8px',
                textAlign: 'center',
                fontSize: '0.85rem',
                color: '#6ee7b7',
                fontWeight: '600'
              }}>
                Click to view details →
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
