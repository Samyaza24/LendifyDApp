# Quick Start Guide - Using the New Modular Architecture

## 🚀 **Immediate Next Steps**

### Step 1: Deploy the Refactored Backend
```bash
cd ~/ic-projects/loan_dapp

# Stop any running services
dfx stop

# Start fresh
dfx start --clean --background

# Deploy the refactored backend
dfx deploy loan_dapp_backend

# Deploy frontend
dfx deploy loan_dapp_frontend
```

### Step 2: Verify It Works
```bash
# Check canister status
dfx canister status loan_dapp_backend

# Test a simple call
dfx canister call loan_dapp_backend hasAccount
```

---

## 📖 **Quick Reference for Developers**

### **Backend - Adding a Feature**

```motoko
// 1. Add to appropriate Manager (e.g., LoanManager.mo)
public func myNewFeature(loanId: LoanId) : Bool {
  // Your logic here
  true
}

// 2. Expose in main.mo
public shared(msg) func myNewFeature(loanId: LoanId) : async Bool {
  loanManager.myNewFeature(loanId)
};
```

### **Frontend - Using the New Hooks**

```javascript
// Authentication
import { useAuth } from './hooks';

function MyComponent() {
  const { isAuthenticated, principal, login, logout } = useAuth();
  // Use these values in your component
}

// Fetching Loans
import { useLoans } from './hooks';

function LoanList({ principal }) {
  const { loans, isLoading, error, refresh } = useLoans(principal);
  // Automatic fetching and state management
}

// Making API Calls
import { loanService } from './services';

async function handleCreateLoan(data) {
  const contractId = await loanService.createLoanRequest(data);
  alert(`Created: ${contractId}`);
}
```

---

## 📁 **File Locations**

### **Backend Modules**
- **Types:** `src/loan_dapp_backend/lib/Types.mo`
- **Users:** `src/loan_dapp_backend/lib/UserManager.mo`
- **Loans:** `src/loan_dapp_backend/lib/LoanManager.mo`
- **Smart Contracts:** `src/loan_dapp_backend/lib/SmartContractManager.mo`
- **Main API:** `src/loan_dapp_backend/main.mo`

### **Frontend Services**
- **Constants:** `src/loan_dapp_frontend/src/config/constants.js`
- **Auth Hook:** `src/loan_dapp_frontend/src/hooks/useAuth.js`
- **Loans Hook:** `src/loan_dapp_frontend/src/hooks/useLoans.js`
- **Loan Service:** `src/loan_dapp_frontend/src/services/loanService.js`
- **User Service:** `src/loan_dapp_frontend/src/services/userService.js`

---

## 🔍 **Common Tasks**

### Task: Update a Component to Use New Architecture

**Before:**
```javascript
import { getActor } from './services/actor';

function MyComponent() {
  const [loans, setLoans] = useState([]);
  
  useEffect(() => {
    async function fetchLoans() {
      const actor = getActor();
      const ids = await actor.listLoansFor(principal);
      // ... more manual work
    }
    fetchLoans();
  }, [principal]);
}
```

**After:**
```javascript
import { useLoans } from './hooks';

function MyComponent() {
  const { loans, isLoading, error } = useLoans(principal);
  
  if (isLoading) return <div>Loading...</div>;
  if (error) return <div>Error: {error}</div>;
  
  return <div>{/* Use loans */}</div>;
}
```

### Task: Call Backend API

**Before:**
```javascript
const actor = getActor();
const result = await actor.createLoanRequest(
  BigInt(amount),
  BigInt(interestRate),
  // ...more parameters
);
```

**After:**
```javascript
import { loanService } from './services';

const contractId = await loanService.createLoanRequest({
  amount,
  interestRate,
  duration,
  purpose,
  collateralType,
  collateralAmount,
  targetLender
});
```

### Task: Use Constants Instead of Magic Strings

**Before:**
```javascript
if (loan.status === "ACTIVE") { ... }
if (loan.collateralType === "CRYPTO") { ... }
```

**After:**
```javascript
import { LOAN_STATUS, COLLATERAL_TYPE } from './config/constants';

if (loan.status === LOAN_STATUS.ACTIVE) { ... }
if (loan.collateralType === COLLATERAL_TYPE.CRYPTO) { ... }
```

---

## ✅ **Testing Checklist**

After deploying, test these scenarios:

- [ ] Sign in with Internet Identity
- [ ] Create a loan request
- [ ] View loan list
- [ ] Fund a loan (as lender)
- [ ] Sign loan agreement (both parties)
- [ ] Log a repayment
- [ ] View loan details
- [ ] Check smart contract status
- [ ] Sign out

---

## 🐛 **Troubleshooting**

### Error: "Module not found"
**Solution:** Make sure all files are in correct locations. Check the file paths in import statements.

### Error: "Actor not initialized"
**Solution:** User needs to be authenticated. Use `useAuth()` hook to check authentication status.

### Error: "Cannot read property of undefined"
**Solution:** Check if data exists before accessing. Use optional chaining (`?.`) or check for `null/undefined`.

### Backend won't compile
**Solution:** 
1. Check all imports in `main.mo`
2. Ensure `lib/` folder exists
3. Run `dfx deploy` again

---

## 📚 **Documentation**

- **Full Architecture:** `ARCHITECTURE.md`
- **Refactoring Summary:** `REFACTORING_SUMMARY.md`
- **This Guide:** `QUICK_START_MODULAR.md`

---

## 💡 **Pro Tips**

1. **Always use hooks for data fetching** - Don't call services directly in components
2. **Import from barrel exports** - Use `import { useAuth } from './hooks'` not `'./hooks/useAuth'`
3. **Use constants** - Never hard-code strings like "ACTIVE" or "PENDING"
4. **Check authentication first** - Always verify user is authenticated before API calls
5. **Handle errors** - Services return errors, make sure to catch and display them

---

## 🎯 **Next Steps**

1. ✅ Deploy the refactored backend
2. ✅ Test basic functionality
3. 🔄 Update remaining components to use new hooks/services
4. 🔄 Add more features using the modular pattern
5. 🔄 Write tests for individual modules

---

**You're all set! The modular architecture is ready to use.** 🎉

For detailed examples and patterns, see `ARCHITECTURE.md`.
