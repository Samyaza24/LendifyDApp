# Loan DApp - Comprehensive Test Checklist

## Pre-Test Setup

### 1. Ensure Services Are Running
```bash
# In WSL terminal
cd ~/ic-projects/loan_dapp

# Check if dfx is running
dfx ping

# If not running, start it:
DFX_USE_POCKETIC=0 dfx start --background --host 127.0.0.1:4943 --clean

# Check if Vite dev server is running
# If not, start it in another terminal:
cd src/loan_dapp_frontend
npm run dev
```

### 2. Open Browser
- Go to `http://localhost:3000`
- Open DevTools Console (F12 → Console tab)
- **Important**: Hard refresh with Ctrl+Shift+R to clear cache

---

## Test Suite

### ✅ TEST 1: Application Load
**Expected Result**: App loads without errors

- [ ] Page loads successfully
- [ ] No red errors in console
- [ ] You see tabs: "Create Loan", "Lend & Earn", "My Loans"
- [ ] Console shows: `Local development: Using anonymous identity`
- [ ] Console shows: `Local dev principal: 2vxsx-fae`

**Status**: ___________

---

### ✅ TEST 2: Create Loan Request
**Steps**:
1. Go to "Create Loan" tab
2. Fill out the form:
   - Amount: `10000`
   - Interest Rate: `5.0`
   - Loan Duration: `30 days`
   - Target Lender Principal: `rrkah-fqaaa-aaaaa-aaaaq-cai` (any valid principal)
   - Collateral Type: Select any option
   - If collateral selected, enter amount: `5000`
3. Click "Submit Loan Request"

**Expected Console Logs**:
```
CreateLoan - Current user principal: 2vxsx-fae
```

**Expected Result**:
- [ ] Success message: "Loan request #1 created successfully!" (should be #1, not #0)
- [ ] No errors in console
- [ ] Form resets after success

**Status**: ___________

---

### ✅ TEST 3: View Loan in "Lend & Earn" (Loan Requests)
**Steps**:
1. Click "Lend & Earn" tab

**Expected Console Logs**:
```
(No specific logs expected here)
```

**Expected Result**:
- [ ] You see the loan you just created
- [ ] Title shows: "Loan Request #1" (not #0)
- [ ] Amount shows correctly (formatted as currency)
- [ ] Interest rate displays (e.g., "5.00% APR")
- [ ] Risk level badge shows (LOW/MEDIUM/HIGH)
- [ ] "🔗 SMART CONTRACT" badge visible
- [ ] Status shows "PENDING"

**Status**: ___________

---

### ✅ TEST 4: View Loan in "My Loans"
**Steps**:
1. Click "My Loans" tab

**Expected Console Logs**:
```
LoanList - Loading loans for principal: 2vxsx-fae
LoanList - Found loan IDs: [0]
LoanList - Loaded loan: {id: 0, amount: 1000000, ...}
LoanList - Total loans loaded: 1
```

**Expected Result**:
- [ ] You see the same loan from Test 3
- [ ] Title shows: "#1" (not #0)
- [ ] Shows "Borrower: 2vxsx-fae" (your principal)
- [ ] Shows "Lender: Not yet funded" (since no one funded it)
- [ ] Status: "PENDING"
- [ ] "📋 View Details" button appears

**Status**: ___________

**❌ If loan doesn't appear**:
- Check console logs - do you see the logs above?
- If you see "Invalid principal argument" error → Report this
- If loan IDs array is empty `[]` → Principal mismatch issue
- Take screenshot of console and report

---

### ✅ TEST 5: View Loan Details
**Steps**:
1. In "My Loans" tab, click "📋 View Details" button

**Expected Result**:
- [ ] Modal or detail view opens
- [ ] Shows loan #1 details
- [ ] All loan information visible (amount, rate, duration, collateral)
- [ ] Events timeline shows creation event
- [ ] No errors in console

**Status**: ___________

---

### ✅ TEST 6: Create Multiple Loans
**Steps**:
1. Go to "Create Loan" tab
2. Create 2 more loans with different amounts

**Expected Result**:
- [ ] Loan #2 created successfully
- [ ] Loan #3 created successfully
- [ ] Both appear in "Lend & Earn" tab
- [ ] Both appear in "My Loans" tab
- [ ] All loans numbered correctly (#1, #2, #3)

**Status**: ___________

---

### ✅ TEST 7: Fund a Loan (if implemented)
**Note**: This tests the lender flow

**Steps**:
1. Go to "Lend & Earn" tab
2. Find loan #1
3. Click "Fund This Loan" button (if available)

**Expected Console Logs**:
```
(Check for any funding-related logs)
```

**Expected Result**:
- [ ] Success message appears
- [ ] Loan status changes from "PENDING" to "FUNDED"
- [ ] Loan disappears from "Lend & Earn" (since it's no longer pending)
- [ ] In "My Loans", lender field shows your principal
- [ ] No errors in console

**Status**: ___________

---

### ✅ TEST 8: Error Handling
**Steps**:
1. Try to create a loan with invalid data (empty fields)
2. Try to use an invalid lender principal

**Expected Result**:
- [ ] Validation errors appear
- [ ] App doesn't crash
- [ ] User-friendly error messages shown

**Status**: ___________

---

### ✅ TEST 9: Page Refresh Persistence
**Steps**:
1. With loans visible, refresh the page (F5)
2. Check "My Loans" and "Lend & Earn" tabs

**Expected Result**:
- [ ] All loans still visible after refresh
- [ ] Loan numbers still correct
- [ ] No data loss

**Status**: ___________

---

### ✅ TEST 10: Console Error Check
**Steps**:
1. Navigate through all tabs
2. Perform various actions
3. Check console for any warnings or errors

**Expected Result**:
- [ ] No uncaught errors
- [ ] No failed network requests (check Network tab)
- [ ] No 404 errors (except favicon.ico which is normal)
- [ ] All API calls to `/api/...` succeed with 200 status

**Status**: ___________

---

## Critical Issues to Report

### 🔴 HIGH PRIORITY
- [ ] Application won't load
- [ ] Cannot create loans
- [ ] Console shows errors related to `Principal`, `actor`, or `agent`
- [ ] Loans not appearing in "My Loans" with error logs

### 🟡 MEDIUM PRIORITY
- [ ] Loan numbering still starts at 0
- [ ] Formatting issues (currency, dates)
- [ ] Missing information in loan cards

### 🟢 LOW PRIORITY
- [ ] UI styling issues
- [ ] Minor text inconsistencies
- [ ] Missing favicon

---

## Test Results Summary

**Date**: ___________
**Browser**: ___________
**Total Tests**: 10
**Passed**: ___ / 10
**Failed**: ___ / 10

### Critical Findings:
```
(List any critical issues here)




```

### Notes:
```
(Additional observations)




```

---

## Quick Test Commands

If you want to check backend state directly:

```bash
# In WSL terminal
cd ~/ic-projects/loan_dapp

# Check all canister IDs
dfx canister id loan_dapp_backend
dfx canister id loan_dapp_frontend

# Call backend directly to list all loans
dfx canister call loan_dapp_backend listAllLoans '()'

# Check account for your principal
dfx canister call loan_dapp_backend getAccount '(principal "2vxsx-fae")'
```
