#!/usr/bin/env bash
# Quick restart script when you change code

echo "🔄 Redeploying canisters..."

# Check if dfx is running
if ! dfx ping &>/dev/null; then
    echo "❌ dfx is not running!"
    echo "   Run: ./dev.sh"
    exit 1
fi

# Redeploy backend
echo "📦 Deploying backend..."
dfx deploy loan_dapp_backend

# Regenerate declarations
echo "🔧 Generating declarations..."
dfx generate loan_dapp_backend

echo ""
echo "✅ Backend redeployed!"
echo "   Your frontend (if running) should auto-reload"
echo ""
echo "💡 If frontend shows errors, restart it:"
echo "   cd src/loan_dapp_frontend && npm start"
