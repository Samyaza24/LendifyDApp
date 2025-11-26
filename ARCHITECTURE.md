# Modular Architecture Documentation

## 🏗️ Architecture Overview

This project has been refactored from a monolithic structure into a clean, modular architecture following industry best practices for blockchain DApp development.

---

## 📁 Backend Structure (Motoko)

### **Directory Layout**
```
src/loan_dapp_backend/
├── main.mo                    # Main actor (orchestration layer)
└── lib/
    ├── Types.mo               # All type definitions and constants
    ├── UserManager.mo         # User account management
    ├── LoanManager.mo         # Loan lifecycle management
    └── SmartContractManager.mo # Smart contract enforcement
```

### **Module Responsibilities**

#### **1. Types.mo**
**Purpose:** Central type definitions and constants
- All data types (UserAccount, LoanRequest, Events, etc.)
- Status constants (PENDING, ACTIVE, etc.)
- Event type constants
- Risk level definitions
- Shared types across all modules

**Benefits:**
- Single source of truth for types
- Easy to update types across the entire backend
- Prevents type duplication and inconsistencies

#### **2. UserManager.mo**
**Purpose:** User account operations
- `createAccount()` - Create new user accounts
- `autoCreateAccount()` - Auto-create for anonymous users
- `getAccount()` - Retrieve user information
- `hasAccount()` - Check account existence
- `updateCreditScore()` - Update user credit scores
- Stable storage management for users

**Key Features:**
- Encapsulated user state management
- Privacy-first defaults
- Credit score tracking

#### **3. LoanManager.mo**
**Purpose:** Loan lifecycle management
- `createLoan()` - Create loan requests with risk assessment
- `fundLoan()` - Fund pending loans
- `activateLoan()` - Activate funded loans
- `signLoan()` - Digital signature management
- `addRepayment()` - Track loan repayments
- `addEvent()` - Generic event logging
- `getLoan()`, `listLoansFor()` - Query operations
- `verifyEventHash()` - Cryptographic verification

**Key Features:**
- Automatic risk level calculation
- Event-driven architecture
- Signature validation
- Query optimization

#### **4. SmartContractManager.mo**
**Purpose:** Automated smart contract enforcement
- `lockCollateral()` - Escrow management
- `createRepaymentSchedule()` - Payment scheduling
- `checkOverduePayments()` - Automatic penalty application
- `liquidateCollateral()` - Default handling
- `getContractActions()` - Audit trail queries

**Key Features:**
- Automated enforcement mechanisms
- Penalty calculations
- Liquidation logic
- Comprehensive action logging

#### **5. main.mo (Orchestration Layer)**
**Purpose:** Public API and module coordination
- Thin wrapper around manager classes
- Handles authentication (`msg.caller`)
- Coordinates cross-module operations
- Manages stable storage (upgrades)
- Provides public canister interface

**Benefits:**
- Clean separation of concerns
- Easy to test individual modules
- Simple public API surface

---

## 📁 Frontend Structure (React)

### **Directory Layout**
```
src/loan_dapp_frontend/src/
├── App.jsx                    # Main application component
├── index.jsx                  # Application entry point
├── index.css                  # Global styles
├── config/
│   └── constants.js           # Application constants
├── hooks/
│   ├── index.js               # Barrel exports
│   ├── useAuth.js             # Authentication hook
│   └── useLoans.js            # Loan data management hook
├── services/
│   ├── index.js               # Barrel exports
│   ├── actor.js               # ICP actor initialization
│   ├── loanService.js         # Loan API calls
│   └── userService.js         # User API calls
├── components/
│   ├── AuthScreen.jsx         # Authentication UI
│   ├── CreateLoan.jsx         # Loan creation form
│   ├── LoanList.jsx           # Loans list view
│   ├── LoanDetail.jsx         # Single loan detail
│   ├── Marketplace.jsx        # Lender marketplace
│   └── SmartContractStatus.jsx # Contract status display
└── utils/
    └── hash.js                # Cryptographic utilities
```

### **Module Responsibilities**

#### **Config Layer**
**constants.js** - Application-wide constants
- Loan statuses, risk levels, collateral types
- UI constants (limits, defaults)
- API messages
- Route definitions

**Benefits:**
- No magic strings in code
- Easy to update values
- Type-safe with JSDoc

#### **Hooks Layer** (Custom React Hooks)

**useAuth.js** - Authentication state management
```javascript
const { isAuthenticated, principal, login, logout } = useAuth();
```
- Manages authentication state
- Handles login/logout flows
- Provides principal ID
- Loading states

**useLoans.js** - Loan data fetching
```javascript
const { loans, isLoading, error, refresh } = useLoans(principal);
const { loan, refresh } = useLoanDetail(loanId);
```
- Fetches user's loans
- Automatic refresh on principal change
- Loading and error states
- Manual refresh capability

**Benefits:**
- Reusable logic across components
- Centralized state management
- Automatic re-fetching
- Clean component code

#### **Services Layer** (API Abstraction)

**actor.js** - ICP Actor Management
- Initializes Internet Identity
- Creates canister actors
- Handles network configuration (local/mainnet)
- Provides authentication client

**loanService.js** - Loan Operations
```javascript
await loanService.createLoanRequest(loanData);
await loanService.fundLoan(loanId);
await loanService.signLoan(loanId, text);
await loanService.logRepayment(loanId, amount, note);
```
- All loan-related API calls
- Automatic BigInt conversion
- Event hash generation
- Error handling

**userService.js** - User Operations
```javascript
await userService.createAccount(name, email);
const account = await userService.getAccount(userId);
```
- User account management
- Account existence checks

**Benefits:**
- Centralized API logic
- Consistent error handling
- Type conversions in one place
- Easy to mock for testing

#### **Components Layer**
- **Presentation components** - UI rendering
- **Container components** - Data fetching and business logic
- Each component focused on single responsibility

---

## 🎯 Benefits of This Architecture

### **1. Separation of Concerns**
- Each module has a single, well-defined responsibility
- Easy to understand what each file does
- Changes are localized to specific modules

### **2. Testability**
- Modules can be tested independently
- Easy to mock dependencies
- Clear input/output contracts

### **3. Maintainability**
- Easy to locate bugs (clear module boundaries)
- Simple to add new features
- Reduced code duplication

### **4. Scalability**
- Easy to add new managers/services
- Can split modules further as needed
- Clear extension points

### **5. Reusability**
- Hooks can be used across components
- Services can be called from anywhere
- Types are centralized

### **6. Developer Experience**
- Clear file organization
- Barrel exports for clean imports
- Consistent patterns throughout

---

## 🔄 Data Flow

### **Backend Flow**
```
Client Request
    ↓
main.mo (public API)
    ↓
Manager Classes (business logic)
    ↓
Stable Storage (persistence)
```

### **Frontend Flow**
```
Component
    ↓
Custom Hook (state management)
    ↓
Service Layer (API calls)
    ↓
Actor.js (ICP communication)
    ↓
Backend Canister
```

---

## 📚 Usage Examples

### **Backend (Motoko)**

#### Creating a Loan
```motoko
// OLD (monolithic)
// 100+ lines of inline code in main.mo

// NEW (modular)
public shared(msg) func createLoanRequest(...) : async Text {
  userManager.autoCreateAccount(msg.caller, now());
  let (loanId, contractId) = loanManager.createLoan(...);
  contractId
}
```

#### Funding with Smart Contracts
```motoko
// OLD
// Manual collateral locking, schedule creation, status updates

// NEW
public shared(msg) func fundLoan(loanId: LoanId) : async Bool {
  let success = loanManager.fundLoan(loanId, msg.caller, now());
  switch (loanManager.getLoan(loanId)) {
    case (?loan) {
      ignore smartContractManager.lockCollateral(loan, now());
      ignore smartContractManager.createRepaymentSchedule(loan, now());
      ignore loanManager.activateLoan(loanId);
      true
    };
    case null { false };
  }
}
```

### **Frontend (React)**

#### Component with Authentication
```jsx
// OLD
import { initActor, login, logout, getPrincipal } from './services/actor';
// Manual state management, useEffect hooks, etc.

// NEW
import { useAuth } from './hooks';

function MyComponent() {
  const { isAuthenticated, principal, login, logout } = useAuth();
  
  if (!isAuthenticated) {
    return <button onClick={login}>Sign In</button>;
  }
  
  return <div>Welcome, {principal}</div>;
}
```

#### Fetching Loans
```jsx
// OLD
// Manual fetch in useEffect, state management, error handling

// NEW
import { useLoans } from './hooks';

function LoanList() {
  const { loans, isLoading, error, refresh } = useLoans(principal);
  
  if (isLoading) return <div>Loading...</div>;
  if (error) return <div>Error: {error}</div>;
  
  return loans.map(loan => <LoanItem key={loan.id} loan={loan} />);
}
```

#### Creating a Loan
```jsx
// OLD
import { getActor } from './services/actor';
// Manual actor calls, BigInt conversion, error handling

// NEW
import { loanService } from './services';
import { COLLATERAL_TYPE } from './config/constants';

async function handleSubmit(formData) {
  try {
    const contractId = await loanService.createLoanRequest({
      amount: formData.amount,
      interestRate: formData.interestRate,
      duration: formData.duration,
      purpose: formData.purpose,
      collateralType: COLLATERAL_TYPE.CRYPTO,
      collateralAmount: formData.collateralAmount,
      targetLender: formData.lenderPrincipal,
    });
    
    alert(`Loan created: ${contractId}`);
  } catch (error) {
    alert(`Error: ${error.message}`);
  }
}
```

---

## 🚀 Migration Guide

### **For Developers**

#### **Adding a New Loan Feature**

**Backend:**
1. Add types to `Types.mo` if needed
2. Add method to `LoanManager.mo`
3. Expose in `main.mo` public API

**Frontend:**
1. Add method to `loanService.js`
2. Use in component or create custom hook
3. Update constants if needed

#### **Adding a New Smart Contract Rule**

**Backend:**
1. Add logic to `SmartContractManager.mo`
2. Call from `main.mo` orchestration
3. Add action type constant to `Types.mo`

#### **Common Patterns**

**Accessing Loan Data:**
```javascript
// Good ✅
import { loanService } from './services';
const loan = await loanService.getLoan(loanId);

// Bad ❌
import { getActor } from './services/actor';
const actor = getActor();
const result = await actor.getLoan(BigInt(loanId));
const loan = result[0];
```

**Using Constants:**
```javascript
// Good ✅
import { LOAN_STATUS } from './config/constants';
if (loan.status === LOAN_STATUS.ACTIVE) { ... }

// Bad ❌
if (loan.status === "ACTIVE") { ... }
```

**Authentication:**
```javascript
// Good ✅
import { useAuth } from './hooks';
const { isAuthenticated, principal } = useAuth();

// Bad ❌
import { getPrincipal } from './services/actor';
const principal = getPrincipal();
```

---

## 🧪 Testing Strategy

### **Backend Testing**
- **Unit Tests:** Test manager classes individually
- **Integration Tests:** Test main.mo orchestration
- **Upgrade Tests:** Test stable storage persistence

### **Frontend Testing**
- **Unit Tests:** Test services and utilities
- **Hook Tests:** Test custom hooks with React Testing Library
- **Component Tests:** Test UI components
- **Integration Tests:** Test full user flows

---

## 📈 Future Improvements

### **Potential Enhancements**
1. **Backend:**
   - Add `ValidationManager.mo` for input validation
   - Create `NotificationManager.mo` for event notifications
   - Implement `AnalyticsManager.mo` for metrics

2. **Frontend:**
   - Add `useValidation` hook for form validation
   - Create `useNotifications` for toast messages
   - Implement React Context for global state
   - Add feature-based folder structure

3. **Both:**
   - TypeScript migration for type safety
   - Comprehensive error handling layer
   - Logging and monitoring utilities

---

## 🤝 Contributing

When adding new features:
1. Follow the modular pattern
2. Add types/constants first
3. Implement in appropriate manager/service
4. Expose through public API
5. Document in this file

---

## 📞 Support

For questions about the architecture:
- Review this document
- Check inline code comments
- Look at existing module patterns

---

**Last Updated:** November 2025
**Architecture Version:** 2.0
