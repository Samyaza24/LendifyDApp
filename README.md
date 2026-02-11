# TUP Pondo Manager DApp

A decentralized loan management system built on the Internet Computer. This app lets users create, manage, and repay loans with smart contract escrow, TOTP-based two-factor authentication, and Internet Identity login.

## Tech Stack

- **Backend:** Motoko (ICP canisters)
- **Frontend:** React (JSX) + Vite
- **Auth:** Internet Identity
- **2FA:** TOTP (Time-based One-Time Password)

## Project Structure

```
src/
├── loan_dapp_backend/       # Motoko canister code
│   ├── main.mo              # Main actor with all endpoints
│   └── lib/                 # Modules (UserManager, LoanManager, etc.)
├── loan_dapp_frontend/      # React frontend
│   └── src/
│       ├── App.jsx
│       ├── components/      # UI components
│       ├── services/        # Actor/API calls
│       └── utils/           # Helpers
└── declarations/            # Auto-generated canister bindings
```

## Prerequisites

- [DFX SDK](https://internetcomputer.org/docs/current/developer-docs/setup/install) (v0.15+)
- Node.js >= 16
- npm >= 7

## Running Locally

```bash
# Start the local replica
dfx start --background

# Deploy all canisters (backend + frontend + Internet Identity)
dfx deploy

# Start the frontend dev server
npm start
```

The app will be available at `http://localhost:8080`.

## Features

- Loan creation with configurable terms and interest rates
- Smart contract escrow for loan funds
- Repayment tracking and logging
- TOTP two-factor authentication
- In-app notifications
- Loan request approval/rejection workflow
