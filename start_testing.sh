#!/bin/bash

# Loan DApp Testing Helper Script

echo "🚀 Loan Tracker DApp - Quick Test Setup"
echo "========================================"
echo ""

# Stop any running processes
echo "� Cleaning up old processes..."
pkill -f dfx 2>/dev/null || true
pkill -f vite 2>/dev/null || true
pkill -f pocket-ic 2>/dev/null || true
sleep 1

# Check if port 3000 is free
if lsof -Pi :3000 -sTCP:LISTEN -t >/dev/null 2>&1; then
    echo "⚠️  Port 3000 is in use. Freeing it..."
    lsof -ti:3000 | xargs kill -9 2>/dev/null || true
    sleep 1
fi

# Start DFX without PocketIC
echo "📡 Starting local replica (without PocketIC)..."
DFX_USE_POCKETIC=0 dfx start --background --clean --host 127.0.0.1:4943
if [ $? -eq 0 ]; then
    echo "✅ Replica started on http://127.0.0.1:4943"
else
    echo "❌ Failed to start replica"
    exit 1
fi

# Wait for replica to be ready
echo "⏳ Waiting for replica to be ready..."
sleep 3

# Deploy canisters
echo "📦 Deploying canisters..."
dfx deploy
if [ $? -eq 0 ]; then
    echo "✅ Canisters deployed"
else
    echo "❌ Failed to deploy canisters"
    exit 1
fi

# Get canister IDs
BACKEND_ID=$(dfx canister id loan_dapp_backend 2>/dev/null)
FRONTEND_ID=$(dfx canister id loan_dapp_frontend 2>/dev/null)

echo ""
echo "� Canister IDs:"
echo "   Backend:  $BACKEND_ID"
echo "   Frontend: $FRONTEND_ID"
echo ""

# Start frontend in background
echo "🌐 Starting frontend on http://localhost:3000..."
cd src/loan_dapp_frontend
npm install --silent >/dev/null 2>&1
npm start &
FRONTEND_PID=$!

echo ""
echo "✅ Everything is ready!"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "� QUICK TEST CHECKLIST"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "1. Open TWO browser windows:"
echo "   • Window 1 (Normal):    http://localhost:3000"
echo "   • Window 2 (Incognito): http://localhost:3000"
echo ""
echo "2. Sign in BOTH windows with Internet Identity"
echo "   (Create new identities or use existing anchors)"
echo ""
echo "3. Test the flow:"
echo "   ✓ Window 1: Create a loan request (Request Loan tab)"
echo "   ✓ Window 2: Fund the loan (Lend & Earn tab)"
echo "   ✓ Window 1: Sign as Borrower (My Loans → open loan)"
echo "   ✓ Window 2: Sign as Lender (My Loans → open loan)"
echo "   ✓ Either:   Log a repayment"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "📚 Full testing guide: See TESTING_GUIDE.md"
echo ""
echo "🛑 To stop: Press Ctrl+C, then run 'dfx stop'"
echo ""

# Wait for user to stop
wait $FRONTEND_PID