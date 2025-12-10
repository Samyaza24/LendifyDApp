# Phase 1 Quick Reference Card

## 🚀 What Just Got Deployed

### Security Features Active:
1. ✅ **Progressive Loan Limits** - Users unlock higher amounts by completing loans
2. ✅ **Mandatory Collateral** - Unverified users must provide collateral
3. ✅ **Transparent Limits** - Users can check their borrowing capacity anytime

---

## 📊 Loan Limits Reference

```
┌─────────────┬──────────────────┬─────────────┬────────────┐
│   Status    │ Completed Loans  │  Max Loan   │ Collateral │
├─────────────┼──────────────────┼─────────────┼────────────┤
│ Unverified  │       Any        │   ₱5,000    │  Required  │
│ Verified    │        0         │   ₱15,000   │  Optional  │
│ Verified    │       1-2        │   ₱50,000   │  Optional  │
│ Verified    │       3-4        │  ₱100,000   │  Optional  │
│ Verified    │       5-9        │  ₱250,000   │  Optional  │
│ Verified    │      10+         │  ₱500,000   │  Optional  │
└─────────────┴──────────────────┴─────────────┴────────────┘
```

---

## 🧪 Quick Test Commands

```bash
# Check your loan limit
dfx canister call loan_dapp_backend getMyLoanLimit

# Try creating a loan
dfx canister call loan_dapp_backend createLoanRequest \
  '(5000, 500, 30, "Test loan", "MOTORCYCLE", 30000, principal "aaaaa-aa")'

# Mark yourself as verified (testing only)
dfx canister call loan_dapp_backend updateBorrowerProfile \
  '("Test User", "+639123456789", "Employed", 30000, "", true)'
```

---

## ⚠️ Error Messages You'll See

| Error | Meaning | Solution |
|-------|---------|----------|
| "Unverified users can borrow up to ₱5,000" | Loan too big | Verify identity or reduce amount |
| "Unverified users must provide collateral" | No collateral selected | Add collateral or verify identity |
| "Your current loan limit is ₱X" | Exceeding verified limit | Complete more loans to unlock |

---

## 📱 Frontend Integration (Next Step)

### Add to CreateLoan.jsx:
```javascript
// Check limit before submitting
const limits = await actor.getMyLoanLimit();
if (amount > limits.maxAmount) {
  alert(`Max: ₱${limits.maxAmount}`);
  return;
}
```

### Add to UI:
```jsx
<LoanLimitBadge />
{/* Shows: "Your limit: ₱15,000" */}
```

---

## 🔒 Security Impact

**Before**: 10 fake accounts = ₱5M damage  
**After**: 10 fake accounts = ₱50k damage  
**Reduction**: 99%

---

## ✅ Deployment Status

- [x] Backend implemented
- [x] Tests passing (7/7)
- [x] Deployed to local dfx
- [ ] Frontend integration
- [ ] Production deployment

---

## 📞 Quick Support

**Check logs**: `dfx canister logs loan_dapp_backend`  
**Re-deploy**: `dfx deploy loan_dapp_backend`  
**Test results**: See `PHASE1_TEST_RESULTS.md`

---

**Phase 1 Complete** ✅  
**Ready for**: Frontend integration  
**Next**: Phase 2 (Identity Verification)
