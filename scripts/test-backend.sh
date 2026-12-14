#!/usr/bin/env bash
# Unit tests, then the PocketIC integration tests against a fresh wasm build.
# The first run downloads the PocketIC server.  Run: bash scripts/test-backend.sh
set -euo pipefail
cd "$(dirname "$0")/.."

export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/lendify-target}"

bash scripts/build-backend.sh
cargo test -p lendify_backend
