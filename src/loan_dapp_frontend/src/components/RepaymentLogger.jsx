import React, { useState } from 'react';
import { getActor } from '../services/actor';
import { formatNumberWithCommas, removeCommas, isAcceptedImageFormat } from '../utils/formatters';

const RepaymentLogger = ({ loanId, onRepaymentLogged, setToast }) => {
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    amount: '',
    displayAmount: '',
    paymentMethod: 'Bank Transfer',
    evidenceUrl: '',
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    const actor = getActor();
    if (!actor) {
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

    if (!formData.evidenceUrl.trim()) {
      if (setToast) {
        setToast({ type: 'error', message: 'Please provide evidence URL (receipt, transaction ID, etc.)' });
      }
      return;
    }

    setLoading(true);
    try {
      // Convert amount to smallest unit (assuming 2 decimal places)
      const amountInSmallestUnit = Math.floor(parseFloat(formData.amount) * 100);

      const result = await actor.logRepayment(
        Number(loanId), // Convert loanId to number
        BigInt(amountInSmallestUnit),
        formData.paymentMethod,
        [formData.evidenceUrl.trim()], // Optional as array
        [], // evidenceHash as empty array for optional
        formData.notes.trim()
      );

      if (result.ok) {
        if (setToast) {
          setToast({ type: 'success', message: '✅ Repayment logged successfully! Lender will be notified to confirm.' });
        }
        setFormData({
          amount: '',
          displayAmount: '',
          paymentMethod: 'Bank Transfer',
          evidenceUrl: '',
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
      console.error('Error logging repayment:', error);
      if (setToast) {
        setToast({ type: 'error', message: 'Failed to log repayment. Please try again.' });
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
      
      // Validate image format
      if (value.trim() && !isAcceptedImageFormat(value)) {
        if (setToast) {
          setToast({ type: 'warning', message: '⚠️ Accepted formats: PNG, JPG, PDF, SVG. Please use Imgur, ImgBB, or Google Drive links.' });
        }
      }
    } else {
      setFormData(prev => ({
        ...prev,
        [name]: value
      }));
    }
  };

  const handlePaste = async (e) => {
    e.preventDefault();
    const items = e.clipboardData.items;
    
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const blob = items[i].getAsFile();
        if (setToast) {
          setToast({ type: 'info', message: '📸 Image detected! Please upload to Imgur, ImgBB, or Google Drive first, then paste the link.' });
        }
        return;
      }
    }
    
    // If not an image, handle as text
    const text = e.clipboardData.getData('text');
    if (text) {
      setFormData(prev => ({
        ...prev,
        evidenceUrl: text
      }));
    }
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
            🖼️ Evidence (Image URL or Link) <span style={{ color: '#f87171' }}>*</span>
          </label>
          <input
            type="text"
            id="evidenceUrl"
            name="evidenceUrl"
            value={formData.evidenceUrl}
            onChange={handleChange}
            onPaste={handlePaste}
            placeholder="Paste image URL or link here"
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
          <small style={{ display: 'block', marginTop: 8, color: '#a0aec0', fontSize: '0.85rem', lineHeight: '1.4' }}>
            📸 Accepted formats: <strong style={{ color: '#6ee7b7' }}>PNG, JPG, PDF, SVG</strong>. Upload to <a href="https://imgur.com/upload" target="_blank" rel="noopener noreferrer" style={{ color: '#6ee7b7', textDecoration: 'underline' }}>Imgur</a>, <a href="https://imgbb.com/" target="_blank" rel="noopener noreferrer" style={{ color: '#6ee7b7', textDecoration: 'underline' }}>ImgBB</a>, or Google Drive, then paste the link here.
          </small>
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
