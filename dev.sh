#!/usr/bin/env bash
# Development script - Run this ONCE to start everything

set -e

echo "🧹 Cleaning up old processes..."
pkill -9 -f dfx 2>/dev/null || true
pkill -9 -f replica 2>/dev/null || true
pkill -f vite 2>/dev/null || true
sleep 2

echo ""
echo "🚀 Starting dfx replica in background..."
# Use legacy replica (not PocketIC) for better WSL compatibility
DFX_DISABLE_POCKETIC=1 dfx start --background --artificial-delay 0 || {
    echo "⚠️  dfx start had issues, trying with clean..."
    DFX_DISABLE_POCKETIC=1 dfx start --background --clean --artificial-delay 0
}

# Wait for replica to be ready
echo "⏳ Waiting for replica to be ready..."
for i in {1..30}; do
    if dfx ping &>/dev/null; then
        echo "✅ Replica is ready!"
        break
    fi
    echo -n "."
    sleep 1
done

echo ""
echo "📦 Deploying canisters..."
dfx deploy

echo ""
echo "✅ Backend deployed successfully!"
echo ""
echo "📋 Canister URLs:"
dfx canister call loan_dapp_backend --help 2>&1 | head -1 || true
echo ""

echo "🌐 Starting frontend development server..."
echo "   Frontend: http://localhost:3000"
echo "   Backend:  http://127.0.0.1:4943 (or check dfx.json)"
echo ""
echo "💡 Keep this terminal open. Press Ctrl+C to stop everything."
echo ""

cd src/loan_dapp_frontend
npm start
