# Loan Tracker DApp - Testing Guide

## 🎯 **Testing with Two Accounts**

### **Setup Instructions**

1. **Start the Application**
   - Visit: `http://localhost:3000/`
   - You'll see the beautiful new authentication screen

2. **Create Account 1 (Lender)**
   - Click "Sign in with Internet Identity"
   - Follow the Internet Identity setup process
   - Choose an authentication method (WebAuthn, recovery phrase, etc.)
   - Complete the setup and return to the app
   - **Copy your Principal ID** (it will be shown in the top right)

3. **Create Account 2 (Borrower)**
   - Open a new **Private/Incognito browser window**
   - Visit: `http://localhost:3000/`
   - Click "Sign in with Internet Identity" 
   - Create a **new Internet Identity** (different from Account 1)
   - Complete setup and **copy this Principal ID** too

### **Demo Flow**

#### **Step 1: Create a Loan (as Lender)**
- In the **first browser window** (Lender account):
  - Fill out the loan form:
    - **Borrower Principal**: Paste the Principal ID from Account 2
    - **Amount**: e.g., "₱5000" or "$1000"
    - **Due Date**: Select a future date
    - **Terms**: e.g., "Personal loan, 5% interest monthly"
  - Click "Create Loan"
  - Note the Loan ID that gets created

#### **Step 2: View and Sign Loan (as Borrower)**
- In the **Private/Incognito window** (Borrower account):
  - You should see the loan in the loan list
  - Click on the loan to view details
  - You'll see the signing status:
    - 🔴 Lender ⏳ Pending signature
    - 🔴 Borrower ⏳ Pending signature (You)
  - Click "Sign as Borrower"

#### **Step 3: Complete Signing (as Lender)**
- Return to the **first browser window** (Lender account):
  - Refresh or click on the same loan
  - You'll see:
    - 🔴 Lender ⏳ Pending signature (You)
    - 🟢 Borrower ✓ Signed
  - Click "Sign as Lender"
  - The loan status should change to "ACTIVE"
  - Both parties will show: 🟢 ✓ Signed

#### **Step 4: Test Repayments**
- Either party can log repayments
- Enter an amount and click "Log Repayment"
- View the transaction history

### **Features to Test**

✅ **Authentication Protection**
- Create loan only works when logged in
- Signing restrictions (only lender/borrower can sign)
- No double-signing prevention

✅ **Visual Feedback**
- Signing status indicators
- Role-based buttons
- Clear error messages

✅ **Data Persistence**
- All events are immutably recorded
- Event hashes for verification
- Complete audit trail

### **Principal IDs for Quick Testing**

Save these for easy copy/paste during testing:

**Account 1 (Lender):** `[Will be generated when you create the first identity]`
**Account 2 (Borrower):** `[Will be generated when you create the second identity]`

### **Troubleshooting**

- **Can't see loans**: Make sure both accounts are created and you're using the correct Principal IDs
- **Signing not working**: Verify you're signed in as the correct role (lender/borrower)
- **Private window**: Ensure you're using incognito/private browsing for the second account

---

**🎉 Enjoy testing your decentralized loan tracking app!**