#!/usr/bin/env bash
# Build the backend wasm and regenerate its Candid interface.
# Run from anywhere (in WSL / Linux):  bash scripts/build-backend.sh
set -euo pipefail
cd "$(dirname "$0")/.."

export PATH="$HOME/.cargo/bin:$PATH"
# Building on /mnt/c is slow; keep build output in the Linux filesystem
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/lendify-target}"

cargo build -p lendify_backend --target wasm32-unknown-unknown --release --locked
WASM="$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/lendify_backend.wasm"
candid-extractor "$WASM" > src/lendify_backend/lendify_backend.did
echo "built $WASM"
echo "wrote src/lendify_backend/lendify_backend.did"
