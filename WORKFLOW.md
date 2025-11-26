# 🔄 Development Workflow - Stop Getting "Canister Not Deployed" Errors

## **The Problem**
You keep seeing "Missing request" / "Canister not deployed" errors even though you deployed earlier because:
1. dfx stops running in the background
2. Frontend can't connect to backend
3. You edited code but didn't redeploy

## **The Solution - Use These Scripts**

### **🚀 First Time / Fresh Start**

**IMPORTANT: You need dfx 0.20.2 (not 0.29.2) for WSL:**
```bash
# First time only - downgrade dfx
dfxvm install 0.20.2
dfxvm default 0.20.2

# Then use this script
./start.sh
```

Or run manually:
```bash
# Clean up
pkill -f dfx; pkill -f vite
rm -rf ~/.local/share/dfx/network/local/pocket-ic-port

# Start dfx (this might take 30-60 seconds)
DFX_USE_POCKETIC=0 dfx start --background --host 127.0.0.1:4943 --clean

# Wait for it to be ready
sleep 10
dfx ping

# Deploy
dfx deploy

# Start frontend in new terminal
cd src/loan_dapp_frontend
npm start
```

- Starts dfx replica
- Deploys all canisters
- Starts frontend
- Keep this terminal open!

### **🔄 When You Edit Backend Code (.mo files)**
```bash
# In a NEW terminal
./redeploy.sh
```
- Redeploys backend canister
- Regenerates declarations
- Frontend auto-reloads

### **✏️ When You Edit Frontend Code (.jsx, .js files)**
- **Do nothing!** Vite auto-reloads
- No redeployment needed

---

## **Common Scenarios**

### **Scenario 1: "Canister not deployed" error appears**
**Cause:** dfx stopped running

**Fix:**
```bash
# Check if dfx is running
dfx ping

# If error, restart everything
./dev.sh
```

### **Scenario 2: Changed backend code, frontend shows old behavior**
**Cause:** Backend not redeployed

**Fix:**
```bash
./redeploy.sh
```

### **Scenario 3: Frontend shows "proxy error" or "ECONNRESET"**
**Cause:** dfx is not running

**Fix:**
```bash
# Kill old processes
pkill -f dfx
pkill -f vite

# Restart
./dev.sh
```

### **Scenario 4: Canister IDs don't match**
**Cause:** Cleaned dfx state, new IDs generated

**Fix:**
```bash
dfx deploy                          # Regenerate IDs
cd src/loan_dapp_frontend
npm start                           # Restart frontend
```

---

## **Daily Workflow**

### **Morning / Start of Session**
```bash
cd ~/ic-projects/loan_dapp
./dev.sh
```
Leave this terminal running all day.

### **While Coding**
- Edit frontend → Saves automatically, Vite reloads
- Edit backend → Run `./redeploy.sh` in new terminal

### **End of Session**
```bash
# Press Ctrl+C in the dev.sh terminal
# OR
dfx stop
```

---

## **Quick Checks**

### **Is dfx running?**
```bash
dfx ping
# Should show: "ic_api_version"
```

### **What's my canister ID?**
```bash
dfx canister id loan_dapp_backend
dfx canister id loan_dapp_frontend
```

### **Are canisters deployed?**
```bash
dfx canister status loan_dapp_backend
```

### **View logs**
```bash
# Backend logs
dfx canister logs loan_dapp_backend

# Replica logs
tail -f .dfx/replica-configuration/replica-*.log
```

---

## **Nuclear Option - Full Reset**

If nothing works:
```bash
# Stop everything
dfx stop
pkill -9 -f dfx
pkill -9 -f replica

# Clean everything
rm -rf .dfx
rm -rf src/declarations
rm -rf node_modules
rm -rf src/loan_dapp_frontend/node_modules

# Reinstall
npm install
cd src/loan_dapp_frontend && npm install
cd ../..

# Start fresh
./dev.sh
```

---

## **Pro Tips**

1. **Always keep one terminal running `dev.sh`**
   - Don't close it during development
   
2. **Use `redeploy.sh` liberally**
   - Changed a function? Run it.
   - Not sure if deployed? Run it.
   
3. **Check dfx first when errors appear**
   ```bash
   dfx ping || echo "Start dfx first!"
   ```

4. **Frontend changes = instant reload**
   - No need to redeploy for .jsx/.css changes
   
5. **Backend changes = redeploy required**
   - Changed .mo file? Must run `redeploy.sh`

---

## **Troubleshooting Checklist**

- [ ] Is dfx running? (`dfx ping`)
- [ ] Are canisters deployed? (`dfx canister status loan_dapp_backend`)
- [ ] Is frontend running? (Check http://localhost:3000)
- [ ] Did I redeploy after backend changes? (`./redeploy.sh`)
- [ ] Any port conflicts? (`lsof -i :4943` or `:3000`)

---

## **File Structure Reminder**

```
When you edit:                    You need to:
────────────────────────────────────────────────────────
src/loan_dapp_backend/**/*.mo     ./redeploy.sh
src/loan_dapp_frontend/src/**     Nothing (auto-reload)
dfx.json                          dfx deploy
package.json                      npm install
```

---

## **Scripts Summary**

| Script | When to Use | What It Does |
|--------|------------|--------------|
| `./dev.sh` | Start of day / Fresh start | Starts dfx + deploys + runs frontend |
| `./redeploy.sh` | After backend code changes | Redeploys backend only |
| `./start.sh` | Alternative startup | Original start script |
| `dfx stop` | End of day | Stops dfx replica |

---

## **Remember**

> 💡 **The Golden Rule:** If frontend can't connect, 99% of the time dfx stopped running. Run `./dev.sh` and you're back in business!
