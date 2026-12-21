# Lendify

Loan management for a Philippine lending company: loan products, applications, credit review and approval,
Truth in Lending disclosure and signing, release, payments and field collections, delinquency, restructuring,
write-off, reports, and a client portal. Every change is recorded in a tamper-evident audit log whose fingerprints are
published on a public blockchain, so anyone holding a receipt or loan document can check it was not altered.

> Lendify records the money that moves; it does not move it. Releases and payments happen by cash, bank or e-wallet and
> are recorded by staff.

## Stack

| Part | Tech |
| --- | --- |
| Web | React 19, TypeScript, Tailwind CSS 4, React Router, TanStack Query, Vite |
| API | Fastify 5, zod-validated routes, OpenAPI at `/api/docs` in development |
| Worker | Same codebase as the API, second process: pg-boss queue for SMS/email and the nightly jobs |
| Data | PostgreSQL 16 via Drizzle ORM; client personal data encrypted (AES-256-GCM); hash-chained audit log |
| Chain | viem; audit Merkle roots published on Base (an Ethereum L2) |
| Tests | Vitest (domain, database, API workflows on PGlite) and Playwright (browser, end to end) |

```text
apps/api          API server (src/server.ts) and worker (src/worker.ts)
apps/web          Staff back office, client portal (/portal) and public verification (/verify/:code)
packages/domain   Lending rules: products, schedules, disclosure, payments, delinquency, roles, lifecycle
packages/db       Schema, migrations, encryption, audit log, repositories
e2e/              Playwright end-to-end test
```

Earlier versions are on git tags: `icp-final` (Internet Computer) and `p2p-final` (person-to-person lending).

## How a loan works

```text
draft --submit--> submitted --approve--> approved --prepare documents, client signs--> for_release
for_release --cashier releases--> active --fully paid--> closed
submitted --reject--> rejected      draft…for_release --cancel--> cancelled
active --restructure released--> restructured      active --past the write-off threshold--> written_off
```

- **Products** set the terms: monthly rate (add-on or diminishing balance), weekly, semi-monthly or monthly payments,
  amount and term ranges, fees deducted from proceeds (percent, fixed, or per bracket for documentary stamp tax),
  penalty rate, grace days and cap, early payoff rule, collateral and co-maker requirements. Each loan keeps a copy of
  its product's terms.
- **Approval** is maker-checker: whoever prepared a loan cannot approve it, and each approver has a limit. Secured loans
  need an appraisal within the product's loan-to-value limit.
- **Documents** (disclosure statement with effective interest rate, agreement, collateral annex) are prepared for a
  release date. The terms, including the schedule, are fingerprinted (SHA-256); signing records that fingerprint, so
  release on another date needs new documents.
- **Payments** go to penalty, then interest, then principal, oldest installment first. Penalties accrue only on overdue
  amounts after the grace period. Collectors' field collections stay "for remittance" until a cashier receives them.
  Mistakes are reversed with a reason, never deleted.
- **Nightly jobs** (Manila time): refresh balances and days past due and settle promises to pay (00:05), anchor new audit
  entries on the blockchain (00:30), send due reminders (08:00). Client messages are held outside 8am–9pm.

## Running locally

Needs Node 22.22+ or 24.15+.

**Without Docker (lite mode):** the API runs on in-process Postgres; no worker needed.

```bash
npm ci
npm run setup:env                                    # creates .env with fresh local keys
# in .env: DATABASE_URL=pglite:.data/pg  and  LITE_ADMIN="Your Name|+639171234567"
npm run dev:lite --workspace @lendify/api            # API on :4000, creates the administrator once
npm run dev --workspace @lendify/web                 # web on http://localhost:3000
```

Sign-in codes are printed in the API log (`MESSENGER=console`). Nightly jobs run from Admin › Audit & blockchain.

**With Docker (full stack):**

```bash
npm run services                                     # Postgres and Redis
npm run db:migrate
npm run create-admin -- "Your Name" +639171234567
npm run dev                                          # web, API and worker
```

## Demo data

```bash
npm run seed:demo
```

Fills an empty database (staff accounts may exist) with Bayanihan Lending Corp.: two branches, a head office, staff in
every role, three products (salary, weekly microfinance, vehicle-secured) and about ten months of lending: roughly 300
loans in every state, with payments, receipts, remittances, collections, promises, restructures, write-offs and nightly
blockchain anchors. Every step goes through the API with a simulated clock, so the figures are what real use would
produce. Run it with the API stopped in lite mode. Contacts are `@example.com` addresses, which never deliver.

The script prints the sign-in emails for each role and for a portal client (`juan.delacruz@example.com`).

## Tests and checks

```bash
npm test               # domain, database and API workflow tests (no Docker)
npm run e2e            # browser end to end (Playwright; starts the API in lite mode and the web app)
npm run typecheck && npm run lint && npm run format:check && npm run build
npm run check:lock     # package-lock.json still has every platform binary
```

CI runs all of these, boots the API and worker against a real Postgres, and builds the Docker image.

## Deploying

- **API and worker:** one Docker image (`Dockerfile`), two processes: `node dist/server.js` (runs migrations, then
  serves) and `node dist/worker.js`. Set `REDIS_URL` so rate limits are shared across API instances.
- **Web:** build `apps/web` and serve `dist` from a CDN with `/api/*` routed to the API on the same domain. Fall back to
  `index.html` for unknown paths.
- **Database:** managed PostgreSQL 16 or later with point-in-time recovery. The demo staging database is a free Neon
  project in Singapore, linked with `neon init` (`neon.ts`, `.neon/`). Its connection strings and staging keys live in
  `.env.neon`, which is never committed; local development keeps `.env` on a local database.
- **Blockchain:** `CHAIN_DRIVER=evm`, `CHAIN_RPC_URL`, `CHAIN_ID` (8453 Base, 84532 Base Sepolia) and
  `CHAIN_PRIVATE_KEY` for a wallet holding a little ETH for fees (about one transaction a day).
- **Secrets:** see `.env.example`. Back up `ENCRYPTION_KEY`: without it, client personal data cannot be read.
  Production refuses to start without live SMS/email, S3 storage, Redis and a real chain (or none).

## Security and privacy

- Staff are created by an administrator and sign in with a one-time code; each staff member sees only their branch
  (staff without a branch see all). Permissions come from the role (`packages/domain/src/roles.ts`).
- Clients sign in to the portal with a code sent to their registered number and see only their own loans. Staff and
  client codes and sessions are separate.
- Sessions are httpOnly cookies (staff 12 hours, client 7 days) stored only as a hash. Changes need an `x-csrf` header.
- Client birth date, address, contact, IDs, employer and income are encrypted; names stay searchable.
- The audit log chains every entry to the previous one; Admin › Audit & blockchain checks the chain. Public verification
  pages show only fingerprints, dates and amounts, never names.
- Agreement wording, privacy notice and terms are **drafts for the company's counsel**.

## Troubleshooting

- **"Cannot find native binding" from Vite or Vitest**, or `npm run check:lock` fails: npm 11 drops platform binaries
  when it rewrites `package-lock.json` (npm/cli#4828). Restore the lockfile from git and install with npm 12+
  (`npx npm@12 install`), then `npm ci`.
- **API says the configuration is invalid:** run `npm run setup:env`, or compare `.env` with `.env.example`.
