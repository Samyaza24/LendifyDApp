// components/LoanRequests.jsx
import React, { useEffect, useState } from "react";
import { getActor, getPrincipal } from "../services/actor";
import Toast from "./Toast";

export default function LoanRequests({ onLoanFunded }) {
  const [pendingLoans, setPendingLoans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fundingLoan, setFundingLoan] = useState(null);
  const [status, setStatus] = useState("");
  const [toast, setToast] = useState(null);
  const [borrowerProfiles, setBorrowerProfiles] = useState({});
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [selectedLoan, setSelectedLoan] = useState(null);

  useEffect(() => {
    loadPendingLoans();
  }, []);

  const loadPendingLoans = async () => {
    try {
      const actor = getActor();
      if (!actor) return;

      const myPrincipal = getPrincipal();

      // Get all loans and filter for PENDING status targeted at ME
      const allLoans = await actor.listAllLoans();
      const pending = allLoans.filter(loan => {
        if (loan.status !== "PENDING") return false;
        // Only show loans where I'm the targeted lender (not the borrower)
        const target = (loan.targetLender && typeof loan.targetLender.toString === 'function')
          ? loan.targetLender.toString()
          : null;
        if (!target) return false;
        if (loan.borrower && typeof loan.borrower.toString === 'function' && loan.borrower.toString() === myPrincipal) return false;
        return target === myPrincipal;
      });
      setPendingLoans(pending);

      // Load borrower profiles for each pending loan
      const profiles = {};
      for (const loan of pending) {
        try {
          const profile = await actor.getAccount(loan.borrower);
          if (profile && profile.length > 0) {
            profiles[loan.borrower.toString()] = profile[0];
          }
        } catch (err) {
          console.error("Error loading profile for", loan.borrower.toString(), err);
        }
      }
      setBorrowerProfiles(profiles);
    } catch (err) {
      console.error("Error loading pending loans:", err);
      setStatus("Error loading loans: " + String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenConfirmModal = (loan) => {
    setSelectedLoan(loan);
    setShowConfirmModal(true);
  };

  const handleFundLoan = async (loanId) => {
    setShowConfirmModal(false);
    setFundingLoan(loanId);
    setStatus("");

    try {
      const actor = getActor();
      if (!actor) throw new Error("Actor not ready");

      const success = await actor.fundLoan(loanId);
      if (success) {
        const message = `🎉 SUCCESS! Loan funded! Both parties must now sign the agreement.`;
        setStatus(message);
        setToast({
          message: message,
          type: "success"
        });

        // Keep toast visible for 8 seconds
        setTimeout(() => setToast(null), 8000);

        await loadPendingLoans(); // Refresh the list
        onLoanFunded && onLoanFunded();
        // Clear status after 8 seconds
        setTimeout(() => setStatus(""), 8000);
      } else {
        const message = "Failed to fund loan. It may have been funded by another lender.";
        setStatus(message);
        setToast({
          message: message,
          type: "error"
        });
      }
    } catch (err) {
      const message = "Error funding loan: " + String(err);
      setStatus(message);
      setToast({
        message: message,
        type: "error"
      });
      console.error(err);
    } finally {
      setFundingLoan(null);
      setSelectedLoan(null);
    }
  };

  const formatCurrency = (amountInCents) => {
    const amount = Number(amountInCents) / 100;
    return `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatInterestRate = (rateInBasisPoints) => {
    const rate = Number(rateInBasisPoints) / 100;
    return `${rate.toFixed(1)}%`;
  };

  const formatDuration = (days) => {
    const numDays = Number(days);
    if (numDays < 30) return `${numDays} days`;
    const months = Math.round(numDays / 30);
    return `${months} month${months > 1 ? 's' : ''}`;
  };

  const formatCollateralType = (type) => {
    if (!type || type === "NONE") return "None";

    // Convert from BUSINESS_ASSET to "Business Asset"
    return type
      .split('_')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  };

  const getRiskColor = (riskLevel) => {
    switch (riskLevel) {
      case "LOW": return "#10b981";
      case "MEDIUM": return "#f59e0b";
      case "HIGH": return "#ef4444";
      default: return "#6b7280";
    }
  };

  const calculateReturn = (loan) => {
    const principal = Number(loan.amount) / 100;
    const rate = Number(loan.interestRate) / 100 / 100; // Convert basis points to decimal
    const days = Number(loan.duration);
    return principal * rate * (days / 365);
  };

  if (loading) {
    return (
      <div className="card" style={{
        marginBottom: 12,
        background: '#2d3748',
        padding: '32px',
        borderRadius: '16px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
          <div style={{ fontSize: '40px' }}>💰</div>
          <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Lend & Earn</h3>
        </div>
        <div style={{ textAlign: "center", padding: 60 }}>
          <div style={{ fontSize: "3em", marginBottom: 16 }}>⏳</div>
          <div style={{ color: "#a0aec0", fontSize: "1.1rem" }}>Loading loan requests...</div>
        </div>
      </div>
    );
  }

  if (pendingLoans.length === 0) {
    return (
      <div className="card" style={{
        marginBottom: 12,
        background: '#2d3748',
        padding: '32px',
        borderRadius: '16px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
          <div style={{ fontSize: '40px' }}>💰</div>
          <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Lend & Earn</h3>
        </div>
        <div style={{
          textAlign: "center",
          padding: 60,
          background: "rgba(255,255,255,0.03)",
          borderRadius: "12px",
          border: "1px solid #4a5568"
        }}>
          <div style={{ fontSize: "4em", marginBottom: 20 }}>🌾</div>
          <h4 style={{ margin: "0 0 12px 0", color: "white", fontSize: "1.5rem" }}>No Loan Requests Available</h4>
          <p style={{ margin: 0, color: "#a0aec0", fontSize: "1rem" }}>Check back later for new borrower requests!</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      <div style={{
        background: 'rgba(110, 231, 183, 0.1)',
        border: '2px solid #6ee7b7',
        borderRadius: '12px',
        padding: '20px',
        marginBottom: '24px'
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
          <div style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            background: '#6ee7b7',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            fontSize: '24px'
          }}>💡</div>
          <div>
            <h4 style={{ margin: '0 0 8px 0', fontSize: '1.2rem', color: 'white', fontWeight: '700' }}>
              About Loan Requests
            </h4>
            <p style={{ margin: 0, fontSize: '0.95rem', color: '#cbd5e0', lineHeight: '1.6' }}>
              <strong>Lenders:</strong> Browse loan requests from borrowers and earn interest by funding loans that match your risk preferences.<br />
              <strong>How it works:</strong> Select a loan → Fund it → Borrower gets notified → Both parties sign → Earn interest over time.
            </p>
          </div>
        </div>
      </div>

      <div className="card" style={{
        marginBottom: 12,
        background: '#2d3748',
        padding: '32px',
        borderRadius: '16px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
          <div style={{ fontSize: '40px' }}>💰</div>
          <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Lend & Earn</h3>
        </div>
        <p style={{ color: '#a0aec0', marginBottom: '32px', fontSize: '1rem', lineHeight: '1.6' }}>
          Fund borrower requests and earn competitive returns on your investment.
        </p>

        {status && (
          <div style={{
            padding: 12,
            backgroundColor: status.includes("Error") ? "rgba(248, 113, 113, 0.1)" : "rgba(110, 231, 183, 0.1)",
            color: status.includes("Error") ? "#f87171" : "#6ee7b7",
            border: status.includes("Error") ? "1px solid #f87171" : "1px solid #6ee7b7",
            borderRadius: 8,
            marginBottom: 24,
            fontSize: "0.95rem",
            fontWeight: "600"
          }}>
            {status}
          </div>
        )}

        <div style={{ display: "grid", gap: 20 }}>
          {pendingLoans.map((loan, index) => (
            <div key={loan.id.toString()} style={{
              background: "linear-gradient(135deg, #1e3a5f 0%, #2d3748 100%)",
              border: "2px solid #4a5568",
              borderRadius: 16,
              padding: 24,
              transition: "all 0.3s"
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                    <h4 style={{ margin: 0, color: "white", fontSize: "1.3rem", fontWeight: "700" }}>
                      Loan Request #{index + 1}
                    </h4>
                    <div style={{
                      background: "rgba(96, 165, 250, 0.2)",
                      color: "#60a5fa",
                      padding: "4px 8px",
                      borderRadius: "6px",
                      fontSize: "0.7rem",
                      fontWeight: "700",
                      border: "1px solid #60a5fa"
                    }}>
                      🔗 SMART CONTRACT
                    </div>
                  </div>
                  <div style={{
                    display: "inline-block",
                    padding: "6px 12px",
                    backgroundColor: "rgba(" + (getRiskColor(loan.riskLevel) === "#10b981" ? "16, 185, 129" : getRiskColor(loan.riskLevel) === "#f59e0b" ? "245, 158, 11" : "239, 68, 68") + ", 0.15)",
                    color: getRiskColor(loan.riskLevel),
                    border: `2px solid ${getRiskColor(loan.riskLevel)}`,
                    borderRadius: 8,
                    fontSize: "0.8em",
                    fontWeight: "700",
                    marginTop: 4
                  }}>
                    {loan.riskLevel} RISK
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "0.75rem", color: "#a0aec0", marginBottom: "4px" }}>Loan Amount</div>
                  <div style={{ fontSize: "1.8em", fontWeight: "bold", color: "#6ee7b7" }}>
                    {formatCurrency(loan.amount)}
                  </div>
                  <div style={{ fontSize: "0.95em", color: "#fbbf24", fontWeight: "600", marginTop: "4px" }}>
                    {formatInterestRate(loan.interestRate)} APR
                  </div>
                </div>
              </div>

              {/* Expected Return - Prominent placement */}
              <div style={{
                background: "linear-gradient(135deg, rgba(110, 231, 183, 0.15) 0%, rgba(16, 185, 129, 0.1) 100%)",
                border: "2px solid #6ee7b7",
                borderRadius: "12px",
                padding: "16px 20px",
                marginBottom: "20px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center"
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <div style={{
                    width: "48px",
                    height: "48px",
                    borderRadius: "50%",
                    background: "#6ee7b7",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "24px"
                  }}>💰</div>
                  <div>
                    <div style={{ fontSize: "0.85rem", color: "#a0aec0", marginBottom: "4px" }}>Your Expected Return</div>
                    <div style={{ fontSize: "1.5rem", color: "#6ee7b7", fontWeight: "700" }}>
                      +{formatCurrency(Math.round(calculateReturn(loan) * 100))}
                    </div>
                  </div>
                </div>
                <div style={{
                  background: "rgba(110, 231, 183, 0.2)",
                  padding: "8px 16px",
                  borderRadius: "8px",
                  textAlign: "center"
                }}>
                  <div style={{ fontSize: "0.75rem", color: "#a0aec0" }}>ROI</div>
                  <div style={{ fontSize: "1.2rem", color: "#6ee7b7", fontWeight: "700" }}>
                    {((calculateReturn(loan) / (Number(loan.amount) / 100)) * 100).toFixed(1)}%
                  </div>
                </div>
              </div>

              <div style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: 16,
                marginBottom: 20
              }}>
                <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                  <div style={{ fontSize: "0.8rem", color: "#a0aec0", marginBottom: "6px" }}>⏱️ Duration</div>
                  <div style={{ fontSize: "1rem", color: "white", fontWeight: "600" }}>{formatDuration(loan.duration)}</div>
                </div>
                <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px" }}>
                  <div style={{ fontSize: "0.8rem", color: "#a0aec0", marginBottom: "6px" }}>🛡️ Collateral</div>
                  <div style={{ fontSize: "1rem", color: "white", fontWeight: "600" }}>
                    {loan.collateralType === "NONE" ? "None" :
                      `${formatCollateralType(loan.collateralType)} (${formatCurrency(loan.collateralAmount)})`}
                  </div>
                </div>
              </div>

              {/* Borrower Profile Section */}
              {borrowerProfiles[loan.borrower.toString()] && (
                <div style={{
                  padding: 16,
                  background: "rgba(110, 231, 183, 0.08)",
                  borderRadius: 12,
                  marginBottom: 20,
                  border: "2px solid rgba(110, 231, 183, 0.3)"
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
                    <div style={{ fontSize: "1.2rem" }}>👤</div>
                    <h4 style={{ margin: 0, color: "#6ee7b7", fontSize: "1rem", fontWeight: "700" }}>
                      {borrowerProfiles[loan.borrower.toString()].fullName && borrowerProfiles[loan.borrower.toString()].fullName[0]
                        ? borrowerProfiles[loan.borrower.toString()].fullName[0]
                        : "Borrower Profile"}
                      {borrowerProfiles[loan.borrower.toString()].identityVerified && (
                        <span style={{ marginLeft: "8px", color: "#6ee7b7" }}>✓ Verified</span>
                      )}
                    </h4>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, fontSize: "0.9rem" }}>
                    {borrowerProfiles[loan.borrower.toString()].phoneNumber && (
                      <div style={{ color: "#cbd5e0" }}>
                        📞 <strong style={{ color: "white" }}>Phone:</strong> {borrowerProfiles[loan.borrower.toString()].phoneNumber[0].slice(0, 7)}***
                      </div>
                    )}
                    {borrowerProfiles[loan.borrower.toString()].employmentStatus && (
                      <div style={{ color: "#cbd5e0" }}>
                        💼 <strong style={{ color: "white" }}>Employment:</strong> {borrowerProfiles[loan.borrower.toString()].employmentStatus[0]}
                      </div>
                    )}
                    {borrowerProfiles[loan.borrower.toString()].monthlyIncome && (
                      <div style={{ color: "#cbd5e0" }}>
                        💰 <strong style={{ color: "white" }}>Income:</strong> {formatCurrency(Number(borrowerProfiles[loan.borrower.toString()].monthlyIncome[0]))}
                      </div>
                    )}
                    {borrowerProfiles[loan.borrower.toString()].bankAccount && (
                      <div style={{ color: "#cbd5e0" }}>
                        🏦 <strong style={{ color: "white" }}>Bank:</strong> ****{borrowerProfiles[loan.borrower.toString()].bankAccount[0].slice(-4)}
                      </div>
                    )}
                    {borrowerProfiles[loan.borrower.toString()].creditScore !== undefined && (
                      <div style={{ color: "#cbd5e0" }}>
                        ⭐ <strong style={{ color: "white" }}>Credit Score:</strong> {Number(borrowerProfiles[loan.borrower.toString()].creditScore)}/1000
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div style={{
                padding: 14,
                background: "rgba(255,255,255,0.05)",
                borderRadius: 8,
                marginBottom: 20,
                fontSize: "0.9em",
                color: "#cbd5e0",
                border: "1px solid #4a5568"
              }}>
                <div style={{ marginBottom: "6px" }}>
                  <strong style={{ color: "#60a5fa" }}>Borrower:</strong> <code style={{ color: "#a0aec0" }}>{loan.borrower.toString().slice(0, 30)}...</code>
                </div>
                <div>
                  <strong style={{ color: "#60a5fa" }}>Created:</strong> {new Date(Number(loan.createdAt) / 1000000).toLocaleDateString()}
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "12px", alignItems: "center" }}>
                <button
                  onClick={() => handleOpenConfirmModal(loan)}
                  disabled={fundingLoan === loan.id}
                  style={{
                    background: fundingLoan === loan.id ? "#4a5568" : "linear-gradient(45deg, #6ee7b7, #10b981)",
                    border: "none",
                    color: fundingLoan === loan.id ? "#a0aec0" : "#04201a",
                    padding: "14px 32px",
                    borderRadius: "10px",
                    fontSize: "1rem",
                    fontWeight: "700",
                    cursor: fundingLoan === loan.id ? "not-allowed" : "pointer",
                    minWidth: 180,
                    transition: "all 0.2s",
                    boxShadow: fundingLoan === loan.id ? "none" : "0 4px 15px rgba(110, 231, 183, 0.3)"
                  }}
                  onMouseOver={(e) => {
                    if (fundingLoan !== loan.id) {
                      e.target.style.transform = 'translateY(-2px)';
                      e.target.style.boxShadow = '0 6px 20px rgba(110, 231, 183, 0.4)';
                    }
                  }}
                  onMouseOut={(e) => {
                    if (fundingLoan !== loan.id) {
                      e.target.style.transform = 'translateY(0)';
                      e.target.style.boxShadow = '0 4px 15px rgba(110, 231, 183, 0.3)';
                    }
                  }}
                >
                  {fundingLoan === loan.id ? "⏳ Funding..." : "🚀 Fund Loan"}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Confirmation Modal */}
        {showConfirmModal && selectedLoan && (
          <div style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0, 0, 0, 0.8)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "20px"
          }}>
            <div style={{
              background: "linear-gradient(135deg, #1e3a5f 0%, #2d3748 100%)",
              border: "2px solid #6ee7b7",
              borderRadius: 20,
              padding: 32,
              maxWidth: 600,
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              boxShadow: "0 20px 60px rgba(0, 0, 0, 0.5)"
            }}>
              <div style={{ textAlign: "center", marginBottom: 24 }}>
                <div style={{ fontSize: "3rem", marginBottom: 12 }}>⚠️</div>
                <h2 style={{ margin: "0 0 8px 0", color: "white", fontSize: "1.8rem" }}>Confirm Loan Funding</h2>
                <p style={{ color: "#a0aec0", margin: 0 }}>Review borrower details before funding</p>
              </div>

              {/* Loan Summary */}
              <div style={{
                background: "rgba(110, 231, 183, 0.1)",
                border: "2px solid #6ee7b7",
                borderRadius: 12,
                padding: 20,
                marginBottom: 24
              }}>
                <div style={{ fontSize: "0.85rem", color: "#a0aec0", marginBottom: 8 }}>You are about to fund:</div>
                <div style={{ fontSize: "2rem", color: "#6ee7b7", fontWeight: "700", marginBottom: 8 }}>
                  {formatCurrency(selectedLoan.amount)}
                </div>
                <div style={{ color: "#fbbf24", fontSize: "1.1rem", fontWeight: "600" }}>
                  Expected Return: +{formatCurrency(Math.round(calculateReturn(selectedLoan) * 100))} ({((calculateReturn(selectedLoan) / (Number(selectedLoan.amount) / 100)) * 100).toFixed(1)}% ROI)
                </div>
              </div>

              {/* Borrower Details */}
              {borrowerProfiles[selectedLoan.borrower.toString()] && (
                <div style={{
                  background: "rgba(255,255,255,0.05)",
                  borderRadius: 12,
                  padding: 20,
                  marginBottom: 24
                }}>
                  <h3 style={{ margin: "0 0 16px 0", color: "white", fontSize: "1.2rem", display: "flex", alignItems: "center", gap: "8px" }}>
                    👤 {borrowerProfiles[selectedLoan.borrower.toString()].fullName && borrowerProfiles[selectedLoan.borrower.toString()].fullName[0]
                      ? borrowerProfiles[selectedLoan.borrower.toString()].fullName[0]
                      : "Borrower Details"}
                    {borrowerProfiles[selectedLoan.borrower.toString()].identityVerified && (
                      <span style={{ color: "#6ee7b7", fontSize: "1rem" }}>✅ Verified</span>
                    )}
                  </h3>
                  <div style={{ display: "grid", gap: 12, fontSize: "0.95rem" }}>
                    {borrowerProfiles[selectedLoan.borrower.toString()].phoneNumber && (
                      <div style={{ color: "#cbd5e0" }}>
                        📞 <strong style={{ color: "white" }}>Phone:</strong> {borrowerProfiles[selectedLoan.borrower.toString()].phoneNumber[0]}
                      </div>
                    )}
                    {borrowerProfiles[selectedLoan.borrower.toString()].employmentStatus && (
                      <div style={{ color: "#cbd5e0" }}>
                        💼 <strong style={{ color: "white" }}>Employment:</strong> {borrowerProfiles[selectedLoan.borrower.toString()].employmentStatus[0]}
                      </div>
                    )}
                    {borrowerProfiles[selectedLoan.borrower.toString()].monthlyIncome && (
                      <div style={{ color: "#cbd5e0" }}>
                        💰 <strong style={{ color: "white" }}>Monthly Income:</strong> {formatCurrency(Number(borrowerProfiles[selectedLoan.borrower.toString()].monthlyIncome[0]))}
                      </div>
                    )}
                    {borrowerProfiles[selectedLoan.borrower.toString()].bankAccount && (
                      <div style={{ color: "#cbd5e0" }}>
                        🏦 <strong style={{ color: "white" }}>Bank Account:</strong> ****{borrowerProfiles[selectedLoan.borrower.toString()].bankAccount[0].slice(-4)}
                      </div>
                    )}
                    {borrowerProfiles[selectedLoan.borrower.toString()].creditScore !== undefined && (
                      <div style={{ color: "#cbd5e0" }}>
                        ⭐ <strong style={{ color: "white" }}>Credit Score:</strong> {Number(borrowerProfiles[selectedLoan.borrower.toString()].creditScore)}/1000
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Loan Terms */}
              <div style={{
                background: "rgba(255,255,255,0.05)",
                borderRadius: 12,
                padding: 20,
                marginBottom: 24
              }}>
                <h3 style={{ margin: "0 0 16px 0", color: "white", fontSize: "1.2rem" }}>📋 Loan Terms</h3>
                <div style={{ display: "grid", gap: 12, fontSize: "0.95rem" }}>
                  <div style={{ color: "#cbd5e0" }}>
                    ⏱️ <strong style={{ color: "white" }}>Duration:</strong> {formatDuration(selectedLoan.duration)}
                  </div>
                  <div style={{ color: "#cbd5e0" }}>
                    📈 <strong style={{ color: "white" }}>Interest Rate:</strong> {formatInterestRate(selectedLoan.interestRate)} APR
                  </div>
                  <div style={{ color: "#cbd5e0" }}>
                    🛡️ <strong style={{ color: "white" }}>Collateral:</strong> {selectedLoan.collateralType === "NONE" ? "None (Unsecured)" : `${formatCollateralType(selectedLoan.collateralType)} (${formatCurrency(selectedLoan.collateralAmount)})`}
                  </div>
                  <div style={{ color: "#cbd5e0" }}>
                    ⚠️ <strong style={{ color: "white" }}>Risk Level:</strong> <span style={{ color: getRiskColor(selectedLoan.riskLevel), fontWeight: "700" }}>{selectedLoan.riskLevel}</span>
                  </div>
                </div>
              </div>

              {borrowerProfiles[selectedLoan.borrower.toString()]?.bankAccount && (
                <div style={{
                  background: "rgba(96, 165, 250, 0.1)",
                  border: "1px solid #60a5fa",
                  borderRadius: 8,
                  padding: 16,
                  marginBottom: 24,
                  fontSize: "0.9rem",
                  color: "#cbd5e0"
                }}>
                  💡 Funds will be disbursed to: <strong style={{ color: "#60a5fa" }}>****{borrowerProfiles[selectedLoan.borrower.toString()].bankAccount[0].slice(-4)}</strong>
                </div>
              )}

              {/* Action Buttons */}
              <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
                <button
                  onClick={() => {
                    setShowConfirmModal(false);
                    setSelectedLoan(null);
                  }}
                  style={{
                    background: "transparent",
                    border: "2px solid #4a5568",
                    color: "white",
                    padding: "12px 24px",
                    borderRadius: 10,
                    fontSize: "1rem",
                    fontWeight: "600",
                    cursor: "pointer",
                    transition: "all 0.2s"
                  }}
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleFundLoan(selectedLoan.id)}
                  style={{
                    background: "linear-gradient(45deg, #6ee7b7, #10b981)",
                    border: "none",
                    color: "#04201a",
                    padding: "12px 32px",
                    borderRadius: 10,
                    fontSize: "1rem",
                    fontWeight: "700",
                    cursor: "pointer",
                    transition: "all 0.2s",
                    boxShadow: "0 4px 15px rgba(110, 231, 183, 0.3)"
                  }}
                  onMouseOver={(e) => {
                    e.target.style.transform = 'translateY(-2px)';
                    e.target.style.boxShadow = '0 6px 20px rgba(110, 231, 183, 0.4)';
                  }}
                  onMouseOut={(e) => {
                    e.target.style.transform = 'translateY(0)';
                    e.target.style.boxShadow = '0 4px 15px rgba(110, 231, 183, 0.3)';
                  }}
                >
                  ✓ Confirm & Fund
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}