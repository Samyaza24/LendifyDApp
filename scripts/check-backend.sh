#!/usr/bin/env bash
# Type-check the Motoko backend with the compiler of the active dfx version.
# Needs no running replica. Run from anywhere:  bash scripts/check-backend.sh
#
# The backend targets the Motoko shipped with dfx 0.20.x (moc 0.11). It was
# observed NOT to compile on dfx 0.29.2 (moc 0.16), which asks for `persistent
# actor` / `transient` declarations; the exact version where that starts was not
# checked. Check with the dfx version this project is built with.
set -euo pipefail

cd "$(dirname "$0")/.."

CACHE_DIR="${DFX_CACHE_DIR:-$(dfx cache show)}"

"$CACHE_DIR/moc" --version
"$CACHE_DIR/moc" --package base "$CACHE_DIR/base" --check src/loan_dapp_backend/main.mo
echo "backend type-check passed"
