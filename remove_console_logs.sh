#!/bin/bash
# Remove console.log statements from JavaScript/JSX files

cd /home/justin/ic-projects/TUP_PM_DApp/src/loan_dapp_frontend/src

# Find all .js and .jsx files and remove console.log lines
find . -type f \( -name "*.js" -o -name "*.jsx" \) -exec sed -i '/^\s*console\.log/d' {} \;

# Also remove console.error in QRCode related files (from catch blocks)
find . -type f \( -name "*.js" -o -name "*.jsx" \) -exec sed -i '/^\s*\.catch(console\.error)/s/\.catch(console\.error)/.catch(() => {})/' {} \;

echo "✅ Removed all console.log statements"
