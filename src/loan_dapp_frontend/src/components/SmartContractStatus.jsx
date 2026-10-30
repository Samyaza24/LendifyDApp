// components/SmartContractStatus.jsx
import React, { useState, useEffect } from "react";
import { getActor, getPrincipal } from "../services/actor";
import { friendlyError } from "../utils/errors";

export default function SmartContractStatus({ loanId, loan }) {
  const [contractActions, setContractActions] = useState([]);
  const [collateralStatus, setCollateralStatus] = useState(null);
  const [repaymentSchedule, setRepaymentSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [copied, setCopied] = useState(null);

  useEffect(() => {
    loadSmartContractData();
  }, [loanId]);

  const loadSmartContractData = async () => {
    try {
      const actor = getActor();

      // Load smart contract actions
      const actions = await actor.getContractActions(BigInt(loanId));
      setContractActions(actions || []);

      // Load collateral status
      const collateral = await actor.getCollateralStatus(BigInt(loanId));
      if (collateral && collateral.length > 0) {
        setCollateralStatus(collateral[0]);
      }

      // Load repayment schedule
      const schedule = await actor.getRepaymentSchedule(BigInt(loanId));
      if (schedule && schedule.length > 0) {
        setRepaymentSchedule(schedule[0]);
      }
    } catch (err) {
      setLoadError(friendlyError(err, "Could not load the contract records."));
    } finally {
      setLoading(false);
    }
  };

  const formatTimestamp = (timestamp) => {
    const date = new Date(Number(timestamp) / 1000000);
    return date.toLocaleString();
  };

  const formatCurrency = (amount) => {
    const num = Number(amount);
    return `₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatReleaseCondition = (condition) => {
    switch (condition) {
      case "LOAN_REPAID": return "Loan Fully Repaid";
      case "LOAN_DEFAULTED": return "Loan Defaulted";
      case "LENDER_APPROVAL": return "Lender Manual Approval Required";
      case "TIME_BASED": return "Time-Based Automatic Release";
      default: return condition;
    }
  };

  // The escrow id the canister recorded for this loan. It is a bookkeeping label,
  // not an on-chain account: no funds are held anywhere.
  const formatVaultAddress = (escrowAddress) => escrowAddress;

  const copyToClipboard = (text, label) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(label);
      setTimeout(() => setCopied(null), 1500);
    }).catch(() => {});
  };

  const getActionIcon = (actionType) => {
    switch (actionType) {
      case "LOCK_COLLATERAL": return "🔒";
      case "CREATE_SCHEDULE": return "📅";
      case "APPLY_PENALTY": return "⚠️";
      case "LIQUIDATE": return "💰";
      case "RELEASE_COLLATERAL":
      case "RELEASE_FUNDS": return "🔓";
      default: return "⚡";
    }
  };

  const getActionLabel = (actionType) => {
    switch (actionType) {
      case "LOCK_COLLATERAL": return "Collateral Locked";
      case "CREATE_SCHEDULE": return "Repayment Schedule Created";
      case "APPLY_PENALTY": return "Late Charges Started";
      case "LIQUIDATE": return "Collateral Liquidated";
      case "RELEASE_COLLATERAL":
      case "RELEASE_FUNDS": return "Collateral Released";
      default: return actionType;
    }
  };

  const formatActionDetails = (details) => {
    let formattedDetails = details;

    // Format amount with currency
    const amountMatch = formattedDetails.match(/[Aa]mount:\s*(\d+)/);
    if (amountMatch) {
      const amount = parseInt(amountMatch[1]);
      const formattedAmount = formatCurrency(amount);
      formattedDetails = formattedDetails.replace(/[Aa]mount:\s*\d+/, `Amount: ${formattedAmount}`);
    }

    // Format Due timestamp to readable date
    const dueMatch = formattedDetails.match(/Due:\s*(\d+)/);
    if (dueMatch) {
      const timestamp = BigInt(dueMatch[1]);
      const formattedDate = formatTimestamp(timestamp);
      formattedDetails = formattedDetails.replace(/Due:\s*\d+/, `Due: ${formattedDate}`);
    }

    return formattedDetails;
  };

  if (loading) {
    return <div className="smart-contract-status">Loading smart contract data...</div>;
  }

  return (
    <div style={{ marginTop: 20 }}>
      {loadError && (
        <div style={{ marginBottom: 16, padding: 14, borderRadius: 10, border: '2px solid #f87171', background: 'rgba(248, 113, 113, 0.1)', color: '#fecaca' }}>
          {loadError}
          <button className="button" style={{ marginLeft: 12 }} onClick={() => { setLoadError(null); setLoading(true); loadSmartContractData(); }}>Retry</button>
        </div>
      )}
      {/* Contract Actions */}
      <div style={{
        padding: "20px",
        background: "linear-gradient(135deg, rgba(110, 231, 183, 0.15) 0%, rgba(16, 185, 129, 0.1) 100%)",
        border: "2px solid #6ee7b7",
        borderRadius: "12px",
        marginBottom: "20px"
      }}>
        <h4 style={{ color: "#6ee7b7", marginTop: 0, marginBottom: "16px", fontSize: "1.2rem", fontWeight: "700", display: "flex", alignItems: "center", gap: "8px" }}>
          <span>🔗</span> Smart Contract Actions
        </h4>
        {contractActions.length === 0 ? (
          <p style={{ color: "#a0aec0", fontStyle: "italic", margin: 0, padding: "16px", background: "rgba(255,255,255,0.05)", borderRadius: "8px" }}>
            No smart contract actions recorded yet.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {contractActions.map((action, index) => (
              <div key={index} style={{
                padding: "16px",
                background: action.success ? "rgba(110, 231, 183, 0.1)" : "rgba(248, 113, 113, 0.1)",
                border: `2px solid ${action.success ? "#6ee7b7" : "#f87171"}`,
                borderRadius: "10px",
                fontSize: "0.95rem"
              }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
                  <span style={{ fontSize: "1.5em" }}>{getActionIcon(action.actionType)}</span>
                  <span style={{ fontWeight: "700", color: "white", fontSize: "1.05rem" }}>{getActionLabel(action.actionType)}</span>
                </div>
                <div style={{ color: "#cbd5e0", fontSize: "0.95em", marginBottom: "6px" }}>
                  {formatActionDetails(action.details)}
                </div>
                <div style={{ color: "#a0aec0", fontSize: "0.85em" }}>
                  by {action.executedBy?.toString().slice(0, 20)}... at {formatTimestamp(action.executedAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Collateral Status */}
      {collateralStatus && (
        <div style={{
          padding: "20px",
          background: "linear-gradient(135deg, rgba(96, 165, 250, 0.15) 0%, rgba(59, 130, 246, 0.1) 100%)",
          border: "2px solid #60a5fa",
          borderRadius: "12px",
          marginBottom: "20px"
        }}>
          <h4 style={{ color: "#60a5fa", marginTop: 0, marginBottom: "16px", fontSize: "1.2rem", fontWeight: "700", display: "flex", alignItems: "center", gap: "8px" }}>
            <span>🏦</span> Collateral Record
          </h4>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", fontSize: "0.95rem", color: "white", marginBottom: "16px" }}>
            <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px", border: "1px solid #4a5568" }}>
              <div style={{ color: "#a0aec0", fontSize: "0.8rem", marginBottom: "4px" }}>Type</div>
              <div style={{ fontWeight: "700", color: "white" }}>{collateralStatus.collateralType}</div>
            </div>
            <div style={{ background: "rgba(110, 231, 183, 0.1)", padding: "12px", borderRadius: "8px", border: "1px solid #6ee7b7" }}>
              <div style={{ color: "#a0aec0", fontSize: "0.8rem", marginBottom: "4px" }}>Amount</div>
              <div style={{ fontWeight: "700", color: "#6ee7b7", fontSize: "1.1rem" }}>{formatCurrency(collateralStatus.collateralAmount)}</div>
            </div>
            <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px", border: "1px solid #4a5568" }}>
              <div style={{ color: "#a0aec0", fontSize: "0.8rem", marginBottom: "4px" }}>Status</div>
              <div style={{ fontWeight: "700", color: collateralStatus.isLocked ? "#fbbf24" : "#6ee7b7" }}>
                {collateralStatus.isLocked ? "🔒 Locked" : "🔓 Available"}
              </div>
            </div>
            <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px", border: "1px solid #4a5568" }}>
              <div style={{ color: "#a0aec0", fontSize: "0.8rem", marginBottom: "6px" }}>Record ID</div>
              <code
                onClick={() => copyToClipboard(collateralStatus.escrowAddress, 'Vault Contract ID')}
                style={{
                  backgroundColor: "rgba(96, 165, 250, 0.2)",
                  padding: "6px 10px",
                  borderRadius: "6px",
                  cursor: "pointer",
                  fontFamily: "monospace",
                  fontSize: "0.85em",
                  color: "#60a5fa",
                  border: "1px solid #60a5fa",
                  display: "inline-block",
                  transition: "all 0.2s",
                  fontWeight: "600"
                }}
                onMouseOver={(e) => {
                  e.target.style.backgroundColor = "rgba(96, 165, 250, 0.3)";
                  e.target.style.transform = "scale(1.02)";
                }}
                onMouseOut={(e) => {
                  e.target.style.backgroundColor = "rgba(96, 165, 250, 0.2)";
                  e.target.style.transform = "scale(1)";
                }}
                title="Click to copy"
              >
                {copied === 'Vault Contract ID' ? '✓ Copied' : <>{formatVaultAddress(collateralStatus.escrowAddress)} 📋</>}
              </code>
            </div>
          </div>
          <div style={{
            fontSize: "0.95rem",
            color: "white",
            padding: "12px",
            background: "rgba(255,255,255,0.05)",
            borderRadius: "8px",
            border: "1px solid #4a5568"
          }}>
            <strong style={{ color: "#60a5fa" }}>Release Condition:</strong> {formatReleaseCondition(collateralStatus.releaseCondition)}
          </div>
        </div>
      )}

      {/* Repayment Schedule */}
      {repaymentSchedule && (
        <div style={{
          padding: "20px",
          background: "linear-gradient(135deg, rgba(251, 191, 36, 0.15) 0%, rgba(245, 158, 11, 0.1) 100%)",
          border: "2px solid #fbbf24",
          borderRadius: "12px",
          marginBottom: "20px"
        }}>
          <h4 style={{ color: "#fbbf24", marginTop: 0, marginBottom: "16px", fontSize: "1.2rem", fontWeight: "700", display: "flex", alignItems: "center", gap: "8px" }}>
            <span>📅</span> Repayment Schedule
          </h4>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "16px" }}>
            <div style={{ background: "rgba(110, 231, 183, 0.1)", padding: "12px", borderRadius: "8px", border: "1px solid #6ee7b7" }}>
              <div style={{ color: "#a0aec0", fontSize: "0.8rem", marginBottom: "4px" }}>Total Amount</div>
              <div style={{ fontWeight: "700", color: "#6ee7b7", fontSize: "1.2rem" }}>{formatCurrency(repaymentSchedule.totalAmount)}</div>
            </div>
            <div style={{ background: "rgba(255,255,255,0.05)", padding: "12px", borderRadius: "8px", border: "1px solid #4a5568" }}>
              <div style={{ color: "#a0aec0", fontSize: "0.8rem", marginBottom: "4px" }}>Next Due</div>
              <div style={{ fontWeight: "600", color: "white", fontSize: "0.9rem" }}>{formatTimestamp(repaymentSchedule.nextDueDate)}</div>
            </div>
          </div>

          {repaymentSchedule.installments && repaymentSchedule.installments.length > 0 && (
            <div style={{ marginTop: "12px" }}>
              <div style={{ fontSize: "0.9rem", color: "#a0aec0", marginBottom: "12px", fontWeight: "600" }}>Installments:</div>
              {repaymentSchedule.installments.map((installment, index) => (
                <div key={index} style={{
                  padding: "12px 16px",
                  margin: "8px 0",
                  background: installment.isPaid
                    ? "rgba(110, 231, 183, 0.1)"
                    : installment.isOverdue
                      ? "rgba(248, 113, 113, 0.1)"
                      : "rgba(96, 165, 250, 0.1)",
                  border: `2px solid ${installment.isPaid ? "#6ee7b7" : installment.isOverdue ? "#f87171" : "#60a5fa"}`,
                  borderRadius: "8px",
                  fontSize: "0.9rem"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "white", flexWrap: "wrap", gap: "8px" }}>
                    <span style={{ fontWeight: "700", color: "#a0aec0" }}>#{index + 1}</span>
                    <span style={{ fontWeight: "700", color: "#6ee7b7", fontSize: "1rem" }}>{formatCurrency(installment.amount)}</span>
                    <span style={{ color: "#cbd5e0", fontSize: "0.85em" }}>{formatTimestamp(installment.dueDate)}</span>
                    <span style={{
                      fontWeight: "700",
                      color: installment.isPaid ? "#6ee7b7" : installment.isOverdue ? "#f87171" : "#60a5fa"
                    }}>
                      {installment.isPaid ? "✅ Paid" :
                        installment.isOverdue ? "❌ Overdue" : "⏳ Pending"}
                    </span>
                  </div>
                  {installment.penaltyApplied > 0 && (
                    <div style={{ color: "#f87171", fontSize: "0.85rem", marginTop: "8px", fontWeight: "700" }}>
                      ⚠️ Penalty: {formatCurrency(installment.penaltyApplied)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Smart Contract Features Info */}
      <div style={{
        padding: "20px",
        background: "linear-gradient(135deg, rgba(110, 231, 183, 0.15) 0%, rgba(16, 185, 129, 0.1) 100%)",
        border: "2px solid #6ee7b7",
        borderRadius: "12px",
        fontSize: "0.95rem",
        color: "white"
      }}>
        <div style={{ fontWeight: "700", marginBottom: "12px", color: "#6ee7b7", fontSize: "1.1rem", display: "flex", alignItems: "center", gap: "8px" }}>
          <span>✨</span> Smart Contract Features
        </div>
        <ul style={{ margin: "0", paddingLeft: "24px", lineHeight: "2", color: "#cbd5e0" }}>
          <li>Automatic collateral locking when funded</li>
          <li>Automated repayment schedule creation</li>
          <li>Overdue loans are flagged automatically once a day</li>
          <li>After the due date a late charge accrues daily (loan rate + 5% a year)</li>
          <li>The lender can claim the collateral 7 days after the due date</li>
          <li>Every step is recorded in the loan history</li>
        </ul>
      </div>
    </div>
  );
}