#!/bin/bash
# Complete startup script for loan_dapp development

set -e

echo "========================================="
echo "Starting Loan DApp Development Environment"
echo "========================================="

# Check if dfx is installed
if ! command -v dfx &> /dev/null; then
    echo "ERROR: dfx not found. Please install dfx first."
    exit 1
fi

# Load nvm
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
nvm use 18

echo ""
echo "Step 1: Starting IC replica..."
dfx start --background --clean --host 127.0.0.1:4943

echo ""
echo "Step 2: Deploying canisters..."
dfx deploy

echo ""
echo "Step 3: Starting frontend..."
cd src/loan_dapp_frontend
npm start

echo ""
echo "========================================="
echo "Development environment ready!"
echo "Open http://localhost:3000 in your browser"
echo "========================================="
