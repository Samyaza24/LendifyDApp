#!/usr/bin/env bash
# Type-check the Motoko backend with the compiler of the active dfx version.
# Needs no running replica. Run from anywhere:  bash scripts/check-backend.sh
#
# The backend targets the Motoko shipped with dfx 0.20.x (moc 0.11). Newer
# compilers (moc 0.14+, dfx 0.26+) require `persistent actor` / `transient`
# declarations, so check with the dfx version this project is built with.
set -euo pipefail

cd "$(dirname "$0")/.."

CACHE_DIR="${DFX_CACHE_DIR:-$(dfx cache show)}"

"$CACHE_DIR/moc" --version
"$CACHE_DIR/moc" --package base "$CACHE_DIR/base" --check src/loan_dapp_backend/main.mo
echo "backend type-check passed"
