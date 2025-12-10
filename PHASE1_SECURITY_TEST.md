# Phase 1 Security Implementation - Test Plan

## ✅ Implementation Summary

### 1. Progressive Loan Limits (Based on History)
- **Unverified Users**: ₱5,000 max
- **Verified - First Loan**: ₱15,000 max
- **Verified - 1-2 Completed Loans**: ₱50,000 max
- **Verified - 3-4 Completed Loans**: ₱100,000 max
- **Verified - 5-9 Completed Loans**: ₱250,000 max
- **Verified - 10+ Completed Loans**: ₱500,000 max

### 2. Mandatory Collateral for Unverified Users
- Unverified users **cannot** create loans with `COLLATERAL_NONE`
- Must provide collateral type and amount
- Verified users can create unsecured loans

### 3. New Query Function
- `getMyLoanLimit()`: Returns user's current borrowing capacity
  - `maxAmount`: Maximum loan amount allowed
  - `isVerified`: Identity verification status
  - `completedLoans`: Number of successfully completed loans
  - `requiresCollateral`: Whether collateral is mandatory

---

## 🧪 Test Cases

### Test 1: New Unverified User - Amount Check
**Setup**: Brand new user, not verified
**Action**: Try to create loan for ₱10,000
**Expected**: ❌ "ERROR:New users can borrow up to ₱5,000 for their first loan."

### Test 2: New Unverified User - Collateral Check
**Setup**: Brand new user, not verified
**Action**: Try to create loan for ₱3,000 with COLLATERAL_NONE
**Expected**: ❌ "ERROR:New users must provide collateral. Please verify your identity for unsecured loans."

### Test 3: New Unverified User - Valid Loan
**Setup**: Brand new user, not verified
**Action**: Create loan for ₱4,000 with MOTORCYCLE collateral
**Expected**: ✅ Loan created successfully (returns contract ID)

### Test 4: Unverified User - Exceeds Limit
**Setup**: Existing unverified user (no completed loans)
**Action**: Try to create loan for ₱8,000
**Expected**: ❌ "ERROR:Unverified users can borrow up to ₱5,000. Please verify your identity to increase your limit."

### Test 5: Verified User - First Loan Check
**Setup**: Verified user, 0 completed loans
**Action**: Try to create loan for ₱20,000
**Expected**: ❌ "ERROR:Your current loan limit is ₱15,000. Complete X more loan(s) to unlock higher limits."

### Test 6: Verified User - First Loan Success
**Setup**: Verified user, 0 completed loans
**Action**: Create loan for ₱12,000 with COLLATERAL_NONE
**Expected**: ✅ Loan created successfully (unsecured loan allowed)

### Test 7: Verified User - After 1 Completed Loan
**Setup**: Verified user, 1 completed loan
**Action**: Try to create loan for ₱60,000
**Expected**: ❌ "ERROR:Your current loan limit is ₱50,000..."

### Test 8: Verified User - After 3 Completed Loans
**Setup**: Verified user, 3 completed loans
**Action**: Create loan for ₱95,000 with COLLATERAL_NONE
**Expected**: ✅ Loan created successfully (within ₱100k limit)

### Test 9: Verified User - After 10 Completed Loans
**Setup**: Verified user, 10+ completed loans
**Action**: Create loan for ₱450,000
**Expected**: ✅ Loan created successfully (within ₱500k limit)

### Test 10: getMyLoanLimit() - Unverified User
**Setup**: Unverified user
**Action**: Call `getMyLoanLimit()`
**Expected**: 
```
{
  maxAmount: 5000,
  isVerified: false,
  completedLoans: 0,
  requiresCollateral: true
}
```

### Test 11: getMyLoanLimit() - Verified User (3 completed)
**Setup**: Verified user with 3 completed loans
**Action**: Call `getMyLoanLimit()`
**Expected**: 
```
{
  maxAmount: 100000,
  isVerified: true,
  completedLoans: 3,
  requiresCollateral: false
}
```

---

## 🔒 Security Benefits

### 1. Limits Financial Damage from Sybil Attacks
- Scammer creates 10 fake accounts → Max damage = ₱50,000 (10 × ₱5k)
- Without limits: Could request unlimited amounts per account

### 2. Incentivizes Good Behavior
- Completing loans unlocks higher limits
- Builds trust incrementally
- Rewards reliable borrowers

### 3. Mandatory Collateral Reduces Risk
- Unverified users must have "skin in the game"
- Makes "loan and ditch" unprofitable
- Protects lenders from anonymous borrowers

### 4. Progressive Trust Building
- Start small → prove trustworthiness → access more credit
- Mimics real-world lending (credit history matters)
- Natural rate limiting on fraud scale

---

## 📊 Fraud Impact Analysis

### Before Phase 1:
- Scammer creates account → requests ₱500,000 → disappears
- **Damage per fake account**: Unlimited
- **Time to max damage**: Instant

### After Phase 1:
- Scammer creates account → can only get ₱5,000 with collateral
- Must complete loan to unlock ₱15,000 (verified only)
- **Damage per fake account**: ₱5,000 max
- **Time to max damage**: Requires actual loan repayment history
- **Friction added**: Must provide collateral + build trust over time

### Scale Comparison:
- **10 fake accounts before**: 10 × ₱500k = ₱5,000,000 potential loss
- **10 fake accounts after**: 10 × ₱5k = ₱50,000 potential loss (99% reduction!)

---

## 🎯 Next Steps (Phase 2)

Once Phase 1 is tested and working:

1. **Identity Verification System**
   - Upload government ID
   - Upload selfie with ID
   - Admin approval workflow

2. **Admin Panel**
   - Review verification requests
   - Approve/reject with notes
   - View user loan history

3. **Duplicate Detection**
   - Hash government ID numbers
   - Flag suspicious patterns
   - Manual review for matches

---

## ✅ Verification Checklist

- [x] Code compiles without errors
- [x] `getMaxLoanAmount()` helper function implemented
- [x] Amount validation in `createLoanRequest()`
- [x] Collateral requirement for unverified users
- [x] User-friendly error messages
- [x] `getMyLoanLimit()` query function added
- [ ] Deploy to local dfx for testing
- [ ] Test all 11 test cases
- [ ] Test with multiple user scenarios
- [ ] Verify error messages display correctly in UI

---

## 🚀 Deployment Instructions

1. **Stop current canisters** (if running):
   ```bash
   dfx stop
   ```

2. **Clean build**:
   ```bash
   dfx start --clean --background
   ```

3. **Deploy backend**:
   ```bash
   dfx deploy loan_dapp_backend
   ```

4. **Initialize owner**:
   ```bash
   dfx canister call loan_dapp_backend initializeOwner
   ```

5. **Test with dfx commands**:
   ```bash
   # Check your loan limit
   dfx canister call loan_dapp_backend getMyLoanLimit
   
   # Try creating a loan (will test limits)
   dfx canister call loan_dapp_backend createLoanRequest '(10000, 500, 30, "Test loan", "NONE", 0, principal "aaaaa-aa")'
   ```

---

## 📝 Notes

- All amounts are in Philippine Pesos (₱)
- Loan limits reset only through completing loans (not time-based)
- Verified status is currently self-toggle (Phase 2 will fix this)
- Collateral types: NONE, VEHICLE, MOTORCYCLE, PROPERTY, JEWELRY, ELECTRONICS, OTHER
