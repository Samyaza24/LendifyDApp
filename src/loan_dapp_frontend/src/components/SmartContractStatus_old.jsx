// components/SmartContractStatus.jsx
import React, { useState, useEffect } from "react";
import { getActor, getPrincipal } from "../services/actor";

export default function SmartContractStatus({ loanId, loan }) {
  const [contractActions, setContractActions] = useState([]);
  const [collateralStatus, setCollateralStatus] = useState(null);
  const [repaymentSchedule, setRepaymentSchedule] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSmartContractData();
  }, [loanId]);

  const loadSmartContractData = async () => {
    try {
      const actor = getActor();
      if (!actor) return;

      // Load smart contract data from the canister
      const contractDetails = await actor.getContractDetails(loan.id);
      if (contractDetails) {
        setContractActions(contractDetails.actions || []);
        setCollateralStatus(contractDetails.collateralStatus || null);
        setRepaymentSchedule(contractDetails.repaymentSchedule || null);
      }
    } catch (err) {
      console.error("Error loading smart contract data:", err);
    } finally {
      setLoading(false);
    }
  };

  const formatTimestamp = (timestamp) => {
    const date = new Date(Number(timestamp) / 1000000);
    return date.toLocaleString();
  };

  const formatCurrency = (amount) => {
    const num = Number(amount) / 100;
    return `₱${num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const getActionIcon = (actionType) => {
    switch (actionType) {
      case "LOCK_COLLATERAL": return "🔒";
      case "CREATE_SCHEDULE": return "📅";
      case "APPLY_PENALTY": return "⚠️";
      case "LIQUIDATE": return "🔥";
      case "RELEASE_FUNDS": return "💰";
      default: return "⚙️";
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case "ACTIVE": return "#10b981";
      case "FUNDED": return "#3b82f6";
      case "OVERDUE": return "#f59e0b";
      case "DEFAULTED": return "#ef4444";
      case "COMPLETED": return "#10b981";
      default: return "#6b7280";
    }
  };

  if (loading) {
    return (
      <div className="card">
        <h4>🔗 Smart Contract Status</h4>
        <div style={{ textAlign: "center", padding: "20px", color: "#6b7280" }}>
          Loading smart contract data...
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <h4>🔗 Smart Contract Status</h4>
      <p className="text-muted">Automated blockchain enforcement and tracking</p>

      {/* Loan Status */}
      <div style={{ 
        background: "#f9fafb", 
        border: "2px solid " + getStatusColor(loan.status), 
        borderRadius: "8px", 
        padding: "12px", 
        marginBottom: "16px" 
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <div style={{ 
            width: "12px", 
            height: "12px", 
            borderRadius: "50%", 
            backgroundColor: getStatusColor(loan.status) 
          }}></div>
          <strong style={{ color: "#111827" }}>Contract Status: {loan.status}</strong>
        </div>
      </div>

      {/* Collateral Escrow */}
      {collateralStatus && (
        <div style={{ marginBottom: "16px" }}>
          <h5 style={{ margin: "0 0 8px 0", color: "#374151" }}>🔒 Collateral Escrow</h5>
          <div style={{ background: "#f3f4f6", padding: "10px", borderRadius: "6px", fontSize: "0.9rem", color: "#374151" }}>
            <div><strong>Type:</strong> {collateralStatus.collateralType}</div>
            <div><strong>Amount:</strong> {formatCurrency(collateralStatus.collateralAmount)}</div>
            <div><strong>Status:</strong> {collateralStatus.isLocked ? "🔒 Locked" : "🔓 Released"}</div>
            <div><strong>Escrow Address:</strong> <code>{collateralStatus.escrowAddress}</code></div>
            <div><strong>Release Condition:</strong> {collateralStatus.releaseCondition}</div>
          </div>
        </div>
      )}

      {/* Repayment Schedule */}
      {repaymentSchedule && (
        <div style={{ marginBottom: "16px" }}>
          <h5 style={{ margin: "0 0 8px 0", color: "#374151" }}>📅 Repayment Schedule</h5>
          <div style={{ background: "#f3f4f6", padding: "10px", borderRadius: "6px", fontSize: "0.9rem", color: "#374151" }}>
            <div><strong>Total Amount:</strong> {formatCurrency(repaymentSchedule.totalAmount)}</div>
            <div><strong>Due Date:</strong> {formatTimestamp(repaymentSchedule.nextDueDate)}</div>
            {repaymentSchedule.installments.map((installment, index) => (
              <div key={index} style={{ marginTop: "8px", paddingTop: "8px", borderTop: "1px solid #e5e7eb" }}>
                <div><strong>Installment {installment.installmentNumber}:</strong></div>
                <div>Amount: {formatCurrency(installment.amount)}</div>
                <div>Status: {installment.isPaid ? "✅ Paid" : installment.isOverdue ? "❌ Overdue" : "⏳ Pending"}</div>
                {installment.penaltyApplied > 0 && (
                  <div style={{ color: "#ef4444" }}>Penalty: {formatCurrency(installment.penaltyApplied)}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Smart Contract Actions */}
      <div>
        <h5 style={{ margin: "0 0 8px 0", color: "#374151" }}>⚙️ Automated Actions</h5>
        {contractActions.length === 0 ? (
          <div style={{ color: "#6b7280", fontSize: "0.9rem", fontStyle: "italic" }}>
            No automated actions yet. Actions will appear when loan conditions trigger smart contract enforcement.
          </div>
        ) : (
          <div>
            {contractActions.map((action, index) => (
              <div key={index} style={{ 
                display: "flex", 
                gap: "12px", 
                padding: "8px", 
                background: action.success ? "#f0fdf4" : "#fef2f2",
                border: `1px solid ${action.success ? "#bbf7d0" : "#fecaca"}`,
                borderRadius: "6px", 
                marginBottom: "8px",
                fontSize: "0.85rem"
              }}>
                <div style={{ fontSize: "1.2rem" }}>{getActionIcon(action.actionType)}</div>
                <div style={{ flex: 1, color: "#374151" }}>
                  <div style={{ fontWeight: "600", marginBottom: "2px" }}>
                    {action.actionType.replace(/_/g, " ")}
                  </div>
                  <div style={{ marginBottom: "2px" }}>{action.details}</div>
                  <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>
                    {formatTimestamp(action.executedAt)} • Executed by {action.executedBy}
                  </div>
                </div>
                <div style={{ color: action.success ? "#10b981" : "#ef4444" }}>
                  {action.success ? "✅" : "❌"}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Smart Contract Features Info */}
      <div style={{ 
        marginTop: "16px", 
        padding: "12px", 
        background: "#e0f2fe", 
        borderRadius: "8px", 
        fontSize: "0.85rem",
        color: "#0c4a6e"
      }}>
        <div style={{ fontWeight: "600", marginBottom: "4px" }}>🔗 Smart Contract Features:</div>
        <ul style={{ margin: "4px 0", paddingLeft: "16px" }}>
          <li>Automatic collateral locking when funded</li>
          <li>Automated repayment schedule creation</li>
          <li>Real-time overdue payment detection</li>
          <li>Automatic penalty application (2% per day)</li>
          <li>Collateral liquidation after 7 days default</li>
          <li>Immutable transaction recording</li>
        </ul>
      </div>
    </div>
  );
}