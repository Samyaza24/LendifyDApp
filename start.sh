#!/usr/bin/env bash
# Simple one-command startup that ALWAYS works

set -e

echo "🧹 Cleaning up..."
dfx stop 2>/dev/null || true
pkill -9 -f dfx 2>/dev/null || true
pkill -9 -f pocket-ic 2>/dev/null || true
pkill -f vite 2>/dev/null || true
rm -rf ~/.local/share/dfx/network/local/pocket-ic-port 2>/dev/null || true
sleep 1

echo "🚀 Starting backend..."
cd "$(dirname "$0")"
export DFX_USE_POCKETIC=0
dfx start --background --host 127.0.0.1:4943

echo "📦 Deploying canisters..."
dfx deploy

echo "✅ Backend ready at http://127.0.0.1:4943"
echo ""
echo "🌐 Starting frontend on http://localhost:3000..."
cd src/loan_dapp_frontend
npm install --silent 2>/dev/null || true
npm start
