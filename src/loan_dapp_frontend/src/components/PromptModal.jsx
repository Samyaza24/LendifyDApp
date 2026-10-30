// components/PromptModal.jsx
// A reason / note dialog that replaces window.prompt(). Enforces a length limit
// so the user finds out here, not from a backend rejection.
import React, { useState } from "react";

export default function PromptModal({
  title,
  label = "Reason",
  placeholder = "",
  confirmLabel = "Submit",
  maxLength = 500,
  required = false,
  onSubmit,
  onCancel,
}) {
  const [value, setValue] = useState("");
  const trimmed = value.trim();
  const canSubmit = !required || trimmed.length > 0;

  return (
    <>
      <div
        style={{ position: "fixed", inset: 0, backgroundColor: "rgba(0, 0, 0, 0.5)", zIndex: 9998 }}
        onClick={onCancel}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{
          position: "fixed",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          backgroundColor: "white",
          padding: "28px",
          borderRadius: "12px",
          boxShadow: "0 20px 60px rgba(0, 0, 0, 0.3)",
          zIndex: 9999,
          width: "min(460px, 92vw)",
        }}
      >
        <div style={{ fontSize: "1.2em", fontWeight: 700, color: "#111827", marginBottom: "12px" }}>{title}</div>
        <label style={{ display: "block", fontSize: "0.9em", color: "#374151", marginBottom: "6px" }}>{label}</label>
        <textarea
          autoFocus
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          rows={4}
          style={{
            width: "100%",
            boxSizing: "border-box",
            padding: "10px 12px",
            borderRadius: "8px",
            border: "2px solid #d1d5db",
            fontSize: "1em",
            fontFamily: "inherit",
            resize: "vertical",
          }}
        />
        <div style={{ textAlign: "right", fontSize: "0.8em", color: "#6b7280", margin: "4px 0 16px" }}>
          {value.length}/{maxLength}
        </div>
        <div style={{ display: "flex", gap: "12px", justifyContent: "flex-end" }}>
          <button
            onClick={onCancel}
            style={{ padding: "10px 20px", borderRadius: "8px", border: "2px solid #d1d5db", background: "white", color: "#374151", fontWeight: 600, cursor: "pointer" }}
          >
            Cancel
          </button>
          <button
            disabled={!canSubmit}
            onClick={() => onSubmit(trimmed)}
            style={{
              padding: "10px 20px",
              borderRadius: "8px",
              border: "none",
              background: canSubmit ? "#10b981" : "#9ca3af",
              color: "white",
              fontWeight: 600,
              cursor: canSubmit ? "pointer" : "not-allowed",
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </>
  );
}
