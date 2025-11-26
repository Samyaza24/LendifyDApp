#!/usr/bin/env bash
# Run this instead of npm start
# Usage: ./run.sh

echo "🛑 Stopping everything..."
dfx stop 2>/dev/null || true
pkill -9 -f dfx 2>/dev/null || true
pkill -9 -f pocket-ic 2>/dev/null || true  
pkill -9 -f vite 2>/dev/null || true
sleep 2

echo "🚀 Starting backend (this may take 30-60 seconds)..."
cd "$(dirname "$0")"

# Start dfx and wait for it to be ready
dfx start --background 2>&1 | grep -v "Failed to initialize PocketIC" &
DFX_PID=$!

# Wait up to 60 seconds for replica to respond
echo "⏳ Waiting for replica..."
for i in {1..60}; do
  if curl -s http://127.0.0.1:4943/api/v2/status > /dev/null 2>&1; then
    echo "✅ Replica is ready!"
    break
  fi
  sleep 1
  if [ $i -eq 60 ]; then
    echo "❌ Replica failed to start after 60 seconds"
    echo "Try running: dfx stop && ./run.sh"
    exit 1
  fi
done

echo "📦 Deploying canisters..."
dfx deploy 2>&1 | grep -v "WARN:"

if [ $? -ne 0 ]; then
  echo "❌ Deploy failed"
  exit 1
fi

echo "✅ Backend ready!"
echo ""
echo "🌐 Starting frontend on http://localhost:3000..."
echo "Press Ctrl+C to stop everything"
echo ""

cd src/loan_dapp_frontend
npm start
