# Simple Internet Identity Setup Guide

## What's Happening Right Now

You clicked "Sign in with Internet Identity" and now you're at the Internet Identity setup screen. This is **one-time setup** for each identity.

---

## Option 1: Use Your Phone (What You Started)

You chose to store the passkey on your Android phone. Here's what to do:

### Steps:
1. **On your computer:** You should see a QR code
2. **On your Android phone:** 
   - Open your camera or QR scanner
   - Scan the QR code shown on your computer screen
   - Your phone will prompt you to save a passkey
   - Follow the prompts on your phone (might ask for fingerprint/PIN)
   - Your phone will save the passkey

3. **Back on your computer:**
   - After your phone saves it, the browser should automatically continue
   - You'll get an **anchor number** (like "123456")
   - **WRITE DOWN THIS NUMBER!** You'll need it to sign in later
   
4. **Done!** You'll be redirected back to http://localhost:3000 and signed in

---

## Option 2: Simpler Method - Use Recovery Phrase (Recommended for Testing)

If the phone passkey is confusing, **close the current tab** and start over with a simpler method:

### Steps:
1. Go back to http://localhost:3000
2. Click "Sign in with Internet Identity" again
3. On the Internet Identity screen, look for "**Other options**" or "**More options**"
4. Choose "**Recovery phrase**" or "**Seed phrase**"
5. It will show you a list of words (like: apple banana cherry...)
6. **Copy and save these words somewhere safe** (notepad, screenshot, etc.)
7. Confirm you saved them
8. You'll get an **anchor number** (like "123456")
9. **WRITE DOWN THIS NUMBER!**
10. You'll be redirected back to the app and signed in

---

## Option 3: Fastest for Testing - Use This Device (Browser)

If available, this is the easiest:

### Steps:
1. On the Internet Identity screen, look for "**Use this device**" or "**This browser**"
2. Click it
3. It might ask for your computer password or PIN (Windows Hello, Touch ID, etc.)
4. Enter your device password/PIN
5. You'll get an **anchor number** (like "123456")
6. **WRITE DOWN THIS NUMBER!**
7. You'll be redirected back and signed in

---

## What You Need to Remember

After setup, you'll have:
- **Anchor Number:** Like "123456" - this is your username
- **Authentication Method:** Passkey on phone, recovery phrase, or device PIN

To sign in later, you'll enter the anchor number and authenticate using the method you chose.

---

## For Testing Two Users

You need **two different Internet Identities**:

1. **First Identity (User A):**
   - Follow steps above in a **normal browser window**
   - Write down the anchor number (e.g., 123456)

2. **Second Identity (User B):**
   - Open an **incognito/private window**
   - Go to http://localhost:3000
   - Click "Sign in with Internet Identity"
   - **Create a NEW identity** (different from User A)
   - Use the same setup method (recovery phrase is easiest)
   - Write down THIS anchor number (e.g., 789012)

Now you have two separate users to test borrower + lender!

---

## Quick Troubleshooting

**"I'm stuck at the QR code screen"**
→ Close the tab, start over, choose "Recovery phrase" instead

**"I don't see my anchor number"**
→ Look for a number on the screen after setup completes (usually in the middle)

**"The popup closed automatically"**
→ That's normal! Check if you're signed in at localhost:3000 (you'll see a principal ID at the top)

**"I lost my anchor number"**
→ No problem for testing! Just create a new identity and start fresh

---

## What Happens Next

After you complete Internet Identity setup and are signed in:
1. You'll see your principal ID at the top of localhost:3000
2. You can now create loans, fund loans, sign contracts, etc.
3. Open a second incognito window to create a second user and test the full flow

**Need help?** Tell me exactly which screen you see and I'll guide you through it step-by-step.
