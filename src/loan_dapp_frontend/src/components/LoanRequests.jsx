// components/LoanRequests.jsx
import React, { useEffect, useState } from "react";
import { getActor, getPrincipal } from "../services/actor";
import Toast from "./Toast";
import { verifyTotp } from "../utils/totp";
import { userService } from "../services/userService";
import { sha256Hex } from "../utils/hash";

export default function LoanRequests({ onLoanFunded }) {
  const [pendingLoans, setPendingLoans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fundingLoan, setFundingLoan] = useState(null);
  const [status, setStatus] = useState("");
  const [toast, setToast] = useState(null);
  const [borrowerProfiles, setBorrowerProfiles] = useState({});
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [selectedLoan, setSelectedLoan] = useState(null);
  const [showTotpModal, setShowTotpModal] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [totpMode, setTotpMode] = useState("totp"); // 'totp' or 'backup'
  const [verifyingTotp, setVerifyingTotp] = useState(false);
  const [totpError, setTotpError] = useState("");
  const [showCreditInfoModal, setShowCreditInfoModal] = useState(false);

  useEffect(() => {
    loadPendingLoans();
  }, []);

  const loadPendingLoans = async () => {
    try {
      const actor = getActor();
      if (!actor) {
        console.log('❌ LoanRequests: No actor available');
        return;
      }

      const myPrincipal = getPrincipal();
      console.log('🔍 LoanRequests: Loading loans for lender:', myPrincipal);

      // Get all loans and filter for PENDING status targeted at ME
      const allLoans = await actor.listAllLoans();
      console.log('📋 LoanRequests: Received all loans:', allLoans.length);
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
      console.log('✅ LoanRequests: Filtered to', pending.length, 'pending loans for me');
      setPendingLoans(pending);

      // OPTIMIZED: Load borrower profiles in parallel (batch load)
      const profiles = {};
      const uniqueBorrowers = [...new Set(pending.map(loan => loan.borrower.toString()))];

      // Load all profiles in parallel instead of sequentially
      const profilePromises = uniqueBorrowers.map(async (borrowerId) => {
        try {
          const borrowerPrincipal = pending.find(l => l.borrower.toString() === borrowerId).borrower;
          const profile = await actor.getAccount(borrowerPrincipal);
          if (profile && profile.length > 0) {
            return { borrowerId, profile: profile[0] };
          }
        } catch (err) {
          // Silently handle individual profile load errors
          return null;
        }
      });

      const profileResults = await Promise.all(profilePromises);
      profileResults.forEach(result => {
        if (result) {
          profiles[result.borrowerId] = result.profile;
        }
      });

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

  const handleConfirmFunding = async () => {
    // Check if TOTP is enabled
    const totpEnabled = await userService.isTotpEnabled();
    if (totpEnabled) {
      // Show TOTP verification modal
      setShowConfirmModal(false);
      setShowTotpModal(true);
      setTotpCode("");
      setTotpError("");
      setTotpMode("totp");
    } else {
      // Proceed without TOTP
      await handleFundLoan(selectedLoan.id);
    }
  };

  const handleTotpVerify = async () => {
    setVerifyingTotp(true);
    setTotpError("");

    try {
      let verified = false;

      if (totpMode === "totp") {
        // Verify TOTP code - fetch secret from backend
        const secret = await userService.getTotpSecretForVerification();
        if (!secret) {
          setTotpError("TOTP not set up properly");
          setVerifyingTotp(false);
          return;
        }
        verified = await verifyTotp(totpCode, secret);
        if (!verified) {
          setTotpError("Invalid code. Please try again.");
          setVerifyingTotp(false);
          return;
        }
      } else {
        // Verify backup code
        const codeHash = await sha256Hex(totpCode);
        verified = await userService.consumeTotpBackup(codeHash);
        if (!verified) {
          setTotpError("Invalid backup code or already used.");
          setVerifyingTotp(false);
          return;
        }
      }

      // TOTP verified, proceed with funding
      setShowTotpModal(false);
      setTotpCode("");
      await handleFundLoan(selectedLoan.id);
    } catch (err) {
      console.error("TOTP verification error:", err);
      setTotpError("Verification failed: " + String(err));
    } finally {
      setVerifyingTotp(false);
    }
  };

  const handleFundLoan = async (loanId) => {
    setFundingLoan(loanId);
    setStatus("");

    try {
      const actor = getActor();
      if (!actor) throw new Error("Actor not ready");

      const success = await actor.fundLoan(loanId);
      if (success) {
        const message = `SUCCESS! Loan funded! Both parties must now sign the agreement.`;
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ fontSize: '40px' }}>💰</div>
            <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Lend & Earn</h3>
          </div>
          <button
            aria-label="View credit scoring information"
            onClick={() => {
              setShowCreditInfoModal(true);
            }}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              background: 'rgba(110, 231, 183, 0.2)',
              border: '2px solid #6ee7b7',
              color: '#6ee7b7',
              fontSize: '1rem',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.2s'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = 'rgba(110, 231, 183, 0.3)';
              e.currentTarget.style.transform = 'scale(1.1)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = 'rgba(110, 231, 183, 0.2)';
              e.currentTarget.style.transform = 'scale(1)';
            }}
            title="Credit Scoring Info"
          >
            ?
          </button>
        </div>
        <div style={{
          textAlign: "center",
          padding: 60,
          background: "rgba(255,255,255,0.03)",
          borderRadius: "12px",
          border: "1px solid #4a5568"
        }}>
          <div style={{
            fontSize: "3em",
            marginBottom: 16,
            animation: "spin 2s linear infinite",
            display: "inline-block"
          }}>⏳</div>
          <style>{`
            @keyframes spin {
              from { transform: rotate(0deg); }
              to { transform: rotate(360deg); }
            }
          `}</style>
          <h4 style={{ margin: "0 0 12px 0", color: "white", fontSize: "1.3rem" }}>Loading Loan Requests...</h4>
          <p style={{ margin: 0, color: "#a0aec0", fontSize: "0.95rem" }}>
            Fetching opportunities from the blockchain...
          </p>
        </div>

        {/* Futuristic Scroll Modal - Credit Scoring Guide */}
        {showCreditInfoModal && (
          <>
            <style>
              {`
              @keyframes glowPulse {
                0%, 100% { box-shadow: 0 0 30px rgba(110, 231, 183, 0.4), 0 0 60px rgba(110, 231, 183, 0.2); }
                50% { box-shadow: 0 0 40px rgba(110, 231, 183, 0.6), 0 0 80px rgba(110, 231, 183, 0.3); }
              }
            `}
            </style>
            <div
              style={{
                position: "fixed",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                background: "rgba(0, 0, 0, 0.85)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 2000,
                padding: "20px"
              }}
              onClick={() => setShowCreditInfoModal(false)}
            >
              <div
                style={{
                  position: "relative",
                  maxWidth: "650px",
                  width: "100%",
                  maxHeight: "85vh",
                  background: "linear-gradient(180deg, #0a1929 0%, #1a2332 50%, #0a1929 100%)",
                  border: "3px solid #6ee7b7",
                  borderRadius: "40px",
                  boxShadow: "0 0 30px rgba(110, 231, 183, 0.4), 0 0 60px rgba(110, 231, 183, 0.2)",
                  animation: "glowPulse 3s infinite",
                  overflow: "hidden"
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div style={{
                  height: "30px",
                  background: "linear-gradient(180deg, rgba(110, 231, 183, 0.3) 0%, transparent 100%)",
                  borderBottom: "2px solid rgba(110, 231, 183, 0.5)",
                  position: "relative"
                }}>
                  <div style={{
                    position: "absolute",
                    top: 0,
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: "80%",
                    height: "15px",
                    background: "rgba(110, 231, 183, 0.1)",
                    borderRadius: "0 0 50% 50%"
                  }} />
                </div>

                <div style={{
                  padding: "30px 40px",
                  maxHeight: "calc(85vh - 80px)",
                  overflowY: "auto"
                }}>
                  <button
                    onClick={() => setShowCreditInfoModal(false)}
                    style={{
                      position: "absolute",
                      top: "40px",
                      right: "20px",
                      width: "36px",
                      height: "36px",
                      borderRadius: "50%",
                      background: "rgba(239, 68, 68, 0.2)",
                      border: "2px solid #ef4444",
                      color: "#ef4444",
                      fontSize: "1.4rem",
                      fontWeight: "bold",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      transition: "all 0.2s",
                      lineHeight: 1,
                      zIndex: 10
                    }}
                    onMouseOver={(e) => {
                      e.currentTarget.style.background = "rgba(239, 68, 68, 0.4)";
                      e.currentTarget.style.transform = "scale(1.1)";
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.background = "rgba(239, 68, 68, 0.2)";
                      e.currentTarget.style.transform = "scale(1)";
                    }}
                  >
                    ×
                  </button>

                  <div style={{ textAlign: "center", marginBottom: "30px" }}>
                    <h2 style={{
                      margin: "0 0 8px 0",
                      color: "#6ee7b7",
                      fontSize: "2rem",
                      textShadow: "0 0 20px rgba(110, 231, 183, 0.5)",
                      fontWeight: "700",
                      letterSpacing: "2px"
                    }}>CREDIT SCORING SYSTEM</h2>
                    <div style={{
                      color: "rgba(110, 231, 183, 0.7)",
                      fontSize: "0.9rem",
                      fontFamily: "monospace",
                      letterSpacing: "1px"
                    }}>System Algorithm v2.0</div>
                    <div style={{
                      width: "100px",
                      height: "2px",
                      background: "linear-gradient(90deg, transparent, #6ee7b7, transparent)",
                      margin: "15px auto 0",
                      boxShadow: "0 0 10px rgba(110, 231, 183, 0.5)"
                    }} />
                  </div>

                  <div style={{ color: "#e2e8f0", lineHeight: "1.8" }}>
                    <div style={{ marginBottom: "25px" }}>
                      <h3 style={{ color: "#6ee7b7", fontSize: "1.3rem", marginBottom: "12px", display: "flex", alignItems: "center", gap: "10px" }}>
                        <span style={{ fontSize: "1.5rem" }}>🎯</span> INITIAL RATING
                      </h3>
                      <div style={{
                        background: "rgba(110, 231, 183, 0.1)",
                        padding: "15px 20px",
                        borderRadius: "12px",
                        border: "1px solid rgba(110, 231, 183, 0.3)"
                      }}>
                        <div style={{ fontSize: "1.1rem" }}>Base Score: <span style={{ color: "#6ee7b7", fontWeight: "700", fontFamily: "monospace" }}>500 points</span></div>
                      </div>
                    </div>

                    <div style={{ marginBottom: "25px" }}>
                      <h3 style={{ color: "#6ee7b7", fontSize: "1.3rem", marginBottom: "12px", display: "flex", alignItems: "center", gap: "10px" }}>
                        <span style={{ fontSize: "1.5rem" }}>⬆️</span> SCORE BONUSES
                      </h3>
                      <ul style={{ margin: 0, paddingLeft: "20px" }}>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+100</strong> Identity Verification</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+100</strong> Employment Verification</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+100</strong> Income Verification</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+5</strong> Per On-Time Payment</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+50</strong> Loan Completion</li>
                      </ul>
                    </div>

                    <div style={{ marginBottom: "25px" }}>
                      <h3 style={{ color: "#fb923c", fontSize: "1.3rem", marginBottom: "12px", display: "flex", alignItems: "center", gap: "10px" }}>
                        <span style={{ fontSize: "1.5rem" }}>⬇️</span> SCORE PENALTIES
                      </h3>
                      <ul style={{ margin: 0, paddingLeft: "20px" }}>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#fb923c" }}>-20</strong> Late Payment (1-6 days)</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#fb923c" }}>-30</strong> Incomplete (Past due, still accepting payments)</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#fb923c" }}>-50</strong> Overdue (7+ days late)</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#ef4444" }}>-100</strong> Default (Marked by lender)</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#fb923c" }}>-10</strong> Loan Request Rejected</li>
                      </ul>
                    </div>

                    <div>
                      <h3 style={{ color: "#6ee7b7", fontSize: "1.3rem", marginBottom: "12px", display: "flex", alignItems: "center", gap: "10px" }}>
                        <span style={{ fontSize: "1.5rem" }}>📊</span> RATING TIERS
                      </h3>
                      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                        <div style={{
                          background: "rgba(16, 185, 129, 0.2)",
                          padding: "12px 20px",
                          borderRadius: "8px",
                          border: "1px solid rgba(16, 185, 129, 0.4)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}>
                          <span style={{ fontWeight: "700" }}>EXCELLENT</span>
                          <span style={{ fontFamily: "monospace", color: "#10b981" }}>800-1000</span>
                        </div>
                        <div style={{
                          background: "rgba(110, 231, 183, 0.2)",
                          padding: "12px 20px",
                          borderRadius: "8px",
                          border: "1px solid rgba(110, 231, 183, 0.4)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}>
                          <span style={{ fontWeight: "700" }}>GOOD</span>
                          <span style={{ fontFamily: "monospace", color: "#6ee7b7" }}>600-799</span>
                        </div>
                        <div style={{
                          background: "rgba(251, 146, 60, 0.2)",
                          padding: "12px 20px",
                          borderRadius: "8px",
                          border: "1px solid rgba(251, 146, 60, 0.4)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}>
                          <span style={{ fontWeight: "700" }}>FAIR</span>
                          <span style={{ fontFamily: "monospace", color: "#fb923c" }}>400-599</span>
                        </div>
                        <div style={{
                          background: "rgba(239, 68, 68, 0.2)",
                          padding: "12px 20px",
                          borderRadius: "8px",
                          border: "1px solid rgba(239, 68, 68, 0.4)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}>
                          <span style={{ fontWeight: "700" }}>POOR</span>
                          <span style={{ fontFamily: "monospace", color: "#ef4444" }}>0-399</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{
                  height: "30px",
                  background: "linear-gradient(0deg, rgba(110, 231, 183, 0.3) 0%, transparent 100%)",
                  borderTop: "2px solid rgba(110, 231, 183, 0.5)",
                  position: "relative"
                }}>
                  <div style={{
                    position: "absolute",
                    bottom: 0,
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: "80%",
                    height: "15px",
                    background: "rgba(110, 231, 183, 0.1)",
                    borderRadius: "50% 50% 0 0"
                  }} />
                </div>
              </div>
            </div>
          </>
        )}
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ fontSize: '40px' }}>💰</div>
            <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Lend & Earn</h3>
          </div>
          <button
            onClick={() => {
              setShowCreditInfoModal(true);
            }}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              background: 'rgba(110, 231, 183, 0.2)',
              border: '2px solid #6ee7b7',
              color: '#6ee7b7',
              fontSize: '1rem',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.2s'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = 'rgba(110, 231, 183, 0.3)';
              e.currentTarget.style.transform = 'scale(1.1)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = 'rgba(110, 231, 183, 0.2)';
              e.currentTarget.style.transform = 'scale(1)';
            }}
            title="Credit Scoring Info"
          >
            ?
          </button>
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

        {/* Futuristic Scroll Modal - Credit Scoring Guide */}
        {showCreditInfoModal && (
          <>
            <style>
              {`
              @keyframes glowPulse {
                0%, 100% { box-shadow: 0 0 30px rgba(110, 231, 183, 0.4), 0 0 60px rgba(110, 231, 183, 0.2); }
                50% { box-shadow: 0 0 40px rgba(110, 231, 183, 0.6), 0 0 80px rgba(110, 231, 183, 0.3); }
              }
            `}
            </style>
            <div
              style={{
                position: "fixed",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                background: "rgba(0, 0, 0, 0.85)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 2000,
                padding: "20px"
              }}
              onClick={() => setShowCreditInfoModal(false)}
            >
              <div
                style={{
                  position: "relative",
                  maxWidth: "650px",
                  width: "100%",
                  maxHeight: "85vh",
                  background: "linear-gradient(180deg, #0a1929 0%, #1a2332 50%, #0a1929 100%)",
                  border: "3px solid #6ee7b7",
                  borderRadius: "40px",
                  boxShadow: "0 0 30px rgba(110, 231, 183, 0.4), 0 0 60px rgba(110, 231, 183, 0.2)",
                  animation: "glowPulse 3s infinite",
                  overflow: "hidden"
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div style={{
                  height: "30px",
                  background: "linear-gradient(180deg, rgba(110, 231, 183, 0.3) 0%, transparent 100%)",
                  borderBottom: "2px solid rgba(110, 231, 183, 0.5)",
                  position: "relative"
                }}>
                  <div style={{
                    position: "absolute",
                    top: 0,
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: "80%",
                    height: "15px",
                    background: "rgba(110, 231, 183, 0.1)",
                    borderRadius: "0 0 50% 50%"
                  }} />
                </div>

                <div style={{
                  padding: "30px 40px",
                  maxHeight: "calc(85vh - 80px)",
                  overflowY: "auto"
                }}>
                  <button
                    onClick={() => setShowCreditInfoModal(false)}
                    style={{
                      position: "absolute",
                      top: "40px",
                      right: "20px",
                      width: "36px",
                      height: "36px",
                      borderRadius: "50%",
                      background: "rgba(239, 68, 68, 0.2)",
                      border: "2px solid #ef4444",
                      color: "#ef4444",
                      fontSize: "1.4rem",
                      fontWeight: "bold",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      transition: "all 0.2s",
                      lineHeight: 1,
                      zIndex: 10
                    }}
                    onMouseOver={(e) => {
                      e.currentTarget.style.background = "rgba(239, 68, 68, 0.4)";
                      e.currentTarget.style.transform = "scale(1.1)";
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.background = "rgba(239, 68, 68, 0.2)";
                      e.currentTarget.style.transform = "scale(1)";
                    }}
                  >
                    ×
                  </button>

                  <div style={{ textAlign: "center", marginBottom: "30px" }}>
                    <h2 style={{
                      margin: "0 0 8px 0",
                      color: "#6ee7b7",
                      fontSize: "2rem",
                      textShadow: "0 0 20px rgba(110, 231, 183, 0.5)",
                      fontWeight: "700",
                      letterSpacing: "2px"
                    }}>CREDIT SCORING SYSTEM</h2>
                    <div style={{
                      color: "rgba(110, 231, 183, 0.7)",
                      fontSize: "0.9rem",
                      fontFamily: "monospace",
                      letterSpacing: "1px"
                    }}>System Algorithm v2.0</div>
                    <div style={{
                      width: "100px",
                      height: "2px",
                      background: "linear-gradient(90deg, transparent, #6ee7b7, transparent)",
                      margin: "15px auto 0",
                      boxShadow: "0 0 10px rgba(110, 231, 183, 0.5)"
                    }} />
                  </div>

                  <div style={{ color: "#e2e8f0", lineHeight: "1.8" }}>
                    <div style={{ marginBottom: "25px" }}>
                      <h3 style={{ color: "#6ee7b7", fontSize: "1.3rem", marginBottom: "12px", display: "flex", alignItems: "center", gap: "10px" }}>
                        <span style={{ fontSize: "1.5rem" }}>🎯</span> INITIAL RATING
                      </h3>
                      <div style={{
                        background: "rgba(110, 231, 183, 0.1)",
                        padding: "15px 20px",
                        borderRadius: "12px",
                        border: "1px solid rgba(110, 231, 183, 0.3)"
                      }}>
                        <div style={{ fontSize: "1.1rem" }}>Base Score: <span style={{ color: "#6ee7b7", fontWeight: "700", fontFamily: "monospace" }}>500 points</span></div>
                      </div>
                    </div>

                    <div style={{ marginBottom: "25px" }}>
                      <h3 style={{ color: "#6ee7b7", fontSize: "1.3rem", marginBottom: "12px", display: "flex", alignItems: "center", gap: "10px" }}>
                        <span style={{ fontSize: "1.5rem" }}>⬆️</span> SCORE BONUSES
                      </h3>
                      <ul style={{ margin: 0, paddingLeft: "20px" }}>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+100</strong> Identity Verification</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+100</strong> Employment Verification</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+100</strong> Income Verification</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+5</strong> Per On-Time Payment</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#6ee7b7" }}>+50</strong> Loan Completion</li>
                      </ul>
                    </div>

                    <div style={{ marginBottom: "25px" }}>
                      <h3 style={{ color: "#fb923c", fontSize: "1.3rem", marginBottom: "12px", display: "flex", alignItems: "center", gap: "10px" }}>
                        <span style={{ fontSize: "1.5rem" }}>⬇️</span> SCORE PENALTIES
                      </h3>
                      <ul style={{ margin: 0, paddingLeft: "20px" }}>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#fb923c" }}>-20</strong> Late Payment (1-6 days)</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#fb923c" }}>-30</strong> Incomplete (Past due, still accepting payments)</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#fb923c" }}>-50</strong> Overdue (7+ days late)</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#ef4444" }}>-100</strong> Default (Marked by lender)</li>
                        <li style={{ marginBottom: "8px" }}><strong style={{ color: "#fb923c" }}>-10</strong> Loan Request Rejected</li>
                      </ul>
                    </div>

                    <div>
                      <h3 style={{ color: "#6ee7b7", fontSize: "1.3rem", marginBottom: "12px", display: "flex", alignItems: "center", gap: "10px" }}>
                        <span style={{ fontSize: "1.5rem" }}>📊</span> RATING TIERS
                      </h3>
                      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                        <div style={{
                          background: "rgba(16, 185, 129, 0.2)",
                          padding: "12px 20px",
                          borderRadius: "8px",
                          border: "1px solid rgba(16, 185, 129, 0.4)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}>
                          <span style={{ fontWeight: "700" }}>EXCELLENT</span>
                          <span style={{ fontFamily: "monospace", color: "#10b981" }}>800-1000</span>
                        </div>
                        <div style={{
                          background: "rgba(110, 231, 183, 0.2)",
                          padding: "12px 20px",
                          borderRadius: "8px",
                          border: "1px solid rgba(110, 231, 183, 0.4)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}>
                          <span style={{ fontWeight: "700" }}>GOOD</span>
                          <span style={{ fontFamily: "monospace", color: "#6ee7b7" }}>600-799</span>
                        </div>
                        <div style={{
                          background: "rgba(251, 146, 60, 0.2)",
                          padding: "12px 20px",
                          borderRadius: "8px",
                          border: "1px solid rgba(251, 146, 60, 0.4)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}>
                          <span style={{ fontWeight: "700" }}>FAIR</span>
                          <span style={{ fontFamily: "monospace", color: "#fb923c" }}>400-599</span>
                        </div>
                        <div style={{
                          background: "rgba(239, 68, 68, 0.2)",
                          padding: "12px 20px",
                          borderRadius: "8px",
                          border: "1px solid rgba(239, 68, 68, 0.4)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}>
                          <span style={{ fontWeight: "700" }}>POOR</span>
                          <span style={{ fontFamily: "monospace", color: "#ef4444" }}>0-399</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{
                  height: "30px",
                  background: "linear-gradient(0deg, rgba(110, 231, 183, 0.3) 0%, transparent 100%)",
                  borderTop: "2px solid rgba(110, 231, 183, 0.5)",
                  position: "relative"
                }}>
                  <div style={{
                    position: "absolute",
                    bottom: 0,
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: "80%",
                    height: "15px",
                    background: "rgba(110, 231, 183, 0.1)",
                    borderRadius: "50% 50% 0 0"
                  }} />
                </div>
              </div>
            </div>
          </>
        )}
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ fontSize: '40px' }}>💰</div>
            <h3 style={{ margin: 0, fontSize: '1.75rem', color: 'white', fontWeight: '700' }}>Lend & Earn</h3>
          </div>
          <button
            onClick={() => setShowCreditInfoModal(true)}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              background: 'rgba(110, 231, 183, 0.2)',
              border: '2px solid #6ee7b7',
              color: '#6ee7b7',
              fontSize: '1rem',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 0.2s'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = 'rgba(110, 231, 183, 0.3)';
              e.currentTarget.style.transform = 'scale(1.1)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = 'rgba(110, 231, 183, 0.2)';
              e.currentTarget.style.transform = 'scale(1)';
            }}
            title="Credit Scoring Info"
          >
            ?
          </button>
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
                    {borrowerProfiles[loan.borrower.toString()].phoneNumber && borrowerProfiles[loan.borrower.toString()].phoneNumber.length > 0 && borrowerProfiles[loan.borrower.toString()].phoneNumber[0] && (
                      <div style={{ color: "#cbd5e0" }}>
                        📞 <strong style={{ color: "white" }}>Phone:</strong> {borrowerProfiles[loan.borrower.toString()].phoneNumber[0].slice(0, 7)}***
                      </div>
                    )}
                    {borrowerProfiles[loan.borrower.toString()].employmentStatus && borrowerProfiles[loan.borrower.toString()].employmentStatus.length > 0 && borrowerProfiles[loan.borrower.toString()].employmentStatus[0] && (
                      <div style={{ color: "#cbd5e0" }}>
                        💼 <strong style={{ color: "white" }}>Employment:</strong> {borrowerProfiles[loan.borrower.toString()].employmentStatus[0]}
                      </div>
                    )}
                    {borrowerProfiles[loan.borrower.toString()].monthlyIncome && borrowerProfiles[loan.borrower.toString()].monthlyIncome.length > 0 && borrowerProfiles[loan.borrower.toString()].monthlyIncome[0] && (
                      <div style={{ color: "#cbd5e0" }}>
                        💰 <strong style={{ color: "white" }}>Income:</strong> {formatCurrency(Number(borrowerProfiles[loan.borrower.toString()].monthlyIncome[0]))}
                      </div>
                    )}
                    {borrowerProfiles[loan.borrower.toString()].bankAccount && borrowerProfiles[loan.borrower.toString()].bankAccount.length > 0 && borrowerProfiles[loan.borrower.toString()].bankAccount[0] && (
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
            <div
              role="dialog"
              aria-labelledby="confirm-modal-title"
              aria-modal="true"
              style={{
                background: "linear-gradient(135deg, #1e3a5f 0%, #2d3748 100%)",
                border: "2px solid #6ee7b7",
                borderRadius: 20,
                padding: "24px",
                maxWidth: "min(600px, calc(100vw - 40px))",
                width: "100%",
                maxHeight: "90vh",
                overflowY: "auto",
                boxShadow: "0 20px 60px rgba(0, 0, 0, 0.5)"
              }}>
              <div style={{ textAlign: "center", marginBottom: 24 }}>
                <div style={{ fontSize: "3rem", marginBottom: 12 }} aria-hidden="true">⚠️</div>
                <h2 id="confirm-modal-title" style={{ margin: "0 0 8px 0", color: "white", fontSize: "1.8rem" }}>Confirm Loan Funding</h2>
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
                    {borrowerProfiles[selectedLoan.borrower.toString()].phoneNumber && borrowerProfiles[selectedLoan.borrower.toString()].phoneNumber.length > 0 && borrowerProfiles[selectedLoan.borrower.toString()].phoneNumber[0] && (
                      <div style={{ color: "#cbd5e0" }}>
                        📞 <strong style={{ color: "white" }}>Phone:</strong> {borrowerProfiles[selectedLoan.borrower.toString()].phoneNumber[0]}
                      </div>
                    )}
                    {borrowerProfiles[selectedLoan.borrower.toString()].employmentStatus && borrowerProfiles[selectedLoan.borrower.toString()].employmentStatus.length > 0 && borrowerProfiles[selectedLoan.borrower.toString()].employmentStatus[0] && (
                      <div style={{ color: "#cbd5e0" }}>
                        💼 <strong style={{ color: "white" }}>Employment:</strong> {borrowerProfiles[selectedLoan.borrower.toString()].employmentStatus[0]}
                      </div>
                    )}
                    {borrowerProfiles[selectedLoan.borrower.toString()].monthlyIncome && borrowerProfiles[selectedLoan.borrower.toString()].monthlyIncome.length > 0 && borrowerProfiles[selectedLoan.borrower.toString()].monthlyIncome[0] && (
                      <div style={{ color: "#cbd5e0" }}>
                        💰 <strong style={{ color: "white" }}>Monthly Income:</strong> {formatCurrency(Number(borrowerProfiles[selectedLoan.borrower.toString()].monthlyIncome[0]))}
                      </div>
                    )}
                    {borrowerProfiles[selectedLoan.borrower.toString()].bankAccount && borrowerProfiles[selectedLoan.borrower.toString()].bankAccount.length > 0 && borrowerProfiles[selectedLoan.borrower.toString()].bankAccount[0] && (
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
                  💡 Funds will be disbursed to: <strong style={{ color: "#60a5fa" }}>
                    {borrowerProfiles[selectedLoan.borrower.toString()].bankAccount &&
                      borrowerProfiles[selectedLoan.borrower.toString()].bankAccount.length > 0 &&
                      borrowerProfiles[selectedLoan.borrower.toString()].bankAccount[0]
                      ? `****${borrowerProfiles[selectedLoan.borrower.toString()].bankAccount[0].slice(-4)}`
                      : "Bank account not provided"}
                  </strong>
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
                  onClick={handleConfirmFunding}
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

        {/* TOTP Verification Modal */}
        {showTotpModal && selectedLoan && (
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
            zIndex: 1001,
            padding: "20px"
          }}>
            <div
              role="dialog"
              aria-labelledby="totp-modal-title"
              aria-modal="true"
              style={{
                background: "linear-gradient(135deg, #1e3a5f 0%, #2d3748 100%)",
                border: "2px solid #6ee7b7",
                borderRadius: 20,
                padding: "24px",
                maxWidth: "min(500px, calc(100vw - 40px))",
                width: "100%",
                boxShadow: "0 20px 60px rgba(0, 0, 0, 0.5)"
              }}>
              <div style={{ textAlign: "center", marginBottom: 24 }}>
                <div style={{ fontSize: "3rem", marginBottom: 12 }} aria-hidden="true">🔐</div>
                <h2 id="totp-modal-title" style={{ margin: "0 0 8px 0", color: "white", fontSize: "1.8rem" }}>2FA Verification Required</h2>
                <p style={{ color: "#a0aec0", margin: 0 }}>Enter your authenticator code to fund this loan</p>
              </div>

              {/* Loan Amount Display */}
              <div style={{
                background: "rgba(110, 231, 183, 0.1)",
                border: "2px solid #6ee7b7",
                borderRadius: 12,
                padding: 16,
                marginBottom: 24,
                textAlign: "center"
              }}>
                <div style={{ fontSize: "0.85rem", color: "#a0aec0", marginBottom: 4 }}>Funding Amount</div>
                <div style={{ fontSize: "1.8rem", color: "#6ee7b7", fontWeight: "700" }}>
                  {formatCurrency(selectedLoan.amount)}
                </div>
              </div>

              {/* TOTP Input */}
              <div style={{ marginBottom: 24 }}>
                <label style={{ display: "block", color: "white", marginBottom: 8, fontWeight: "600" }}>
                  {totpMode === "totp" ? "Authenticator Code" : "Backup Code"}
                </label>
                <input
                  type="text"
                  value={totpCode}
                  onChange={(e) => {
                    setTotpCode(e.target.value);
                    setTotpError("");
                  }}
                  placeholder={totpMode === "totp" ? "XXXXXX" : "Enter backup code"}
                  maxLength={totpMode === "totp" ? 6 : 64}
                  autoFocus
                  onKeyPress={(e) => {
                    if (e.key === "Enter" && totpCode.length >= 6) {
                      handleTotpVerify();
                    }
                  }}
                  style={{
                    width: "100%",
                    padding: "16px",
                    fontSize: totpMode === "totp" ? "1.8rem" : "1rem",
                    textAlign: "center",
                    letterSpacing: totpMode === "totp" ? "0.5em" : "normal",
                    border: totpError ? "2px solid #ef4444" : "2px solid #4a5568",
                    borderRadius: 12,
                    background: "rgba(255,255,255,0.05)",
                    color: "white",
                    outline: "none",
                    transition: "border 0.2s"
                  }}
                />
                {totpError && (
                  <div style={{
                    color: "#ef4444",
                    fontSize: "0.9rem",
                    marginTop: 8,
                    textAlign: "center"
                  }}>
                    {totpError}
                  </div>
                )}
              </div>

              {/* Toggle between TOTP and Backup */}
              <div style={{ textAlign: "center", marginBottom: 24 }}>
                {totpMode === "totp" ? (
                  <button
                    onClick={() => {
                      setTotpMode("backup");
                      setTotpCode("");
                      setTotpError("");
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#60a5fa",
                      fontSize: "0.9rem",
                      cursor: "pointer",
                      textDecoration: "underline"
                    }}
                  >
                    Use a backup code
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setTotpMode("totp");
                      setTotpCode("");
                      setTotpError("");
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#60a5fa",
                      fontSize: "0.9rem",
                      cursor: "pointer",
                      textDecoration: "underline"
                    }}
                  >
                    Use authenticator code
                  </button>
                )}
              </div>

              {/* Action Buttons */}
              <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
                <button
                  onClick={() => {
                    setShowTotpModal(false);
                    setShowConfirmModal(true);
                    setTotpCode("");
                    setTotpError("");
                  }}
                  disabled={verifyingTotp}
                  style={{
                    background: "transparent",
                    border: "2px solid #4a5568",
                    color: verifyingTotp ? "#4a5568" : "white",
                    padding: "12px 24px",
                    borderRadius: 10,
                    fontSize: "1rem",
                    fontWeight: "600",
                    cursor: verifyingTotp ? "not-allowed" : "pointer",
                    transition: "all 0.2s"
                  }}
                >
                  ← Back
                </button>
                <button
                  onClick={handleTotpVerify}
                  disabled={verifyingTotp || totpCode.length < 6}
                  style={{
                    background: (verifyingTotp || totpCode.length < 6) ? "#4a5568" : "linear-gradient(45deg, #6ee7b7, #10b981)",
                    border: "none",
                    color: (verifyingTotp || totpCode.length < 6) ? "#a0aec0" : "#04201a",
                    padding: "12px 32px",
                    borderRadius: 10,
                    fontSize: "1rem",
                    fontWeight: "700",
                    cursor: (verifyingTotp || totpCode.length < 6) ? "not-allowed" : "pointer",
                    transition: "all 0.2s",
                    boxShadow: (verifyingTotp || totpCode.length < 6) ? "none" : "0 4px 15px rgba(110, 231, 183, 0.3)"
                  }}
                >
                  {verifyingTotp ? "Verifying..." : "Verify & Fund"}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>

      {/* Futuristic Scroll Modal - Global (appears for all states) */}
      {showCreditInfoModal && (
        <>
          <style>
            {`
              @keyframes glowPulse {
                0%, 100% { box-shadow: 0 0 30px rgba(110, 231, 183, 0.4), 0 0 60px rgba(110, 231, 183, 0.2); }
                50% { box-shadow: 0 0 40px rgba(110, 231, 183, 0.6), 0 0 80px rgba(110, 231, 183, 0.3); }
              }
            `}
          </style>
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: "rgba(0, 0, 0, 0.85)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 2000,
              padding: "20px"
            }}
            onClick={() => setShowCreditInfoModal(false)}
          >
            {/* Scroll Container */}
            <div
              role="dialog"
              aria-labelledby="credit-modal-title"
              aria-describedby="credit-modal-description"
              style={{
                position: "relative",
                maxWidth: "650px",
                width: "calc(100% - 40px)",
                maxHeight: "85vh",
                background: "linear-gradient(180deg, #0a1929 0%, #1a2332 50%, #0a1929 100%)",
                border: "3px solid #6ee7b7",
                borderRadius: "40px",
                boxShadow: "0 0 30px rgba(110, 231, 183, 0.4), 0 0 60px rgba(110, 231, 183, 0.2)",
                animation: "glowPulse 3s infinite",
                overflow: "hidden"
              }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setShowCreditInfoModal(false);
                }
              }}
              tabIndex={-1}
            >
              {/* Rolled Top Edge */}
              <div style={{
                height: "30px",
                background: "linear-gradient(180deg, rgba(110, 231, 183, 0.3) 0%, transparent 100%)",
                borderBottom: "2px solid rgba(110, 231, 183, 0.5)",
                position: "relative"
              }}>
                <div style={{
                  position: "absolute",
                  top: 0,
                  left: "50%",
                  transform: "translateX(-50%)",
                  width: "80%",
                  height: "15px",
                  background: "rgba(110, 231, 183, 0.1)",
                  borderRadius: "0 0 50% 50%"
                }} />
              </div>

              {/* Scrollable Content */}
              <div style={{
                padding: "30px 40px",
                maxHeight: "calc(85vh - 80px)",
                overflowY: "auto"
              }}>
                {/* Close Button */}
                <button
                  onClick={() => setShowCreditInfoModal(false)}
                  style={{
                    position: "absolute",
                    top: "40px",
                    right: "20px",
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    background: "rgba(239, 68, 68, 0.2)",
                    border: "2px solid #ef4444",
                    color: "#ef4444",
                    fontSize: "1.4rem",
                    fontWeight: "bold",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    transition: "all 0.2s",
                    lineHeight: 1,
                    zIndex: 10
                  }}
                  onMouseOver={(e) => {
                    e.currentTarget.style.background = "rgba(239, 68, 68, 0.4)";
                    e.currentTarget.style.transform = "scale(1.1)";
                  }}
                  onMouseOut={(e) => {
                    e.currentTarget.style.background = "rgba(239, 68, 68, 0.2)";
                    e.currentTarget.style.transform = "scale(1)";
                  }}
                >
                  ×
                </button>

                {/* Header with System Message Style */}
                <div style={{ textAlign: "center", marginBottom: 30 }}>
                  <div style={{
                    fontSize: "3rem",
                    marginBottom: 12,
                    filter: "drop-shadow(0 0 10px rgba(110, 231, 183, 0.6))"
                  }} aria-hidden="true">⭐</div>
                  <h2 id="credit-modal-title" style={{
                    margin: "0 0 8px 0",
                    color: "#6ee7b7",
                    fontSize: "1.8rem",
                    fontWeight: "700",
                    textShadow: "0 0 10px rgba(110, 231, 183, 0.5)",
                    letterSpacing: "1px"
                  }}>
                    CREDIT SCORING SYSTEM
                  </h2>
                  <div style={{
                    display: "inline-block",
                    padding: "4px 16px",
                    background: "rgba(110, 231, 183, 0.1)",
                    border: "1px solid rgba(110, 231, 183, 0.3)",
                    borderRadius: "20px",
                    color: "#6ee7b7",
                    fontSize: "0.75rem",
                    letterSpacing: "2px",
                    fontWeight: "600"
                  }}>
                    SYSTEM MESSAGE
                  </div>
                </div>

                {/* Content Sections with Futuristic Styling */}
                <div id="credit-modal-description">
                  <div style={{ background: "rgba(110, 231, 183, 0.05)", border: "2px solid rgba(110, 231, 183, 0.3)", borderRadius: 12, padding: 18, marginBottom: 16 }}>
                    <h3 style={{ margin: "0 0 10px 0", color: "#6ee7b7", fontSize: "1.1rem", fontWeight: "700", letterSpacing: "0.5px" }}>
                      🎯 STARTING SCORE
                    </h3>
                    <p style={{ color: "#cbd5e0", margin: 0, fontSize: "0.9rem", lineHeight: "1.6" }}>
                      New users initialize with <strong style={{ color: "#6ee7b7" }}>500 points</strong> (max: 1000).
                    </p>
                  </div>

                  <div style={{ background: "rgba(110, 231, 183, 0.05)", border: "2px solid rgba(110, 231, 183, 0.3)", borderRadius: 12, padding: 18, marginBottom: 16 }}>
                    <h3 style={{ margin: "0 0 14px 0", color: "#6ee7b7", fontSize: "1.1rem", fontWeight: "700", letterSpacing: "0.5px" }}>
                      ✅ SCORE INCREASES
                    </h3>
                    <div style={{ fontSize: "0.85rem", color: "#cbd5e0", lineHeight: "1.8" }}>
                      <div style={{ marginBottom: 8 }}><span style={{ color: "#6ee7b7" }}>▸</span> <strong>Identity Verified:</strong> +100</div>
                      <div style={{ marginBottom: 8 }}><span style={{ color: "#6ee7b7" }}>▸</span> <strong>Full-time Employment:</strong> +100 (+50 part-time)</div>
                      <div style={{ marginBottom: 8 }}><span style={{ color: "#6ee7b7" }}>▸</span> <strong>High Income:</strong> +100 ({'>'}₱20k) | +50 ({'>'}₱10k)</div>
                      <div style={{ marginBottom: 8 }}><span style={{ color: "#6ee7b7" }}>▸</span> <strong>On-Time Payment:</strong> +5 each</div>
                      <div><span style={{ color: "#6ee7b7" }}>▸</span> <strong>Loan Completed:</strong> +50</div>
                    </div>
                  </div>

                  <div style={{ background: "rgba(239, 68, 68, 0.05)", border: "2px solid rgba(239, 68, 68, 0.3)", borderRadius: 12, padding: 18, marginBottom: 16 }}>
                    <h3 style={{ margin: "0 0 14px 0", color: "#ef4444", fontSize: "1.1rem", fontWeight: "700", letterSpacing: "0.5px" }}>
                      ❌ SCORE DECREASES
                    </h3>
                    <div style={{ fontSize: "0.85rem", color: "#cbd5e0", lineHeight: "1.8" }}>
                      <div style={{ marginBottom: 8 }}><span style={{ color: "#ef4444" }}>▸</span> <strong>Late Payment:</strong> -20 each</div>
                      <div style={{ marginBottom: 8 }}><span style={{ color: "#ef4444" }}>▸</span> <strong>Incomplete (Past Due):</strong> -30</div>
                      <div style={{ marginBottom: 8 }}><span style={{ color: "#ef4444" }}>▸</span> <strong>7+ Days Overdue:</strong> -50</div>
                      <div style={{ marginBottom: 8 }}><span style={{ color: "#ef4444" }}>▸</span> <strong style={{ color: "#ef4444" }}>Loan Default:</strong> <span style={{ color: "#ef4444", fontWeight: "bold" }}>-100</span></div>
                      <div><span style={{ color: "#ef4444" }}>▸</span> <strong>Payment Rejected:</strong> -10</div>
                    </div>
                  </div>

                  <div style={{ background: "rgba(96, 165, 250, 0.05)", border: "2px solid rgba(96, 165, 250, 0.3)", borderRadius: 12, padding: 18 }}>
                    <h3 style={{ margin: "0 0 14px 0", color: "#60a5fa", fontSize: "1.1rem", fontWeight: "700", letterSpacing: "0.5px" }}>
                      📊 SCORE RANGES
                    </h3>
                    <div style={{ display: "grid", gap: 10, fontSize: "0.9rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 12px", background: "rgba(110, 231, 183, 0.1)", borderRadius: 8 }}>
                        <span style={{ color: "white", fontWeight: "700" }}>800-1000</span>
                        <span style={{ color: "#6ee7b7", fontWeight: "600" }}>EXCELLENT</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 12px", background: "rgba(96, 165, 250, 0.1)", borderRadius: 8 }}>
                        <span style={{ color: "white", fontWeight: "700" }}>600-799</span>
                        <span style={{ color: "#60a5fa", fontWeight: "600" }}>GOOD</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 12px", background: "rgba(251, 191, 36, 0.1)", borderRadius: 8 }}>
                        <span style={{ color: "white", fontWeight: "700" }}>400-599</span>
                        <span style={{ color: "#fbbf24", fontWeight: "600" }}>FAIR</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 12px", background: "rgba(239, 68, 68, 0.1)", borderRadius: 8 }}>
                        <span style={{ color: "white", fontWeight: "700" }}>0-399</span>
                        <span style={{ color: "#ef4444", fontWeight: "600" }}>POOR</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Rolled Bottom Edge */}
              <div style={{
                height: "30px",
                background: "linear-gradient(0deg, rgba(110, 231, 183, 0.3) 0%, transparent 100%)",
                borderTop: "2px solid rgba(110, 231, 183, 0.5)",
                position: "relative"
              }}>
                <div style={{
                  position: "absolute",
                  bottom: 0,
                  left: "50%",
                  transform: "translateX(-50%)",
                  width: "80%",
                  height: "15px",
                  background: "rgba(110, 231, 183, 0.1)",
                  borderRadius: "50% 50% 0 0"
                }} />
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}