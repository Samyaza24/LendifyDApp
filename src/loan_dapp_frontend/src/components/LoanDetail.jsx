// components/LoanDetail.jsx
import React, { useEffect, useState } from "react";
import { getActor, getPrincipal } from "../services/actor";
import { sha256Hex } from "../utils/hash";
import SmartContractStatus from "./SmartContractStatus";
import Toast from "./Toast";
import ConfirmModal from "./ConfirmModal";
import RepaymentLogger from "./RepaymentLogger";

export default function LoanDetail({ loanId, onAction, onBack }) {
  const [loan, setLoan] = useState(null);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showEventHistory, setShowEventHistory] = useState(false);
  const [expandedEventId, setExpandedEventId] = useState(null);
  const [toast, setToast] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null);
  const [borrowerProfile, setBorrowerProfile] = useState(null);
  const [repaymentLogs, setRepaymentLogs] = useState([]);
  const [loadingRepayments, setLoadingRepayments] = useState(false);
  const [imageModal, setImageModal] = useState(null);

  async function loadRepaymentLogs() {
    if (!loanId) return;

    setLoadingRepayments(true);
    try {
      const actor = getActor();
      if (!actor) return;

      const logs = await actor.getLoanRepaymentLogs(BigInt(Number(loanId)));
      console.log('Repayment logs loaded:', logs);
      setRepaymentLogs(logs || []);
    } catch (err) {
      console.error('Error loading repayment logs:', err);
      // Don't show error toast - just log it
    } finally {
      setLoadingRepayments(false);
    }
  }

  async function load() {
    console.log('LoanDetail: Loading loan with ID:', loanId);
    setLoading(true);
    setError(null);

    try {
      // Load from actor
      const actor = getActor();
      if (!actor) {
        setError('Actor not available');
        return;
      }
      const loanResult = await actor.getLoan(BigInt(Number(loanId)));
      console.log('Got loan result:', loanResult);

      // Handle Motoko optional - it returns [] for None or [value] for Some
      if (Array.isArray(loanResult) && loanResult.length > 0) {
        const loadedLoan = loanResult[0];
        setLoan(loadedLoan);
        console.log('Loan loaded:', loadedLoan);

        // Fetch borrower profile
        try {
          const borrowerPrincipal = Array.isArray(loadedLoan.borrower) && loadedLoan.borrower.length > 0
            ? loadedLoan.borrower[0]
            : loadedLoan.borrower;

          if (borrowerPrincipal) {
            const profileResult = await actor.getAccount(borrowerPrincipal);
            console.log('Borrower profile result:', profileResult);

            if (Array.isArray(profileResult) && profileResult.length > 0) {
              setBorrowerProfile(profileResult[0]);
              console.log('Borrower profile loaded:', profileResult[0]);
            }
          }
        } catch (profileErr) {
          console.error('Error loading borrower profile:', profileErr);
          // Don't set error - profile is optional
        }

        // Load repayment logs
        await loadRepaymentLogs();
      } else {
        setError('Loan not found');
        console.error('Loan not found for ID:', loanId);
      }
    } catch (err) {
      console.error('Error loading loan:', err);
      setError(err.message || 'Failed to load loan');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (loanId) load(); }, [loanId]);

  // Poll for updates when waiting for signatures
  useEffect(() => {
    if (!loan || !loanId) return;

    // If loan is funded but not fully signed, poll every 3 seconds
    const needsPolling = loan.status === "funded" && (!loan.borrower_signed || !loan.lender_signed);

    if (needsPolling) {
      const pollInterval = setInterval(() => {
        load();
      }, 3000); // Poll every 3 seconds

      return () => clearInterval(pollInterval);
    }
  }, [loan, loanId]);

  const handleSignClick = async () => {
    const userPrincipalText = getPrincipal(); // getPrincipal() returns string, not Principal object

    // Check if user is lender or borrower
    const lenderPrincipal = loan.lender && loan.lender.length > 0 ? loan.lender[0].toString() : "";
    const borrowerPrincipal = loan.borrower.toString();

    const isLender = !loan.lender_signed && userPrincipalText === lenderPrincipal;
    const isBorrower = !loan.borrower_signed && userPrincipalText === borrowerPrincipal;

    if (!isLender && !isBorrower) {
      setToast({ type: "error", message: "You are not authorized to sign this loan" });
      return;
    }

    const role = isLender ? "Lender" : "Borrower";
    setConfirmModal({
      message: `Are you sure you want to sign this loan as ${role}?`,
      onConfirm: handleSign,
    });
  };

  const handleSign = async () => {
    setConfirmModal(null);
    try {
      const actor = await getActor();

      // Generate signature text and hash
      const userPrincipal = getPrincipal();
      const sigText = `I agree to the terms of loan #${loanId}`;
      const payload = JSON.stringify({ loanId, sigText, signer: userPrincipal, ts: Date.now() });
      const sigHash = await sha256Hex(payload);

      const success = await actor.signLoan(BigInt(loanId), sigText, sigHash);

      if (success) {
        setToast({ type: "success", message: "Loan signed successfully!" });
        // Reload the loan data immediately to update the UI
        await load();
        // Call onAction callback to refresh parent components
        if (onAction) onAction();
      } else {
        setToast({ type: "error", message: "Failed to sign loan" });
      }
    } catch (err) {
      console.error("Error signing loan:", err);
      setToast({ type: "error", message: "Failed to sign loan" });
    }
  };

  // Handle loading and error states
  if (loading) {
    return (
      <div style={{
        marginTop: 16,
        background: '#2d3748',
        borderRadius: 16,
        padding: 60,
        textAlign: 'center'
      }}>
        <div style={{ fontSize: '3rem', marginBottom: '16px' }}>⏳</div>
        <h3 style={{ color: 'white', fontSize: '1.5rem', marginBottom: '8px' }}>Loading Loan Details...</h3>
        <p style={{ color: '#a0aec0', fontSize: '1rem' }}>Loading loan #{loanId}...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{
        marginTop: 16,
        background: '#2d3748',
        borderRadius: 16,
        padding: 40,
        textAlign: 'center',
        border: '2px solid #f87171'
      }}>
        <div style={{ fontSize: '3rem', marginBottom: '16px' }}>⚠️</div>
        <h3 style={{ color: '#f87171', fontSize: '1.5rem', marginBottom: '12px' }}>Error Loading Loan</h3>
        <p style={{ color: '#a0aec0', fontSize: '1rem', marginBottom: '8px' }}>Error: {error}</p>
        <p style={{ color: '#718096', fontSize: '0.9rem', marginBottom: '24px' }}>Loan ID: {loanId}</p>
        <button
          onClick={() => load()}
          style={{
            padding: '14px 28px',
            borderRadius: '10px',
            border: 'none',
            background: 'linear-gradient(45deg, #6ee7b7, #10b981)',
            color: '#04201a',
            fontSize: '1rem',
            fontWeight: '700',
            cursor: 'pointer',
            transition: 'all 0.2s',
            boxShadow: '0 4px 12px rgba(110, 231, 183, 0.3)'
          }}
          onMouseOver={(e) => {
            e.target.style.transform = 'translateY(-2px)';
            e.target.style.boxShadow = '0 6px 16px rgba(110, 231, 183, 0.4)';
          }}
          onMouseOut={(e) => {
            e.target.style.transform = 'translateY(0)';
            e.target.style.boxShadow = '0 4px 12px rgba(110, 231, 183, 0.3)';
          }}
        >
          🔄 Retry
        </button>
      </div>
    );
  }

  if (!loan) {
    return (
      <div style={{
        marginTop: 16,
        background: '#2d3748',
        borderRadius: 16,
        padding: 40,
        textAlign: 'center',
        border: '2px solid #fbbf24'
      }}>
        <div style={{ fontSize: '3rem', marginBottom: '16px' }}>🔍</div>
        <h3 style={{ color: 'white', fontSize: '1.5rem', marginBottom: '12px' }}>Loan Not Found</h3>
        <p style={{ color: '#a0aec0', fontSize: '1rem', marginBottom: '24px' }}>Could not find loan with ID: {loanId}</p>
        <button
          onClick={() => load()}
          style={{
            padding: '14px 28px',
            borderRadius: '10px',
            border: 'none',
            background: 'linear-gradient(45deg, #6ee7b7, #10b981)',
            color: '#04201a',
            fontSize: '1rem',
            fontWeight: '700',
            cursor: 'pointer',
            transition: 'all 0.2s',
            boxShadow: '0 4px 12px rgba(110, 231, 183, 0.3)'
          }}
          onMouseOver={(e) => {
            e.target.style.transform = 'translateY(-2px)';
            e.target.style.boxShadow = '0 6px 16px rgba(110, 231, 183, 0.4)';
          }}
          onMouseOut={(e) => {
            e.target.style.transform = 'translateY(0)';
            e.target.style.boxShadow = '0 4px 12px rgba(110, 231, 183, 0.3)';
          }}
        >
          🔄 Retry
        </button>
      </div>
    );
  }

  // Check signing status - handle missing properties safely
  const currentUser = getPrincipal();
  const signatures = loan.signatures || [];

  // Handle lender field - could be array or direct principal
  let lender = null;
  if (Array.isArray(loan.lender)) {
    lender = loan.lender.length > 0 ? loan.lender[0] : null;
  } else {
    lender = loan.lender;
  }

  // Check if loan is completed/closed
  const loanStatus = loan.status?.toUpperCase() || '';
  const isLoanCompleted = loanStatus === 'COMPLETED' || loanStatus === 'REPAID' || loanStatus === 'CLOSED';

  // Handle borrower field - could also be array or direct principal
  let borrower = null;
  if (Array.isArray(loan.borrower)) {
    borrower = loan.borrower.length > 0 ? loan.borrower[0] : null;
  } else {
    borrower = loan.borrower;
  }

  console.log('LoanDetail Role Debug:', {
    currentUser,
    lender: lender ? lender.toString() : 'null',
    borrower: borrower ? borrower.toString() : 'null',
    lenderType: typeof lender,
    borrowerType: typeof borrower,
    lenderArray: Array.isArray(loan.lender),
    borrowerArray: Array.isArray(loan.borrower),
    rawLender: loan.lender,
    rawBorrower: loan.borrower
  });

  const lenderSigned = signatures.some(sig => sig.signer.toString() === (lender ? lender.toString() : ''));
  const borrowerSigned = signatures.some(sig => sig.signer.toString() === (borrower ? borrower.toString() : ''));
  const currentUserSigned = signatures.some(sig => sig.signer.toString() === currentUser);
  const isLender = currentUser === (lender ? lender.toString() : '');
  const isBorrower = currentUser === (borrower ? borrower.toString() : '');
  const canSign = (isLender || isBorrower) && !currentUserSigned;

  console.log('LoanDetail Role Result:', {
    isLender,
    isBorrower,
    lenderSigned,
    borrowerSigned,
    canSign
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

  return (
    <>
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
      {confirmModal && (
        <ConfirmModal
          message={confirmModal.message}
          onConfirm={confirmModal.onConfirm}
          onCancel={() => setConfirmModal(null)}
        />
      )}
      <div style={{
        background: '#2d3748',
        borderRadius: 16,
        padding: 32,
        marginTop: 16
      }}>
        {/* Header */}
        <div style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 24,
          flexWrap: 'wrap',
          gap: '16px'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, color: "white", fontSize: '1.75rem', fontWeight: '700' }}>
                Loan Details
              </h3>
            </div>
            <div style={{
              display: "inline-block",
              padding: "8px 16px",
              backgroundColor: (() => {
                const status = loan.status?.toUpperCase();
                if (status === 'ACTIVE' || status === 'FUNDED') return 'rgba(110, 231, 183, 0.2)';
                if (status === 'COMPLETED' || status === 'REPAID' || status === 'CLOSED') return 'rgba(96, 165, 250, 0.2)';
                return 'rgba(251, 191, 36, 0.2)';
              })(),
              color: (() => {
                const status = loan.status?.toUpperCase();
                if (status === 'ACTIVE' || status === 'FUNDED') return '#6ee7b7';
                if (status === 'COMPLETED' || status === 'REPAID' || status === 'CLOSED') return '#60a5fa';
                return '#fbbf24';
              })(),
              border: `2px solid ${(() => {
                const status = loan.status?.toUpperCase();
                if (status === 'ACTIVE' || status === 'FUNDED') return '#6ee7b7';
                if (status === 'COMPLETED' || status === 'REPAID' || status === 'CLOSED') return '#60a5fa';
                return '#fbbf24';
              })()}`,
              borderRadius: 8,
              fontSize: "0.9em",
              fontWeight: "700",
              boxShadow: (() => {
                const status = loan.status?.toUpperCase();
                if (status === 'ACTIVE' || status === 'FUNDED') return '0 0 20px rgba(110, 231, 183, 0.6)';
                if (status === 'COMPLETED' || status === 'REPAID' || status === 'CLOSED') return '0 0 20px rgba(96, 165, 250, 0.6)';
                return '0 0 20px rgba(251, 191, 36, 0.6)';
              })(),
              animation: 'pulse 2s ease-in-out infinite'
            }}>
              {loan.status?.toUpperCase() || 'PENDING'}
            </div>
          </div>
          <button
            onClick={() => {
              if (onBack) {
                onBack();
              } else {
                window.location.hash = "";
                window.history.back();
              }
            }}
            style={{
              fontSize: "1rem",
              padding: "12px 24px",
              borderRadius: '10px',
              border: 'none',
              background: '#4a5568',
              color: 'white',
              fontWeight: '600',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
            onMouseOver={(e) => {
              e.target.style.background = '#718096';
              e.target.style.transform = 'translateY(-2px)';
            }}
            onMouseOut={(e) => {
              e.target.style.background = '#4a5568';
              e.target.style.transform = 'translateY(0)';
            }}
          >
            ← Back to My Loans
          </button>
        </div>

        {/* Loan Details */}
        <div style={{
          padding: 24,
          background: "linear-gradient(135deg, #1e3a5f 0%, #2d3748 100%)",
          border: "2px solid #4a5568",
          borderRadius: 12,
          marginBottom: 24
        }}>
          {/* First row - 3 columns */}
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 16,
            marginBottom: 16
          }}>
            <div style={{ background: 'rgba(110, 231, 183, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #6ee7b7' }}>
              <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                💵 LOAN AMOUNT
              </div>
              <div style={{ fontSize: "1.4em", fontWeight: "bold", color: "#6ee7b7" }}>
                {formatCurrency(loan.amount)}
              </div>
            </div>
            <div style={{ background: 'rgba(251, 191, 36, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #fbbf24' }}>
              <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                📊 INTEREST RATE
              </div>
              <div style={{ fontSize: "1.3em", fontWeight: "600", color: "#fbbf24" }}>
                {formatInterestRate(loan.interestRate)} APR
              </div>
            </div>
            <div style={{ background: 'rgba(96, 165, 250, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #60a5fa' }}>
              <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                ⏱️ DURATION
              </div>
              <div style={{ fontSize: "1.3em", fontWeight: "600", color: "#60a5fa" }}>
                Days
              </div>
            </div>
          </div>

          {/* Second row - Collateral full width */}
          <div style={{ background: 'rgba(160, 174, 192, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #718096' }}>
            <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
              🛡️ COLLATERAL
            </div>
            <div style={{ fontSize: "1.1em", fontWeight: "600", color: "white" }}>
              {loan.collateralType === "NONE" ? "None" : `${formatCollateralType(loan.collateralType)} (${formatCurrency(loan.collateralAmount)})`}
            </div>
          </div>
        </div>

        {/* Parties Info */}
        <div style={{
          padding: 24,
          background: "linear-gradient(135deg, rgba(96, 165, 250, 0.15) 0%, rgba(59, 130, 246, 0.1) 100%)",
          border: "2px solid #60a5fa",
          borderRadius: 12,
          marginBottom: 24
        }}>
          <h4 style={{ color: "#60a5fa", marginTop: 0, marginBottom: 16, fontSize: '1.1rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
            Loan Parties
          </h4>
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 6 }}>
              👤 BORROWER
            </div>
            <div style={{
              fontSize: "0.9em",
              color: "white",
              fontFamily: "monospace",
              wordBreak: "break-all",
              background: 'rgba(255,255,255,0.05)',
              padding: '12px',
              borderRadius: '8px',
              border: '1px solid #4a5568'
            }}>
              {borrower ? borrower.toString() : 'Not assigned'}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 6 }}>
              🤝 LENDER
            </div>
            <div style={{
              fontSize: "0.9em",
              color: "white",
              fontFamily: "monospace",
              wordBreak: "break-all",
              background: 'rgba(255,255,255,0.05)',
              padding: '12px',
              borderRadius: '8px',
              border: '1px solid #4a5568'
            }}>
              {lender ? lender.toString() : 'Not assigned'}
            </div>
          </div>
        </div>

        {/* Borrower Profile Info - Only show if lender is viewing and loan is funded */}
        {borrowerProfile && lender && isLender && (
          <div style={{
            padding: 24,
            background: "linear-gradient(135deg, rgba(110, 231, 183, 0.15) 0%, rgba(16, 185, 129, 0.1) 100%)",
            border: "2px solid #6ee7b7",
            borderRadius: 12,
            marginBottom: 24
          }}>
            <h4 style={{ color: "#6ee7b7", marginTop: 0, marginBottom: 16, fontSize: '1.1rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
              👤 {borrowerProfile.fullName && borrowerProfile.fullName[0] ? borrowerProfile.fullName[0] : "Borrower Information"}
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16 }}>
              {/* Phone Number */}
              {borrowerProfile.phoneNumber && borrowerProfile.phoneNumber[0] && (
                <div style={{ background: 'rgba(255,255,255,0.05)', padding: '16px', borderRadius: '10px', border: '1px solid #4a5568' }}>
                  <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                    📱 PHONE NUMBER
                  </div>
                  <div style={{ fontSize: "1.1em", fontWeight: "600", color: "white" }}>
                    {borrowerProfile.phoneNumber[0]}
                  </div>
                </div>
              )}

              {/* Employment Status */}
              {borrowerProfile.employmentStatus && borrowerProfile.employmentStatus[0] && (
                <div style={{ background: 'rgba(255,255,255,0.05)', padding: '16px', borderRadius: '10px', border: '1px solid #4a5568' }}>
                  <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                    💼 EMPLOYMENT
                  </div>
                  <div style={{ fontSize: "1.1em", fontWeight: "600", color: "white" }}>
                    {borrowerProfile.employmentStatus[0]}
                  </div>
                </div>
              )}

              {/* Monthly Income */}
              {borrowerProfile.monthlyIncome && borrowerProfile.monthlyIncome[0] !== undefined && (
                <div style={{ background: 'rgba(255,255,255,0.05)', padding: '16px', borderRadius: '10px', border: '1px solid #4a5568' }}>
                  <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                    💰 MONTHLY INCOME
                  </div>
                  <div style={{ fontSize: "1.1em", fontWeight: "600", color: "white" }}>
                    {formatCurrency(borrowerProfile.monthlyIncome[0])}
                  </div>
                </div>
              )}

              {/* Bank Account */}
              {borrowerProfile.bankAccount && borrowerProfile.bankAccount[0] && (
                <div style={{ background: 'rgba(255,255,255,0.05)', padding: '16px', borderRadius: '10px', border: '1px solid #4a5568' }}>
                  <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                    🏦 BANK ACCOUNT
                  </div>
                  <div style={{ fontSize: "1.1em", fontWeight: "600", color: "white", fontFamily: 'monospace' }}>
                    ****{borrowerProfile.bankAccount[0].slice(-4)}
                  </div>
                </div>
              )}
            </div>

            {/* Credit Score - Full width */}
            {borrowerProfile.creditScore !== undefined && (
              <div style={{
                background: 'rgba(110, 231, 183, 0.1)',
                padding: '16px',
                borderRadius: '10px',
                border: '2px solid #6ee7b7',
                marginTop: 16,
                textAlign: 'center'
              }}>
                <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                  ⭐ CREDIT SCORE
                </div>
                <div style={{ fontSize: "2em", fontWeight: "bold", color: "#6ee7b7" }}>
                  {Number(borrowerProfile.creditScore)} / 1000
                </div>
                <div style={{ fontSize: "0.85rem", color: "#a0aec0", marginTop: 8 }}>
                  {Number(borrowerProfile.creditScore) >= 700 ? '🟢 Excellent' :
                    Number(borrowerProfile.creditScore) >= 600 ? '🟡 Good' :
                      Number(borrowerProfile.creditScore) >= 500 ? '🟠 Fair' : '🔴 Poor'}
                </div>
              </div>
            )}

            {/* Identity Verification Status */}
            <div style={{
              background: borrowerProfile.identityVerified ? 'rgba(110, 231, 183, 0.1)' : 'rgba(248, 113, 113, 0.1)',
              padding: '12px',
              borderRadius: '8px',
              border: `2px solid ${borrowerProfile.identityVerified ? '#6ee7b7' : '#f87171'}`,
              marginTop: 16,
              textAlign: 'center'
            }}>
              <strong style={{ color: borrowerProfile.identityVerified ? '#6ee7b7' : '#f87171', fontSize: '1rem' }}>
                {borrowerProfile.identityVerified ? '✓ Identity Verified' : '⚠️ Identity Not Verified'}
              </strong>
            </div>
          </div>
        )}

        {/* Signing Status */}
        <div style={{
          padding: 24,
          background: "linear-gradient(135deg, rgba(251, 191, 36, 0.15) 0%, rgba(245, 158, 11, 0.1) 100%)",
          border: "2px solid #fbbf24",
          borderRadius: 12,
          marginBottom: 24
        }}>
          <div style={{ fontWeight: "700", color: "#fbbf24", marginBottom: 16, fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>📝</span> Signing Status
          </div>
          <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              background: lenderSigned ? '#6ee7b7' : '#f87171',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '16px',
              fontWeight: 'bold',
              color: '#04201a'
            }}>
              {lenderSigned ? '✓' : '⏳'}
            </div>
            <span style={{ color: "white", fontSize: '1rem', fontWeight: '600' }}>
              Lender {lenderSigned ? "✓ Signed" : "⏳ Pending signature"}
              {isLender && !lenderSigned && <span style={{ color: '#6ee7b7' }}> (You)</span>}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              background: borrowerSigned ? '#6ee7b7' : '#f87171',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '16px',
              fontWeight: 'bold',
              color: '#04201a'
            }}>
              {borrowerSigned ? '✓' : '⏳'}
            </div>
            <span style={{ color: "white", fontSize: '1rem', fontWeight: '600' }}>
              Borrower {borrowerSigned ? "✓ Signed" : "⏳ Pending signature"}
              {isBorrower && !borrowerSigned && <span style={{ color: '#6ee7b7' }}> (You)</span>}
            </span>
          </div>
          {lenderSigned && borrowerSigned && (
            <div style={{
              marginTop: 16,
              padding: 12,
              background: "rgba(110, 231, 183, 0.2)",
              border: '2px solid #6ee7b7',
              borderRadius: 8
            }}>
              <strong style={{ color: "#6ee7b7", fontSize: '1rem' }}>✓ Both parties have signed - Loan is ACTIVE</strong>
            </div>
          )}
        </div>

        <div style={{ marginTop: 10, marginBottom: 24 }}>
          {/* Lender Signing */}
          {isLender && !lenderSigned && (
            <button
              onClick={handleSignClick}
              style={{
                marginRight: 8,
                padding: '14px 24px',
                borderRadius: '10px',
                border: 'none',
                background: 'linear-gradient(45deg, #6ee7b7, #10b981)',
                color: '#04201a',
                fontSize: '1rem',
                fontWeight: '700',
                cursor: 'pointer',
                transition: 'all 0.2s',
                boxShadow: '0 4px 12px rgba(110, 231, 183, 0.3)'
              }}
              onMouseOver={(e) => {
                e.target.style.transform = 'translateY(-2px)';
                e.target.style.boxShadow = '0 6px 16px rgba(110, 231, 183, 0.4)';
              }}
              onMouseOut={(e) => {
                e.target.style.transform = 'translateY(0)';
                e.target.style.boxShadow = '0 4px 12px rgba(110, 231, 183, 0.3)';
              }}
            >
              🤝 Sign as Lender
            </button>
          )}
          {isLender && lenderSigned && (
            <button
              disabled
              style={{
                marginRight: 8,
                padding: '14px 24px',
                borderRadius: '10px',
                border: '2px solid #6ee7b7',
                background: 'rgba(110, 231, 183, 0.1)',
                color: '#6ee7b7',
                fontSize: '1rem',
                fontWeight: '700',
                cursor: 'not-allowed',
                opacity: 0.7
              }}
            >
              ✓ You have signed as Lender
            </button>
          )}

          {/* Borrower Signing */}
          {isBorrower && !borrowerSigned && !isLoanCompleted && (
            <button
              onClick={handleSignClick}
              style={{
                marginRight: 8,
                padding: '14px 24px',
                borderRadius: '10px',
                border: 'none',
                background: 'linear-gradient(45deg, #6ee7b7, #10b981)',
                color: '#04201a',
                fontSize: '1rem',
                fontWeight: '700',
                cursor: 'pointer',
                transition: 'all 0.2s',
                boxShadow: '0 4px 12px rgba(110, 231, 183, 0.3)'
              }}
              onMouseOver={(e) => {
                e.target.style.transform = 'translateY(-2px)';
                e.target.style.boxShadow = '0 6px 16px rgba(110, 231, 183, 0.4)';
              }}
              onMouseOut={(e) => {
                e.target.style.transform = 'translateY(0)';
                e.target.style.boxShadow = '0 4px 12px rgba(110, 231, 183, 0.3)';
              }}
            >
              ✍️ Sign as Borrower
            </button>
          )}
          {isBorrower && borrowerSigned && (
            <button
              disabled
              style={{
                marginRight: 8,
                padding: '14px 24px',
                borderRadius: '10px',
                border: '2px solid #6ee7b7',
                background: 'rgba(110, 231, 183, 0.1)',
                color: '#6ee7b7',
                fontSize: '1rem',
                fontWeight: '700',
                cursor: 'not-allowed',
                opacity: 0.7
              }}
            >
              ✓ You have signed as Borrower
            </button>
          )}

          {/* Not involved in this loan */}
          {!isLender && !isBorrower && (
            <button
              disabled
              style={{
                padding: '14px 24px',
                borderRadius: '10px',
                border: '2px solid #4a5568',
                background: 'rgba(255,255,255,0.05)',
                color: '#a0aec0',
                fontSize: '1rem',
                fontWeight: '600',
                cursor: 'not-allowed'
              }}
            >
              Only the lender or borrower can sign this loan
            </button>
          )}

          {status && (
            <div style={{
              marginTop: 12,
              color: "#a0aec0",
              fontSize: '0.95rem',
              padding: '12px',
              background: 'rgba(255,255,255,0.05)',
              borderRadius: '8px'
            }}>{status}</div>
          )}
        </div>

        {/* Payment Summary */}
        <div style={{
          padding: 24,
          background: "linear-gradient(135deg, rgba(96, 165, 250, 0.15) 0%, rgba(59, 130, 246, 0.1) 100%)",
          border: "2px solid #60a5fa",
          borderRadius: 12,
          marginTop: 20
        }}>
          <h4 style={{ color: "#60a5fa", marginTop: 0, marginBottom: 16, fontSize: '1.2rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>💳</span> Payment Summary
          </h4>
          {(() => {
            const totalPaid = loan.repayments.reduce((sum, r) => sum + Number(r.amount), 0);
            const loanAmount = Number(loan.amount);
            const interestRate = Number(loan.interestRate) / 100; // Convert basis points to percentage
            const duration = Number(loan.duration);

            // Calculate total amount to repay (principal + interest)
            const interestAmount = Math.round((loanAmount * interestRate * duration) / 36500); // Daily interest
            const totalOwed = loanAmount + interestAmount;
            const rawRemaining = totalOwed - totalPaid;
            const remainingBalance = Math.max(0, rawRemaining);
            const percentPaid = totalOwed > 0 ? Math.min(100, (totalPaid / totalOwed) * 100) : 0;

            return (
              <div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginBottom: 20 }}>
                  <div style={{ background: 'rgba(110, 231, 183, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #6ee7b7', textAlign: "center" }}>
                    <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                      TOTAL PAID
                    </div>
                    <div style={{ fontSize: "1.6em", fontWeight: "bold", color: "#6ee7b7" }}>
                      {formatCurrency(totalPaid)}
                    </div>
                  </div>
                  <div style={{ background: remainingBalance > 0 ? 'rgba(248, 113, 113, 0.1)' : 'rgba(110, 231, 183, 0.1)', padding: '16px', borderRadius: '10px', border: `1px solid ${remainingBalance > 0 ? '#f87171' : '#6ee7b7'}`, textAlign: "center" }}>
                    <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                      REMAINING BALANCE
                    </div>
                    <div style={{ fontSize: "1.6em", fontWeight: "bold", color: remainingBalance > 0 ? "#f87171" : "#6ee7b7" }}>
                      {formatCurrency(remainingBalance)}
                    </div>
                  </div>
                  <div style={{ background: 'rgba(96, 165, 250, 0.1)', padding: '16px', borderRadius: '10px', border: '1px solid #60a5fa', textAlign: "center" }}>
                    <div style={{ fontSize: "0.8rem", color: "#a0aec0", fontWeight: "600", marginBottom: 8 }}>
                      PROGRESS
                    </div>
                    <div style={{ fontSize: "1.6em", fontWeight: "bold", color: "#60a5fa" }}>
                      {percentPaid.toFixed(1)}%
                    </div>
                  </div>
                </div>
                <div style={{ padding: "16px", background: "rgba(255,255,255,0.05)", borderRadius: 8, border: '1px solid #4a5568' }}>
                  <div style={{ fontSize: "1rem", color: "white", marginBottom: 12, fontWeight: '600' }}>
                    <strong>Total Owed:</strong> {formatCurrency(totalOwed)}
                    {' '}
                    <span style={{ color: "#a0aec0", fontSize: '0.9rem' }}>
                      (Principal: {formatCurrency(loanAmount)} + Interest: {formatCurrency(interestAmount)})
                    </span>
                  </div>
                  {/* Progress bar */}
                  <div style={{
                    width: "100%",
                    height: 24,
                    backgroundColor: "#1a202c",
                    borderRadius: 12,
                    overflow: "hidden",
                    border: '2px solid #4a5568'
                  }}>
                    <div style={{
                      width: `${percentPaid}%`,
                      height: "100%",
                      background: remainingBalance > 0 ? 'linear-gradient(90deg, #60a5fa, #3b82f6)' : 'linear-gradient(90deg, #6ee7b7, #10b981)',
                      transition: "width 0.3s ease",
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-end',
                      paddingRight: '8px',
                      fontSize: '0.75rem',
                      fontWeight: 'bold',
                      color: '#04201a'
                    }}>
                      {percentPaid > 10 && `${percentPaid.toFixed(0)}%`}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Repayment Logging System - Borrower logs repayments with evidence */}
        {isBorrower && (loan.status?.toUpperCase() === "ACTIVE" || loan.status?.toUpperCase() === "FUNDED") && (
          <RepaymentLogger
            loanId={loanId}
            setToast={setToast}
            onRepaymentLogged={() => {
              loadRepaymentLogs();
              load(); // This will reload loan data and update payment summary bar
              if (onAction) onAction(); // Trigger profile refresh
            }}
          />
        )}

        {/* Lender Review UI - only show pending logs for review */}
        {isLender && (
          <div style={{
            padding: 24,
            background: "linear-gradient(135deg, rgba(96, 165, 250, 0.15) 0%, rgba(59, 130, 246, 0.1) 100%)",
            border: "2px solid #60a5fa",
            borderRadius: 12,
            marginTop: 24
          }}>
            <h3 style={{ color: "#60a5fa", marginTop: 0, marginBottom: 16, fontSize: '1.3rem', fontWeight: '700' }}>
              📋 Repayment Log Reviews
            </h3>
            <p style={{ color: '#a0aec0', fontSize: '0.95rem', marginBottom: 20 }}>
              Review repayment logs submitted by the borrower. Confirm or reject based on the evidence provided.
            </p>

            {loadingRepayments ? (
              <div style={{ textAlign: 'center', padding: '40px', color: '#a0aec0' }}>
                <div style={{ fontSize: '2rem', marginBottom: '12px' }}>⏳</div>
                Loading repayment logs...
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {(() => {
                  const pendingLogs = (repaymentLogs || []).filter(l => (l.status || 'pending') === 'pending');
                  if (pendingLogs.length === 0) {
                    return (
                      <div style={{
                        padding: '16px',
                        borderRadius: '10px',
                        background: 'rgba(255,255,255,0.05)',
                        border: '1px solid #4a5568',
                        color: '#a0aec0'
                      }}>
                        No repayments need confirmation right now.
                      </div>
                    );
                  }
                  return pendingLogs.map((log) => {
                    const status = log.status || 'pending';
                    const statusColor = status === 'confirmed' ? '#6ee7b7' :
                      status === 'rejected' ? '#f87171' :
                        status === 'disputed' ? '#fbbf24' : '#a0aec0';
                    const statusBg = status === 'confirmed' ? 'rgba(110, 231, 183, 0.1)' :
                      status === 'rejected' ? 'rgba(248, 113, 113, 0.1)' :
                        status === 'disputed' ? 'rgba(251, 191, 36, 0.1)' : 'rgba(160, 174, 192, 0.1)';

                    return (
                      <div
                        key={log.id}
                        style={{
                          background: 'rgba(255,255,255,0.05)',
                          border: `2px solid ${statusColor}`,
                          borderRadius: '12px',
                          padding: '20px'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '16px' }}>
                          <div>
                            <div style={{ fontSize: '1.4rem', fontWeight: 'bold', color: '#6ee7b7', marginBottom: '8px' }}>
                              {formatCurrency(log.amount)}
                            </div>
                            <div style={{ fontSize: '0.85rem', color: '#a0aec0' }}>
                              ID: {log.id}
                            </div>
                          </div>
                          <div style={{
                            padding: '8px 16px',
                            background: statusBg,
                            border: `2px solid ${statusColor}`,
                            borderRadius: '8px',
                            color: statusColor,
                            fontSize: '0.9rem',
                            fontWeight: '700',
                            textTransform: 'uppercase'
                          }}>
                            {status}
                          </div>
                        </div>

                        <div style={{ marginBottom: '12px' }}>
                          <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '4px' }}>Payment Method:</div>
                          <div style={{ color: 'white', fontWeight: '600' }}>{log.paymentMethod}</div>
                        </div>

                        {(log.evidenceUrl && log.evidenceUrl.length > 0) && (
                          <div style={{ marginBottom: '12px' }}>
                            <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '8px' }}>Payment Evidence:</div>
                            <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                              <button
                                onClick={() => setImageModal(log.evidenceUrl[0])}
                                style={{
                                  padding: '12px 20px',
                                  borderRadius: '8px',
                                  border: '2px solid #60a5fa',
                                  background: 'rgba(96, 165, 250, 0.1)',
                                  color: '#60a5fa',
                                  fontSize: '0.95rem',
                                  fontWeight: '600',
                                  cursor: 'pointer',
                                  transition: 'all 0.2s',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px'
                                }}
                                onMouseOver={(e) => {
                                  e.target.style.background = 'rgba(96, 165, 250, 0.2)';
                                  e.target.style.transform = 'translateY(-2px)';
                                }}
                                onMouseOut={(e) => {
                                  e.target.style.background = 'rgba(96, 165, 250, 0.1)';
                                  e.target.style.transform = 'translateY(0)';
                                }}
                              >
                                🖼️ View Evidence
                              </button>
                              <a
                                href={log.evidenceUrl[0]}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  color: '#a0aec0',
                                  fontSize: '0.85rem',
                                  textDecoration: 'none',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '4px'
                                }}
                                onMouseOver={(e) => e.target.style.color = '#60a5fa'}
                                onMouseOut={(e) => e.target.style.color = '#a0aec0'}
                              >
                                🔗 Open in new tab
                              </a>
                            </div>
                          </div>
                        )}
                        {(!log.evidenceUrl || log.evidenceUrl.length === 0) && (log.evidenceHash && log.evidenceHash.length > 0) && (
                          <div style={{ marginBottom: '12px' }}>
                            <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '8px' }}>Payment Evidence:</div>
                            <div style={{ color: '#a0aec0', fontSize: '0.9rem' }}>
                              📎 Attachment provided (hash):
                              <code style={{ marginLeft: 8, color: '#60a5fa' }}>{log.evidenceHash[0]}</code>
                            </div>
                          </div>
                        )}

                        {log.notes && (
                          <div style={{ marginBottom: '12px' }}>
                            <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginBottom: '4px' }}>Notes:</div>
                            <div style={{
                              color: 'white',
                              background: 'rgba(0,0,0,0.2)',
                              padding: '12px',
                              borderRadius: '8px',
                              fontSize: '0.9rem'
                            }}>
                              {log.notes}
                            </div>
                          </div>
                        )}

                        <div style={{ fontSize: '0.85rem', color: '#a0aec0', marginBottom: '16px' }}>
                          Submitted: {new Date(Number(log.timestamp) / 1000000).toLocaleString()}
                        </div>

                        {log.lenderResponse && log.lenderResponse.length > 0 && (
                          <div style={{
                            background: 'rgba(96, 165, 250, 0.1)',
                            border: '1px solid #60a5fa',
                            borderRadius: '8px',
                            padding: '12px',
                            marginBottom: '12px'
                          }}>
                            <div style={{ fontSize: '0.9rem', fontWeight: '600', color: '#60a5fa', marginBottom: '8px' }}>
                              Lender Response:
                            </div>
                            <div style={{ color: 'white', fontSize: '0.9rem' }}>
                              {log.lenderResponse[0].notes || 'No notes provided'}
                            </div>
                            <div style={{ fontSize: '0.8rem', color: '#a0aec0', marginTop: '8px' }}>
                              Responded: {new Date(Number(log.lenderResponse[0].timestamp) / 1000000).toLocaleString()}
                            </div>
                          </div>
                        )}

                        {status === 'pending' && (
                          <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
                            <button
                              onClick={async () => {
                                try {
                                  const actor = getActor();
                                  const result = await actor.confirmRepayment(log.id, "Payment verified and received");
                                  if (result.ok) {
                                    setToast({ type: 'success', message: result.ok });
                                    await loadRepaymentLogs();
                                    await load();
                                    if (onAction) onAction(); // Trigger profile refresh
                                  } else {
                                    setToast({ type: 'error', message: result.err });
                                  }
                                } catch (err) {
                                  console.error('Error confirming repayment:', err);
                                  setToast({ type: 'error', message: String(err) });
                                }
                              }}
                              style={{
                                flex: 1,
                                padding: '12px 20px',
                                borderRadius: '8px',
                                border: 'none',
                                background: 'linear-gradient(45deg, #6ee7b7, #10b981)',
                                color: '#04201a',
                                fontSize: '1rem',
                                fontWeight: '700',
                                cursor: 'pointer',
                                transition: 'all 0.2s'
                              }}
                              onMouseOver={(e) => {
                                e.target.style.transform = 'translateY(-2px)';
                                e.target.style.boxShadow = '0 4px 12px rgba(110, 231, 183, 0.4)';
                              }}
                              onMouseOut={(e) => {
                                e.target.style.transform = 'translateY(0)';
                                e.target.style.boxShadow = 'none';
                              }}
                            >
                              ✅ Confirm
                            </button>
                            <button
                              onClick={async () => {
                                const reason = prompt('Enter reason for rejection:');
                                if (!reason) return;

                                try {
                                  const actor = getActor();
                                  const result = await actor.rejectRepayment(log.id, reason);
                                  if (result.ok) {
                                    setToast({ type: 'success', message: result.ok });
                                    await loadRepaymentLogs();
                                    await load();
                                    if (onAction) onAction(); // Trigger profile refresh
                                  } else {
                                    setToast({ type: 'error', message: result.err });
                                  }
                                } catch (err) {
                                  console.error('Error rejecting repayment:', err);
                                  setToast({ type: 'error', message: String(err) });
                                }
                              }}
                              style={{
                                flex: 1,
                                padding: '12px 20px',
                                borderRadius: '8px',
                                border: '2px solid #f87171',
                                background: 'rgba(248, 113, 113, 0.1)',
                                color: '#f87171',
                                fontSize: '1rem',
                                fontWeight: '700',
                                cursor: 'pointer',
                                transition: 'all 0.2s'
                              }}
                              onMouseOver={(e) => {
                                e.target.style.transform = 'translateY(-2px)';
                                e.target.style.background = 'rgba(248, 113, 113, 0.2)';
                              }}
                              onMouseOut={(e) => {
                                e.target.style.transform = 'translateY(0)';
                                e.target.style.background = 'rgba(248, 113, 113, 0.1)';
                              }}
                            >
                              ❌ Reject
                            </button>
                            <button
                              onClick={async () => {
                                const reason = prompt('Enter reason for dispute:');
                                if (!reason) return;

                                try {
                                  const actor = getActor();
                                  const result = await actor.disputeRepayment(log.id, reason);
                                  if (result.ok) {
                                    setToast({ type: 'warning', message: result.ok });
                                    await loadRepaymentLogs();
                                    await load();
                                    if (onAction) onAction(); // Trigger profile refresh
                                  } else {
                                    setToast({ type: 'error', message: result.err });
                                  }
                                } catch (err) {
                                  console.error('Error disputing repayment:', err);
                                  setToast({ type: 'error', message: String(err) });
                                }
                              }}
                              style={{
                                flex: 1,
                                padding: '12px 20px',
                                borderRadius: '8px',
                                border: '2px solid #fbbf24',
                                background: 'rgba(251, 191, 36, 0.1)',
                                color: '#fbbf24',
                                fontSize: '1rem',
                                fontWeight: '700',
                                cursor: 'pointer',
                                transition: 'all 0.2s'
                              }}
                              onMouseOver={(e) => {
                                e.target.style.transform = 'translateY(-2px)';
                                e.target.style.background = 'rgba(251, 191, 36, 0.2)';
                              }}
                              onMouseOut={(e) => {
                                e.target.style.transform = 'translateY(0)';
                                e.target.style.background = 'rgba(251, 191, 36, 0.1)';
                              }}
                            >
                              ⚠️ Dispute
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Event History */}
        <div style={{
          padding: 24,
          background: "linear-gradient(135deg, rgba(251, 191, 36, 0.15) 0%, rgba(245, 158, 11, 0.1) 100%)",
          border: "2px solid #fbbf24",
          borderRadius: 12,
          marginTop: 24
        }}>
          <div
            onClick={() => setShowEventHistory(!showEventHistory)}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              cursor: "pointer",
              userSelect: "none"
            }}
          >
            <h4 style={{ color: "#fbbf24", margin: 0, fontSize: '1.2rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>📋</span> Event History
            </h4>
            <div style={{
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              background: '#fbbf24',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '24px',
              fontWeight: 'bold',
              color: '#04201a',
              transition: 'transform 0.3s',
              lineHeight: '32px'
            }}>
              {showEventHistory ? '−' : '+'}
            </div>
          </div>
          {showEventHistory && (
            <div style={{ marginTop: 20 }}>
              {(() => {
                const baseEvents = loan.events || [];
                const decisionEvents = (repaymentLogs || [])
                  .filter(l => (l.status || 'pending') !== 'pending')
                  .map(l => ({
                    id: `rep-${l.id}`,
                    kind: (l.status === 'confirmed') ? 'REPAYMENT CONFIRMED' : (l.status === 'rejected') ? 'REPAYMENT REJECTED' : (l.status === 'disputed') ? 'REPAYMENT DISPUTED' : 'REPAYMENT',
                    timestamp: (l.lenderResponse && l.lenderResponse.length > 0) ? l.lenderResponse[0].timestamp : l.timestamp,
                    caller: l.submittedBy,
                    eventHash: `repayment-${l.status}:${l.id}:${Number(l.amount)}`,
                    payload: ''
                  }));
                const combined = [...baseEvents, ...decisionEvents].sort((a, b) => Number(a.timestamp) - Number(b.timestamp));
                if (combined.length === 0) {
                  return (
                    <p style={{ color: "#a0aec0", fontStyle: "italic", margin: 0, padding: '16px', background: 'rgba(255,255,255,0.05)', borderRadius: '8px' }}>
                      No events recorded yet.
                    </p>
                  );
                }
                return (
                  <div style={{ maxHeight: "400px", overflowY: "auto", paddingRight: '8px' }}>
                    {combined.map((ev, idx) => {
                      const timestamp = Number(ev.timestamp) / 1000000;
                      const date = new Date(timestamp);
                      const kindText = (ev.kind || '').toUpperCase();
                      const isRepayment = kindText.startsWith('REPAYMENT');
                      const isExpanded = expandedEventId === ev.id.toString();

                      let repaymentId = null;
                      if (isRepayment && ev.eventHash && ev.eventHash.includes(':')) {
                        const parts = ev.eventHash.split(':');
                        if (parts.length >= 2) repaymentId = parts[1];
                      }
                      let repaymentLog = null;
                      if (repaymentId && Array.isArray(repaymentLogs)) {
                        repaymentLog = repaymentLogs.find(r => r.id === repaymentId);
                      }

                      return (
                        <div
                          key={ev.id.toString()}
                          style={{
                            marginBottom: 12,
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid #4a5568',
                            borderRadius: '10px',
                            padding: '16px',
                            transition: 'all 0.2s'
                          }}
                          onMouseOver={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
                          onMouseOut={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.05)'}
                        >
                          <div
                            onClick={() => isRepayment && setExpandedEventId(isExpanded ? null : ev.id.toString())}
                            style={{
                              cursor: isRepayment ? "pointer" : "default",
                              userSelect: "none"
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <div style={{
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '50%',
                                  background: isRepayment ? '#6ee7b7' : '#fbbf24',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: '14px'
                                }}>
                                  {isRepayment ? '💵' : '📝'}
                                </div>
                                <strong style={{ color: isRepayment ? "#6ee7b7" : "#fbbf24", fontSize: '1.05rem' }}>
                                  {kindText}
                                </strong>
                              </div>
                              <span style={{ color: "#a0aec0", fontSize: '0.85rem' }}>#{idx + 1}</span>
                            </div>
                            <div style={{ color: "#cbd5e0", fontSize: '0.9rem', marginBottom: '8px' }}>
                              🕐 {date.toLocaleString()}
                            </div>
                            <div style={{
                              fontSize: "0.85rem",
                              color: "#a0aec0",
                              background: 'rgba(0,0,0,0.2)',
                              padding: '8px',
                              borderRadius: '6px',
                              fontFamily: 'monospace',
                              wordBreak: "break-all",
                              marginBottom: '4px'
                            }}>
                              👤 By: {ev.caller.toString().slice(0, 30)}...
                            </div>
                            {ev.eventHash && (
                              <div style={{
                                fontSize: "0.8rem",
                                color: "#718096",
                                fontFamily: 'monospace',
                                wordBreak: "break-all"
                              }}>
                                🔐 Hash: {ev.eventHash.slice(0, 40)}...
                              </div>
                            )}
                          </div>
                          {isRepayment && (
                            <div style={{
                              maxHeight: isExpanded ? "600px" : "0",
                              overflow: "hidden",
                              transition: "max-height 0.3s ease-in-out, margin-top 0.3s ease-in-out",
                              marginTop: isExpanded ? 12 : 0
                            }}>
                              <div style={{
                                borderLeft: "4px solid #6ee7b7",
                                background: "rgba(110, 231, 183, 0.1)",
                                padding: 12,
                                borderRadius: 8
                              }}>
                                <strong style={{ color: "#6ee7b7", fontSize: "1.1em" }}>
                                  💰 Amount Paid: {repaymentLog ? formatCurrency(repaymentLog.amount) : '—'}
                                </strong>
                                {repaymentLog && (
                                  <div style={{ color: '#cbd5e0', marginTop: 8, display: 'grid', gap: 8 }}>
                                    <div>💳 Payment Method: <strong style={{ color: 'white' }}>{repaymentLog.paymentMethod}</strong></div>
                                    {repaymentLog.evidenceUrl && repaymentLog.evidenceUrl.length > 0 ? (
                                      <div>
                                        🖼️ Evidence: <a href={repaymentLog.evidenceUrl[0]} target="_blank" rel="noopener noreferrer" style={{ color: '#60a5fa' }}>Open</a>
                                      </div>
                                    ) : (repaymentLog.evidenceHash && repaymentLog.evidenceHash.length > 0) ? (
                                      <div>
                                        📎 Attachment hash: <code style={{ color: '#60a5fa' }}>{repaymentLog.evidenceHash[0]}</code>
                                      </div>
                                    ) : null}
                                    {repaymentLog.notes && (
                                      <div>📝 Notes: <span style={{ color: 'white' }}>{repaymentLog.notes}</span></div>
                                    )}
                                    <div>
                                      ✅ Payment Verified: <strong style={{ color: repaymentLog.status === 'confirmed' ? '#6ee7b7' : '#a0aec0' }}>{repaymentLog.status === 'confirmed' ? 'Yes' : 'No'}</strong>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Smart Contract Status */}
        <SmartContractStatus loanId={loanId} loan={loan} />
      </div>

      {/* Image Evidence Modal */}
      {imageModal && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.9)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: '20px'
          }}
          onClick={() => setImageModal(null)}
        >
          <div
            style={{
              position: 'relative',
              maxWidth: '90%',
              maxHeight: '90%',
              background: '#1a202c',
              borderRadius: '16px',
              padding: '20px',
              boxShadow: '0 20px 60px rgba(0, 0, 0, 0.8)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setImageModal(null)}
              style={{
                position: 'absolute',
                top: '10px',
                right: '10px',
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                border: '2px solid #f87171',
                background: 'rgba(248, 113, 113, 0.2)',
                color: '#f87171',
                fontSize: '24px',
                fontWeight: 'bold',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s',
                zIndex: 10
              }}
              onMouseOver={(e) => {
                e.target.style.background = 'rgba(248, 113, 113, 0.4)';
                e.target.style.transform = 'rotate(90deg)';
              }}
              onMouseOut={(e) => {
                e.target.style.background = 'rgba(248, 113, 113, 0.2)';
                e.target.style.transform = 'rotate(0deg)';
              }}
            >
              ×
            </button>
            <div style={{ marginBottom: '16px', color: '#6ee7b7', fontSize: '1.2rem', fontWeight: '700' }}>
              Payment Evidence
            </div>
            <img
              src={imageModal}
              alt="Payment Evidence"
              style={{
                maxWidth: '100%',
                maxHeight: 'calc(90vh - 120px)',
                objectFit: 'contain',
                borderRadius: '8px',
                border: '2px solid #4a5568'
              }}
              onError={(e) => {
                e.target.style.display = 'none';
                e.target.nextSibling.style.display = 'block';
              }}
            />
            <div
              style={{
                display: 'none',
                color: '#a0aec0',
                fontSize: '1rem',
                padding: '40px',
                textAlign: 'center'
              }}
            >
              Unable to load image. <br />
              <a
                href={imageModal}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: '#60a5fa', textDecoration: 'underline', marginTop: '12px', display: 'inline-block' }}
              >
                Open link in new tab
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
