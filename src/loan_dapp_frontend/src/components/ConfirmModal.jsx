// components/ConfirmModal.jsx
import React from "react";

export default function ConfirmModal({ message, onConfirm, onCancel }) {
  return (
    <>
      {/* Backdrop */}
      <div style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "rgba(0, 0, 0, 0.5)",
        zIndex: 9998,
        animation: "fadeIn 0.2s ease-out"
      }} onClick={onCancel} />
      
      {/* Modal */}
      <div style={{
        position: "fixed",
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        backgroundColor: "white",
        padding: "32px",
        borderRadius: "12px",
        boxShadow: "0 20px 60px rgba(0, 0, 0, 0.3)",
        zIndex: 9999,
        minWidth: "400px",
        maxWidth: "500px",
        animation: "modalSlideIn 0.3s ease-out"
      }}>
        <div style={{
          fontSize: "1.8em",
          marginBottom: "16px",
          textAlign: "center"
        }}>
          ⚠️
        </div>
        <div style={{
          fontSize: "1.1em",
          fontWeight: "600",
          color: "#111827",
          marginBottom: "24px",
          lineHeight: "1.5",
          textAlign: "center"
        }}>
          {message}
        </div>
        
        <div style={{
          display: "flex",
          gap: "12px",
          justifyContent: "center"
        }}>
          <button
            onClick={onCancel}
            style={{
              padding: "12px 24px",
              borderRadius: "8px",
              border: "2px solid #d1d5db",
              backgroundColor: "white",
              color: "#374151",
              fontSize: "1em",
              fontWeight: "600",
              cursor: "pointer",
              transition: "all 0.2s ease"
            }}
            onMouseOver={(e) => e.target.style.backgroundColor = "#f3f4f6"}
            onMouseOut={(e) => e.target.style.backgroundColor = "white"}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            style={{
              padding: "12px 24px",
              borderRadius: "8px",
              border: "none",
              backgroundColor: "#10b981",
              color: "white",
              fontSize: "1em",
              fontWeight: "600",
              cursor: "pointer",
              transition: "all 0.2s ease"
            }}
            onMouseOver={(e) => e.target.style.backgroundColor = "#059669"}
            onMouseOut={(e) => e.target.style.backgroundColor = "#10b981"}
          >
            Confirm
          </button>
        </div>
      </div>
      
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes modalSlideIn {
          from {
            opacity: 0;
            transform: translate(-50%, -45%);
          }
          to {
            opacity: 1;
            transform: translate(-50%, -50%);
          }
        }
      `}</style>
    </>
  );
}
