# Phase 1 Frontend Integration Guide

## Overview
Phase 1 backend is fully tested and working. Now we need to update the frontend to display loan limits and handle new error messages.

---

## Changes Needed in Frontend

### 1. Update Actor Interface (if using manual declarations)

Add to your actor interface:
```typescript
getMyLoanLimit: () => Promise<{
  maxAmount: bigint;
  isVerified: boolean;
  completedLoans: bigint;
  requiresCollateral: boolean;
}>;
```

### 2. Create Loan Limit Display Component

**File**: `src/loan_dapp_frontend/src/components/LoanLimitBadge.jsx`

```jsx
import React, { useEffect, useState } from 'react';
import { loan_dapp_backend } from '../../../declarations/loan_dapp_backend';

export default function LoanLimitBadge() {
  const [limits, setLimits] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadLimits();
  }, []);

  async function loadLimits() {
    try {
      const result = await loan_dapp_backend.getMyLoanLimit();
      setLimits({
        maxAmount: Number(result.maxAmount),
        isVerified: result.isVerified,
        completedLoans: Number(result.completedLoans),
        requiresCollateral: result.requiresCollateral
      });
    } catch (err) {
      console.error('Failed to load loan limits:', err);
    } finally {
      setLoading(false);
    }
  }

  if (loading) return <div>Loading...</div>;
  if (!limits) return null;

  return (
    <div className="loan-limit-badge">
      <div className="limit-info">
        <h3>Your Borrowing Limit</h3>
        <p className="limit-amount">₱{limits.maxAmount.toLocaleString()}</p>
        
        <div className="limit-details">
          <span className={limits.isVerified ? 'verified' : 'unverified'}>
            {limits.isVerified ? '✓ Verified' : '✗ Unverified'}
          </span>
          <span>Completed Loans: {limits.completedLoans}</span>
        </div>

        {limits.requiresCollateral && (
          <div className="collateral-warning">
            ⚠️ Collateral required for your loans
          </div>
        )}

        {!limits.isVerified && (
          <button onClick={() => window.location.href = '/profile'}>
            Verify Identity to Increase Limit
          </button>
        )}
      </div>

      <div className="limit-progress">
        <h4>Unlock Higher Limits</h4>
        <ul>
          <li className={limits.isVerified ? 'unlocked' : 'locked'}>
            ✓ Verify Identity → ₱15,000
          </li>
          <li className={limits.completedLoans >= 1 ? 'unlocked' : 'locked'}>
            {limits.completedLoans >= 1 ? '✓' : '○'} Complete 1 loan → ₱50,000
          </li>
          <li className={limits.completedLoans >= 3 ? 'unlocked' : 'locked'}>
            {limits.completedLoans >= 3 ? '✓' : '○'} Complete 3 loans → ₱100,000
          </li>
          <li className={limits.completedLoans >= 5 ? 'unlocked' : 'locked'}>
            {limits.completedLoans >= 5 ? '✓' : '○'} Complete 5 loans → ₱250,000
          </li>
          <li className={limits.completedLoans >= 10 ? 'unlocked' : 'locked'}>
            {limits.completedLoans >= 10 ? '✓' : '○'} Complete 10 loans → ₱500,000
          </li>
        </ul>
      </div>
    </div>
  );
}
```

### 3. Update CreateLoan Component

**File**: `src/loan_dapp_frontend/src/components/CreateLoan.jsx`

Add validation before submitting:

```jsx
import { loan_dapp_backend } from '../../../declarations/loan_dapp_backend';

// Add to component state
const [loanLimits, setLoanLimits] = useState(null);

// Load limits on mount
useEffect(() => {
  async function loadLimits() {
    try {
      const limits = await loan_dapp_backend.getMyLoanLimit();
      setLoanLimits({
        maxAmount: Number(limits.maxAmount),
        requiresCollateral: limits.requiresCollateral
      });
    } catch (err) {
      console.error('Failed to load limits:', err);
    }
  }
  loadLimits();
}, []);

// Update form validation
function validateLoanAmount(amount) {
  if (!loanLimits) return true;
  
  if (amount > loanLimits.maxAmount) {
    setError(`You can only borrow up to ₱${loanLimits.maxAmount.toLocaleString()}. 
              ${loanLimits.requiresCollateral ? 'Verify your identity to increase your limit.' : 'Complete more loans to unlock higher limits.'}`);
    return false;
  }
  
  return true;
}

// Update collateral validation
function validateCollateral(collateralType) {
  if (!loanLimits) return true;
  
  if (loanLimits.requiresCollateral && collateralType === 'NONE') {
    setError('You must provide collateral. Verify your identity to access unsecured loans.');
    return false;
  }
  
  return true;
}

// Add to form submit
async function handleSubmit(e) {
  e.preventDefault();
  
  // Validate amount
  if (!validateLoanAmount(formData.amount)) return;
  
  // Validate collateral
  if (!validateCollateral(formData.collateralType)) return;
  
  // ... rest of submit logic
}
```

### 4. Display Loan Limits in UI

Add to CreateLoan form:

```jsx
{loanLimits && (
  <div className="loan-limit-info">
    <p>Your current limit: <strong>₱{loanLimits.maxAmount.toLocaleString()}</strong></p>
    {loanLimits.requiresCollateral && (
      <p className="warning">⚠️ Collateral is required for your loans</p>
    )}
  </div>
)}

<input
  type="number"
  name="amount"
  placeholder={`Amount (max ₱${loanLimits?.maxAmount.toLocaleString() || '...'})`}
  max={loanLimits?.maxAmount}
  required
/>
```

### 5. Handle Backend Error Messages

Update error handling to parse Phase 1 errors:

```jsx
async function createLoan() {
  try {
    const result = await loan_dapp_backend.createLoanRequest(...);
    
    if (result.startsWith('ERROR:')) {
      const errorMessage = result.replace('ERROR:', '');
      
      // Show user-friendly error
      setError(errorMessage);
      
      // If it's a limit error, suggest actions
      if (errorMessage.includes('verify your identity')) {
        setShowVerificationPrompt(true);
      }
      
      return;
    }
    
    // Success - redirect to loan details
    navigate(`/loans/${result}`);
    
  } catch (err) {
    console.error('Failed to create loan:', err);
    setError('Failed to create loan. Please try again.');
  }
}
```

---

## CSS Styling

Add to your CSS file:

```css
.loan-limit-badge {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
  padding: 20px;
  border-radius: 12px;
  margin: 20px 0;
}

.limit-amount {
  font-size: 48px;
  font-weight: bold;
  margin: 10px 0;
}

.limit-details {
  display: flex;
  gap: 20px;
  margin: 10px 0;
}

.verified {
  color: #4ade80;
  font-weight: bold;
}

.unverified {
  color: #fbbf24;
  font-weight: bold;
}

.collateral-warning {
  background: rgba(251, 191, 36, 0.2);
  padding: 10px;
  border-radius: 6px;
  margin: 10px 0;
}

.limit-progress ul {
  list-style: none;
  padding: 0;
}

.limit-progress li {
  padding: 8px;
  margin: 5px 0;
  border-radius: 6px;
}

.limit-progress li.unlocked {
  background: rgba(74, 222, 128, 0.2);
  color: #4ade80;
}

.limit-progress li.locked {
  background: rgba(156, 163, 175, 0.2);
  color: #9ca3af;
}
```

---

## Testing Frontend Integration

### Manual Test Steps:

1. **Load Loan Limit Display**
   - Navigate to Create Loan page
   - Should see loan limit badge with current limit

2. **Test Amount Validation**
   - Try entering amount > your limit
   - Should see error message before API call

3. **Test Collateral Warning**
   - If unverified, should see collateral requirement
   - Try selecting "No Collateral" → should show error

4. **Test Error Messages**
   - Submit loan exceeding limit
   - Should see backend error message displayed nicely

5. **Test Verification Prompt**
   - If error mentions verification
   - Should show button/link to profile page

---

## Deployment Steps

1. **Update Frontend Code**
   ```bash
   # Edit CreateLoan.jsx and add LoanLimitBadge.jsx
   ```

2. **Rebuild Declarations**
   ```bash
   dfx generate loan_dapp_backend
   ```

3. **Test Locally**
   ```bash
   npm run dev
   # Test in browser
   ```

4. **Build Frontend**
   ```bash
   npm run build
   ```

5. **Deploy**
   ```bash
   dfx deploy loan_dapp_frontend
   ```

---

## Optional Enhancements

### Show Limit Progress Bar
```jsx
function LimitProgressBar({ current, max }) {
  const percentage = (current / max) * 100;
  
  return (
    <div className="progress-bar">
      <div 
        className="progress-fill" 
        style={{ width: `${percentage}%` }}
      />
      <span>{current.toLocaleString()} / {max.toLocaleString()}</span>
    </div>
  );
}
```

### Gamification
```jsx
function NextMilestone({ completedLoans }) {
  const milestones = [
    { loans: 1, limit: 50000 },
    { loans: 3, limit: 100000 },
    { loans: 5, limit: 250000 },
    { loans: 10, limit: 500000 }
  ];
  
  const next = milestones.find(m => m.loans > completedLoans);
  
  if (!next) return <p>🎉 Maximum limit unlocked!</p>;
  
  return (
    <div className="next-milestone">
      <p>Complete {next.loans - completedLoans} more loan(s) to unlock ₱{next.limit.toLocaleString()}</p>
      <progress value={completedLoans} max={next.loans} />
    </div>
  );
}
```

---

## Summary

**Required Changes:**
1. Add `LoanLimitBadge` component
2. Update `CreateLoan` with client-side validation
3. Handle Phase 1 error messages
4. Add CSS styling

**Testing:**
- [ ] Loan limits display correctly
- [ ] Client-side validation works
- [ ] Error messages are user-friendly
- [ ] Verification prompt appears
- [ ] Collateral warning shows for unverified users

**Deploy After:**
- All frontend tests pass
- UI looks good in browser
- Error handling works correctly
