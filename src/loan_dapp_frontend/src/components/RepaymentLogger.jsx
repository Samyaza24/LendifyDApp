import React, { useRef, useState } from 'react';
import { friendlyError } from '../utils/errors';
import { getActor } from '../services/actor';
import { formatNumberWithCommas, removeCommas } from '../utils/formatters';

const RepaymentLogger = ({ loanId, onRepaymentLogged, setToast }) => {
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef(null);
  const [formData, setFormData] = useState({
    amount: '',
    displayAmount: '',
    paymentMethod: 'Bank Transfer',
    evidenceUrl: '',
    evidenceFile: null,
    notes: ''
  });

  const paymentMethods = [
    'Bank Transfer',
    'Cash',
    'Mobile Money',
    'Cryptocurrency',
    'Check',
    'Other'
  ];

  const isValidHttpUrl = (value) => {
    try {
      const u = new URL(value);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (_) {
      return false;
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    let actor;
    try {
      actor = getActor();
    } catch (err) {
      if (setToast) {
        setToast({ type: 'error', message: 'Please login first' });
      }
      return;
    }

    if (!formData.amount || parseFloat(formData.amount) <= 0) {
      if (setToast) {
        setToast({ type: 'error', message: 'Please enter a valid amount' });
      }
      return;
    }

    // Require at least one: file attachment or link
    const linkTrimmed = formData.evidenceUrl.trim();
    const hasLink = !!linkTrimmed;
    const hasFile = !!formData.evidenceFile;
    if (!hasLink && !hasFile) {
      if (setToast) {
        setToast({ type: 'error', message: 'Please attach a file or provide a link as evidence.' });
      }
      return;
    }

    if (hasLink && !isValidHttpUrl(linkTrimmed)) {
      if (setToast) {
        setToast({ type: 'error', message: 'Please enter a valid link starting with http:// or https://.' });
      }
      return;
    }

    setLoading(true);
    try {
      // Use whole pesos (no conversion needed)
      const amountInPesos = Math.floor(parseFloat(formData.amount));

      // Prepare optional evidence fields
      let evidenceUrlOpt = hasLink ? [linkTrimmed] : [];
      let evidenceHashOpt = [];

      if (hasFile) {
        try {
          const buf = await formData.evidenceFile.arrayBuffer();
          const hashBuffer = await crypto.subtle.digest('SHA-256', buf);
          const hashArray = Array.from(new Uint8Array(hashBuffer));
          const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
          evidenceHashOpt = [hashHex];
        } catch (hashErr) {
          if (setToast) {
            setToast({ type: 'error', message: 'Failed to process attachment. Please try another file or use a link.' });
          }
          return;
        }
      }

      const result = await actor.logRepayment(
        BigInt(loanId),
        BigInt(amountInPesos),
        formData.paymentMethod,
        evidenceUrlOpt, // optional url
        evidenceHashOpt, // optional hash if file attached
        formData.notes.trim()
      );

      if (result.ok) {
        if (setToast) {
          setToast({ type: 'success', message: 'Repayment logged successfully! \n Lender will be notified to confirm.' });
        }
        setFormData({
          amount: '',
          displayAmount: '',
          paymentMethod: 'Bank Transfer',
          evidenceUrl: '',
          evidenceFile: null,
          notes: ''
        });
        if (onRepaymentLogged) {
          onRepaymentLogged();
        }
      } else {
        if (setToast) {
          setToast({ type: 'error', message: `${result.err}` });
        }
      }
    } catch (error) {
      if (setToast) {
        setToast({ type: 'error', message: friendlyError(error, 'Failed to log repayment. Please try again.') });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;

    if (name === 'amount') {
      // Remove commas for actual value
      const numericValue = removeCommas(value);
      const formatted = formatNumberWithCommas(value);

      setFormData(prev => ({
        ...prev,
        amount: numericValue,
        displayAmount: formatted
      }));
    } else if (name === 'evidenceUrl') {
      setFormData(prev => ({
        ...prev,
        evidenceUrl: value
      }));
      // Only validate URL shape (http/https), do not enforce file extensions
      const v = value.trim();
      if (v && !isValidHttpUrl(v)) {
        if (setToast) setToast({ type: 'warning', message: 'Tip: Use a valid link starting with http:// or https:// (Google Drive links are fine).' });
      }
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value
      }));
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files && e.target.files[0] ? e.target.files[0] : null;
    if (!file) {
      setFormData(prev => ({ ...prev, evidenceFile: null }));
      return;
    }
    // Basic validation: accept images and PDFs up to ~10MB
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setFormData(prev => ({ ...prev, evidenceFile: null }));
      if (setToast) setToast({ type: 'error', message: 'Unsupported file type. Use PNG, JPG, SVG, or PDF.' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFormData(prev => ({ ...prev, evidenceFile: null }));
      if (setToast) setToast({ type: 'error', message: 'File too large (max 10MB).' });
      return;
    }
    setFormData(prev => ({ ...prev, evidenceFile: file }));
  };

  return (
    <>
      <div style={{
        padding: 24,
        background: "linear-gradient(135deg, rgba(110, 231, 183, 0.15) 0%, rgba(16, 185, 129, 0.1) 100%)",
        border: "2px solid #6ee7b7",
        borderRadius: 12,
        marginTop: 24
      }}>
        <h3 style={{ color: "#6ee7b7", marginTop: 0, marginBottom: 20, fontSize: '1.3rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '8px' }}>
          💸 Log Repayment
        </h3>
        <p style={{ color: '#a0aec0', fontSize: '0.95rem', marginBottom: 20, lineHeight: '1.5' }}>
          Submit your payment details with proof. The lender will verify and confirm your payment.
        </p>
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', marginBottom: 8, fontWeight: '600', color: 'white', fontSize: '0.95rem' }}>
              💰 Amount Paid <span style={{ color: '#f87171' }}>*</span>
            </label>
            <input
              type="text"
              id="amount"
              name="amount"
              value={formData.displayAmount}
              onChange={handleChange}
              placeholder="Enter amount (e.g., 1,000.00)"
              required
              disabled={loading}
              style={{
                width: '100%',
                padding: '14px 16px',
                border: '2px solid #4a5568',
                borderRadius: '10px',
                fontSize: '1rem',
                backgroundColor: '#1a202c',
                color: 'white',
                outline: 'none',
                transition: 'border-color 0.2s'
              }}
              onFocus={(e) => e.target.style.borderColor = '#6ee7b7'}
              onBlur={(e) => e.target.style.borderColor = '#4a5568'}
            />
          </div>

          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', marginBottom: 8, fontWeight: '600', color: 'white', fontSize: '0.95rem' }}>
              💳 Payment Method <span style={{ color: '#f87171' }}>*</span>
            </label>
            <select
              id="paymentMethod"
              name="paymentMethod"
              value={formData.paymentMethod}
              onChange={handleChange}
              required
              disabled={loading}
              style={{
                width: '100%',
                padding: '14px 16px',
                border: '2px solid #4a5568',
                borderRadius: '10px',
                fontSize: '1rem',
                backgroundColor: '#1a202c',
                color: 'white',
                outline: 'none',
                transition: 'border-color 0.2s',
                cursor: 'pointer'
              }}
              onFocus={(e) => e.target.style.borderColor = '#6ee7b7'}
              onBlur={(e) => e.target.style.borderColor = '#4a5568'}
            >
              {paymentMethods.map(method => (
                <option key={method} value={method} style={{ background: '#1a202c', color: 'white' }}>
                  {method}
                </option>
              ))}
            </select>
          </div>

          <div style={{ marginBottom: 20 }}>
            <label style={{ display: 'block', marginBottom: 8, fontWeight: '600', color: 'white', fontSize: '0.95rem' }}>
              📎 Proof (Attach file and/or link) <span style={{ color: '#f87171' }}>*</span>
            </label>
            <div style={{ display: 'grid', gap: '10px' }}>
              {/* Hidden file input + explicit trigger button to avoid accidental opens */}
              <input
                ref={fileInputRef}
                type="file"
                id="evidenceFile"
                name="evidenceFile"
                accept="image/png,image/jpeg,image/jpg,image/svg+xml,application/pdf"
                onChange={handleFileChange}
                disabled={loading}
                style={{ display: 'none' }}
              />
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); if (fileInputRef.current) fileInputRef.current.click(); }}
                  disabled={loading}
                  style={{
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: '2px solid #60a5fa',
                    background: 'rgba(96, 165, 250, 0.1)',
                    color: '#60a5fa',
                    fontWeight: 700,
                    cursor: loading ? 'not-allowed' : 'pointer'
                  }}
                >
                  📎 Attach file fingerprint
                </button>
                <div style={{ color: '#a0aec0', fontSize: '0.9rem' }}>
                  {formData.evidenceFile ? formData.evidenceFile.name : 'No file selected'}
                </div>
              </div>
              <input
                type="text"
                id="evidenceUrl"
                name="evidenceUrl"
                value={formData.evidenceUrl}
                onChange={handleChange}
                placeholder="Optional link to receipt or file (e.g., Drive/Imgur)"
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '14px 16px',
                  border: '2px solid #4a5568',
                  borderRadius: '10px',
                  fontSize: '1rem',
                  backgroundColor: '#1a202c',
                  color: 'white',
                  outline: 'none',
                  transition: 'border-color 0.2s'
                }}
                onFocus={(e) => e.target.style.borderColor = '#6ee7b7'}
                onBlur={(e) => e.target.style.borderColor = '#4a5568'}
              />
            </div>
            <small style={{ display: 'block', marginTop: 8, color: '#a0aec0', fontSize: '0.85rem', lineHeight: '1.4' }}>
              Provide a link to your receipt (must start with http/https), or attach the receipt file. An attached file is not uploaded: only its SHA-256 fingerprint is recorded, so share the file with your lender yourself and they can check it matches.
            </small>
            {formData.evidenceFile && (
              <small style={{ display: 'block', marginTop: 4, color: '#6ee7b7' }}>
                Selected: {formData.evidenceFile.name}
              </small>
            )}
          </div>

          <div style={{ marginBottom: 24 }}>
            <label style={{ display: 'block', marginBottom: 8, fontWeight: '600', color: 'white', fontSize: '0.95rem' }}>
              📝 Additional Notes
            </label>
            <textarea
              id="notes"
              name="notes"
              value={formData.notes}
              onChange={handleChange}
              placeholder="First partial payment, Transaction reference: TXN-12345..."
              rows="3"
              disabled={loading}
              style={{
                width: '100%',
                padding: '14px 16px',
                border: '2px solid #4a5568',
                borderRadius: '10px',
                fontSize: '1rem',
                backgroundColor: '#1a202c',
                color: 'white',
                outline: 'none',
                transition: 'border-color 0.2s',
                resize: 'vertical',
                fontFamily: 'inherit'
              }}
              onFocus={(e) => e.target.style.borderColor = '#6ee7b7'}
              onBlur={(e) => e.target.style.borderColor = '#4a5568'}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              width: '100%',
              padding: '16px 24px',
              border: 'none',
              borderRadius: '10px',
              fontSize: '1.1rem',
              fontWeight: '700',
              cursor: loading ? 'not-allowed' : 'pointer',
              background: loading ? '#4a5568' : 'linear-gradient(45deg, #6ee7b7, #10b981)',
              color: loading ? '#a0aec0' : '#04201a',
              transition: 'all 0.2s',
              boxShadow: loading ? 'none' : '0 4px 15px rgba(110, 231, 183, 0.3)'
            }}
            onMouseOver={(e) => {
              if (!loading) {
                e.target.style.transform = 'translateY(-2px)';
                e.target.style.boxShadow = '0 6px 20px rgba(110, 231, 183, 0.4)';
              }
            }}
            onMouseOut={(e) => {
              if (!loading) {
                e.target.style.transform = 'translateY(0)';
                e.target.style.boxShadow = '0 4px 15px rgba(110, 231, 183, 0.3)';
              }
            }}
          >
            {loading ? '⏳ Submitting...' : '✅ Submit Repayment for Confirmation'}
          </button>
        </form>
      </div>
    </>
  );
};

export default RepaymentLogger;
