# How to Run Your Loan DApp

## Quick Start (One Command)

```bash
./run.sh
```

That's it! This script will:
1. Stop any running services
2. Start the backend replica (waits for it to be ready)
3. Deploy both canisters
4. Start the frontend on http://localhost:3000

Then open your browser to: **http://localhost:3000**

---

## To Stop

Press `Ctrl+C` in the terminal where `run.sh` is running, then:

```bash
dfx stop
```

---

## Troubleshooting

**If you see "Replica failed to start":**
```bash
dfx stop
./run.sh
```

**If port 3000 is busy:**
```bash
lsof -ti:3000 | xargs kill -9
./run.sh
```

**If you still get "upstream error":**
- Wait 10 seconds after the frontend starts
- Refresh your browser (F5)
- Try signing in again

---

## Don't use `npm start` from the root

Always use `./run.sh` instead. The root `npm start` doesn't work properly with this project structure.
