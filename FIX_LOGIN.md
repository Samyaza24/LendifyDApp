# Quick Fix - Internet Identity Setup Not Working

## Your Situation
The phone passkey/FIDO method got stuck after scanning the QR code. This happens sometimes due to browser/device compatibility.

## Solution: Use Recovery Phrase Instead (Much Easier!)

### Step-by-Step:

1. **Close** the Internet Identity tab that's stuck
2. **Go back** to http://localhost:3000
3. Click "**Sign in with Internet Identity**" again
4. You'll be at the Internet Identity page again

5. **Look for one of these options:**
   - "Continue differently"
   - "Other options"  
   - "More options"
   - Or a link that says "Recovery phrase" or "Seed phrase"

6. **Click that option**, then select "**Recovery Phrase**" or "**Seed Phrase**"

7. **You'll see ~24 words on screen** (like: apple banana cherry desk...)
   - Take a **screenshot** OR
   - **Copy and paste them** into a text file OR
   - **Write them down**

8. Click "**I have saved my recovery phrase**" or similar

9. You'll be asked to **verify** - select a few words from the list to confirm

10. **SUCCESS!** You'll get an **anchor number** (like `12345`)
    - **Save this number!** This is your "username"

11. Click "Continue" - you'll be redirected back to http://localhost:3000

12. **You're now signed in!** Look at the top - you should see your principal ID

---

## Still Not Working? Try This Alternative

If you don't see "Recovery Phrase" option, try this:

1. **Close everything** (all Internet Identity tabs)
2. Open http://localhost:3000 in a **different browser** (if you used Chrome, try Firefox or Edge)
3. Click "Sign in with Internet Identity"
4. When asked how to authenticate, look for "**This device**" or "**Use this browser**"
5. It will ask for your **Windows password/PIN** (Windows Hello)
6. Enter it, get your anchor number, done!

---

## For Testing (You Need 2 Users)

Once you successfully sign in as User 1:

**User 1 (Borrower):**
- Use **normal browser window**
- Anchor: [write it down]
- Principal ID: [copy from top of page]

**User 2 (Lender):**
- Open **incognito/private window**
- Go to http://localhost:3000
- Sign in with Internet Identity
- **Create a NEW identity** (different anchor)
- Use the same recovery phrase method
- Anchor: [write it down - different from User 1]

---

## What To Do After You're Signed In

Once you see your principal ID at the top of localhost:3000:

1. **Test creating a loan:**
   - Click "Request Loan" tab
   - Fill in: Amount 50000, Duration 180, Interest 10%, Purpose "test"
   - Click "Create Loan Request"
   - Check "My Loans" tab - should see it there

2. **If that works, open incognito and sign in as User 2** to test funding/signing

---

## Emergency Bypass (If Nothing Works)

If Internet Identity keeps failing, we can temporarily add a demo mode back for testing. Let me know and I'll add a quick test mode that doesn't require II.

**Tell me:** 
- Did you find the "Recovery Phrase" option?
- Or do you want me to add a simple demo mode for testing?
