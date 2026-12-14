# Lendify

Lendify records loans between people. A borrower asks one specific lender for a loan, both sign the same terms, the
borrower logs each payment and the lender confirms it. Both always see the same balance and history.

> **Lendify keeps the record; it does not move money.** Payments happen directly between the two people (bank
> transfer, GCash, cash). Collateral is recorded, not held.

## Stack

| Part | Tech |
| --- | --- |
| Web | React 19, TypeScript, Tailwind CSS 4, React Router, TanStack Query, Vite |
| API | Fastify 5 (TypeScript), zod-validated routes, OpenAPI at `/api/docs` in development |
| Worker | Same codebase as the API, second process: pg-boss queue for email/SMS and the daily sweep |
| Data | PostgreSQL 16 via Drizzle ORM; personal fields encrypted (AES-256-GCM); hash-chained audit log |
| Tests | Vitest. API and database tests run on PGlite (in-process Postgres, no Docker needed) |

```text
apps/api          API server (src/server.ts) and worker (src/worker.ts)
apps/web          Web app
packages/domain   Loan rules: money, lifecycle, limits, validation. Pure functions, shared by API and web.
packages/db       Schema, migrations, encryption, audit log, loan repository
infra/            docker-compose for local Postgres and Redis
```

The version that ran on the Internet Computer is kept on the git tag `icp-final`.

## How a loan works

```text
pending --lender accepts--> funded --both sign--> active --fully repaid--> completed
   |  '-- 30 days, no answer --> expired            |-- past due date --> overdue (still accepts payments)
   |-- borrower withdraws --> cancelled             '-- lender marks / claims collateral --> defaulted
   '-- lender declines ----> declined
```

- The term starts when the lender accepts. Interest is simple interest on the principal:
  `amount × rate × days / 365`, rounded to the nearest centavo. All amounts are stored as integer centavos.
- When the lender accepts, the terms are fingerprinted (SHA-256). Each person signs that fingerprint, so nobody signs
  terms they were not shown. A PDF of the agreement is available to both.
- After the due date, a late charge accrues per full day at the loan rate + 5% a year. A daily job (00:05 Manila time)
  moves overdue loans and expires unanswered requests.
- The lender confirms, rejects or asks about each logged payment. A borrower can **contest** a rejection; an
  administrator decides, and the loan cannot be defaulted while a contest is open.
- The lender can claim collateral 7 days after the due date.

### Limits and score

- Everyone starts **unverified**: ₱5,000 across open requests and loans, collateral required.
- Staff verify identities outside the app; each verification records who checked, how, what they saw and when it
  expires. Verified limits grow with the number of **distinct verified lenders** repaid in full on a loan of at least
  ₱1,000: ₱15,000 → ₱50,000 (1–2) → ₱100,000 (3–4) → ₱250,000 (5–9) → ₱500,000 (10+). Repaying many small loans to
  the same account does not count.
- Credit score starts at 500: +50 per repaid loan, +20 more if it was repaid by the due date (once per loan), −30 when a
  loan goes overdue, −100 on default. A default blocks new borrowing.

## Running locally

Needs Node 22+ and Docker (for Postgres).

```bash
npm install            # always from the repo root (see Troubleshooting)
npm run setup:env      # creates .env with fresh local keys
npm run services       # starts Postgres and Redis in Docker
npm run db:migrate     # creates the tables
npm run dev            # web on http://localhost:3000, API on :4000, worker
```

Sign in with any email or a `+639…` number. In development, codes are **printed in the API's log** instead of being
sent (`MESSENGER=console`).

Make yourself an administrator after signing up once:

```bash
npm run create-admin --workspace @lendify/api -- you@example.com
```

## Tests and checks

```bash
npm test               # domain, database and API integration tests (no Docker needed)
npm run typecheck
npm run lint
npm run format:check
npm run build
```

The API tests use a controllable clock, so overdue loans, defaults, collateral claims, expiry and session timeouts are
all tested. CI (`.github/workflows/ci.yml`) runs all of the above, boots the API and worker against a real Postgres, and
builds the Docker image.

## Deploying

- **API and worker:** one Docker image (`Dockerfile`), two processes: `node dist/server.js` (runs migrations, then
  serves) and `node dist/worker.js`. Run several API instances behind a load balancer; set `REDIS_URL` so rate limits
  are shared. Workers can scale too: each job runs once.
- **Web:** `npm run build --workspace @lendify/web`, then serve `apps/web/dist` from a CDN with `/api/*` routed to the
  API on the same domain (the session cookie and CSRF check expect one origin). Fall back to `index.html` for unknown
  paths.
- **Database:** managed PostgreSQL 16 with point-in-time recovery.
- **Secrets:** see `.env.example`. `ENCRYPTION_KEY` must be backed up: without it, stored personal data cannot be read.
  Production refuses to start without live SMS/email keys, S3 storage and Redis.

## Security and privacy

- Every route checks the caller. People who are not party to a loan get "not found", not even confirmation that it
  exists. Staff routes need the support or admin role.
- Sessions are httpOnly cookies (30 days, 7 days idle); only a hash of the token is stored. Changes need an `x-csrf`
  header, which other sites cannot send.
- Sign-in codes are 6 digits, valid 10 minutes, 5 attempts, rate-limited per destination, stored only as a peppered hash.
- Contact details, employment, income and bank account are encrypted in the database. Contacts are found by keyed hash.
- Every change is in the audit log. Each entry includes the hash of the previous one, so editing or deleting history is
  detectable; admins can run the check from the Admin page.
- People can download all their data and delete their account (Data Privacy Act). Deleting erases personal details and
  keeps loan records under "Deleted user".
- The privacy notice and terms in the app are **drafts for legal review**.

## Troubleshooting

- **"Cannot find native binding" from Vite or Vitest:** npm's optional-dependency bug removed a platform binary. Delete
  `node_modules` and `package-lock.json` and run `npm install` from the repo root. Avoid `npm install -w <workspace>`.
- **API says the configuration is invalid:** run `npm run setup:env`, or compare `.env` with `.env.example`.

## Status

See `TODO.md` for what is done and what is left before launch.
