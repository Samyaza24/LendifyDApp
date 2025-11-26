import React, { useState } from 'react';
import { getActor } from '../services/actor';
import Toast from './Toast';

const RepaymentLogger = ({ loanId, onRepaymentLogged }) => {
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [formData, setFormData] = useState({
    amount: '',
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
      setToast({ type: 'error', message: 'Please login first' });
      return;
    }

    if (!formData.amount || parseFloat(formData.amount) <= 0) {
      setToast({ type: 'error', message: 'Please enter a valid amount' });
      return;
    }

    if (!formData.evidenceUrl.trim()) {
      setToast({ type: 'error', message: 'Please provide evidence URL (receipt, transaction ID, etc.)' });
      return;
    }

    setLoading(true);
    try {
      // Convert amount to smallest unit (assuming 2 decimal places)
      const amountInSmallestUnit = Math.floor(parseFloat(formData.amount) * 100);

      const result = await actor.logRepayment(
        loanId,
        BigInt(amountInSmallestUnit),
        formData.paymentMethod,
        [formData.evidenceUrl.trim()], // Optional as array
        null, // evidenceHash
        formData.notes.trim()
      );

      if (result.ok) {
        setToast({ type: 'success', message: 'Repayment logged successfully! Lender will be notified to confirm.' });
        setFormData({
          amount: '',
          paymentMethod: 'Bank Transfer',
          evidenceUrl: '',
          notes: ''
        });
        if (onRepaymentLogged) {
          onRepaymentLogged();
        }
      } else {
        setToast({ type: 'error', message: `${result.err}` });
      }
    } catch (error) {
      console.error('Error logging repayment:', error);
      setToast({ type: 'error', message: 'Failed to log repayment. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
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
      <div className="repayment-logger">
        <h3>Log Repayment</h3>
        <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="amount">
            Amount Paid <span className="required">*</span>
          </label>
          <input
            type="number"
            id="amount"
            name="amount"
            value={formData.amount}
            onChange={handleChange}
            placeholder="Enter amount"
            step="0.01"
            min="0.01"
            required
            disabled={loading}
          />
        </div>

        <div className="form-group">
          <label htmlFor="paymentMethod">
            Payment Method <span className="required">*</span>
          </label>
          <select
            id="paymentMethod"
            name="paymentMethod"
            value={formData.paymentMethod}
            onChange={handleChange}
            required
            disabled={loading}
          >
            {paymentMethods.map(method => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="evidenceUrl">
            Evidence URL <span className="required">*</span>
          </label>
          <input
            type="text"
            id="evidenceUrl"
            name="evidenceUrl"
            value={formData.evidenceUrl}
            onChange={handleChange}
            placeholder="Receipt URL, transaction ID, or photo link"
            required
            disabled={loading}
          />
          <small>Provide proof of payment (receipt, transaction screenshot, etc.)</small>
        </div>

        <div className="form-group">
          <label htmlFor="notes">Additional Notes</label>
          <textarea
            id="notes"
            name="notes"
            value={formData.notes}
            onChange={handleChange}
            placeholder="Any additional information about this payment..."
            rows="3"
            disabled={loading}
          />
        </div>

        <button 
          type="submit" 
          className="btn btn-primary"
          disabled={loading}
        >
          {loading ? 'Logging Repayment...' : 'Submit Repayment'}
        </button>
      </form>

      <style jsx>{`
        .repayment-logger {
          background: white;
          border-radius: 8px;
          padding: 24px;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
          margin: 20px 0;
        }

        h3 {
          margin-top: 0;
          margin-bottom: 20px;
          color: #333;
          font-size: 1.5rem;
        }

        .form-group {
          margin-bottom: 20px;
        }

        label {
          display: block;
          margin-bottom: 8px;
          font-weight: 500;
          color: #555;
        }

        .required {
          color: #e74c3c;
        }

        input[type="number"],
        input[type="text"],
        select,
        textarea {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid #ddd;
          border-radius: 4px;
          font-size: 14px;
          transition: border-color 0.3s;
        }

        input:focus,
        select:focus,
        textarea:focus {
          outline: none;
          border-color: #4CAF50;
        }

        input:disabled,
        select:disabled,
        textarea:disabled {
          background-color: #f5f5f5;
          cursor: not-allowed;
        }

        small {
          display: block;
          margin-top: 4px;
          color: #777;
          font-size: 12px;
        }

        textarea {
          resize: vertical;
          font-family: inherit;
        }

        .btn {
          padding: 12px 24px;
          border: none;
          border-radius: 4px;
          font-size: 16px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.3s;
        }

        .btn-primary {
          background: #4CAF50;
          color: white;
        }

        .btn-primary:hover:not(:disabled) {
          background: #45a049;
        }

        .btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
      `}</style>
      </div>
    </>
  );
};

export default RepaymentLogger;
