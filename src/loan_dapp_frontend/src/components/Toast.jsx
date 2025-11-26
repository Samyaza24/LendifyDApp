// components/Toast.jsx
import React, { useEffect } from "react";

export default function Toast({ message, type = "success", onClose, duration = 4000 }) {
  useEffect(() => {
    const timer = setTimeout(() => {
      onClose();
    }, duration);

    return () => clearTimeout(timer);
  }, [onClose, duration]);

  const bgColor = type === "success" ? "#10b981" : type === "error" ? "#ef4444" : "#3b82f6";
  const icon = type === "success" ? "✓" : type === "error" ? "✕" : "ℹ";

  return (
    <div style={{
      position: "fixed",
      top: "50%",
      left: "50%",
      transform: "translate(-50%, -50%)",
      backgroundColor: bgColor,
      color: "white",
      padding: "24px 32px",
      borderRadius: "12px",
      boxShadow: "0 10px 40px rgba(0, 0, 0, 0.3)",
      zIndex: 9999,
      minWidth: "320px",
      maxWidth: "500px",
      textAlign: "center",
      animation: "toastFadeIn 0.3s ease-out"
    }}>
      <div style={{
        fontSize: "2.5em",
        marginBottom: "12px",
        animation: "toastBounce 0.5s ease-out"
      }}>
        {icon}
      </div>
      <div style={{
        fontSize: "1.1em",
        fontWeight: "600",
        lineHeight: "1.5"
      }}>
        {message}
      </div>
      <style>{`
        @keyframes toastFadeIn {
          from {
            opacity: 0;
            transform: translate(-50%, -60%);
          }
          to {
            opacity: 1;
            transform: translate(-50%, -50%);
          }
        }
        @keyframes toastBounce {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.2); }
        }
      `}</style>
    </div>
  );
}
