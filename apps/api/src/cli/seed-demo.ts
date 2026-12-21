// Fill an empty database with a demo lending company: two branches, staff in every role, three products
// and about ten months of loans in every state. Every step goes through the API with a simulated clock,
// so balances, receipts, the audit log and its blockchain anchors are exactly what real use produces.
//
//   npm run seed:demo      fill an empty database (staff accounts may exist)
//   npm run demo:reset     erase everything and seed again, keeping your own staff accounts
//
// Runs against DATABASE_URL (Postgres, or pglite:<dir> with the lite API stopped). Contacts are
// @example.com addresses, which never deliver, and nothing is sent while seeding.

import {
  clients,
  branches as branchesTable,
  connect,
  createFieldCrypto,
  isPglite,
  loans,
  migrateDatabase,
  notifications,
  openPglite,
  products,
  sessions,
  staff,
  verifyAuditChain,
  type Connection,
} from '@lendify/db';
import { addDays, civilDateAt, daysBetween, weekday, type CivilDate, type StaffRole } from '@lendify/domain';
import { and, inArray, isNull, lt, sql } from 'drizzle-orm';
import { buildApp, type App } from '../app.ts';
import { loadConfig } from '../config.ts';
import type { Deps } from '../context.ts';
import { chainFor, memoryStorage, type Messenger, type Queue } from '../ports.ts';
import { runAnchor } from '../services/anchor.ts';
import { createStaff } from '../services/staff.ts';
import { runReminders, runSweep } from '../services/sweep.ts';

/** Response bodies are read field by field */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const MONTHS_OF_HISTORY = 10;
const MANAGER_LIMIT = 150_000_00;

// ---------- deterministic randomness ----------

let seed = 20_260_301;
function rand(): number {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
const chance = (p: number) => rand() < p;
function weighted<T extends string>(weights: Record<T, number>): T {
  let r = rand();
  for (const [k, w] of Object.entries(weights) as [T, number][]) {
    if ((r -= w) < 0) return k;
  }
  return Object.keys(weights)[0] as T;
}

// ---------- reference data ----------

const FIRST = [
  'Juan',
  'Jose',
  'Mark',
  'John Paul',
  'Rodel',
  'Jerome',
  'Christian',
  'Ramil',
  'Edwin',
  'Romeo',
  'Jayson',
  'Michael',
  'Ryan',
  'Bernard',
  'Maria',
  'Ana',
  'Rosalie',
  'Jocelyn',
  'Marites',
  'Lorna',
  'Kristine',
  'Mary Grace',
  'Jennifer',
  'Liezl',
  'Analyn',
  'Cherry',
  'Rowena',
  'Divina',
  'Shiela',
  'Erlinda',
  'Teresita',
  'Noel',
  'Danilo',
  'Rogelio',
  'Aileen',
  'Precious',
];
const LAST = [
  'Santos',
  'Reyes',
  'Cruz',
  'Bautista',
  'Ocampo',
  'Garcia',
  'Mendoza',
  'Torres',
  'Tomas',
  'Andrada',
  'Castillo',
  'Flores',
  'Villanueva',
  'Ramos',
  'Castro',
  'Rivera',
  'Aquino',
  'Navarro',
  'Salazar',
  'Mercado',
  'Domingo',
  'Gonzales',
  'Lopez',
  'Dizon',
  'Manalo',
  'Pascual',
  'Soriano',
  'Valdez',
  'Del Rosario',
  'De Leon',
  'Sison',
  'Lacson',
  'Agustin',
  'Bernardo',
];
const ID_TYPES = ['PhilSys', 'UMID', "Driver's license", 'SSS', 'Postal ID', 'Passport'];

const EMPLOYERS = [
  'SM Supermarket Fairview',
  'Jollibee Foods Corp.',
  'DepEd – Batasan Hills NHS',
  'Puregold Price Club',
  'Mercury Drug',
  'Quezon City Hall',
  'Concentrix Eastwood',
  'Teleperformance Philippines',
  "St. Luke's Medical Center",
  'Robinsons Novaliches',
  'Manila Electric Co.',
  'Philippine Postal Corp.',
];
const BUSINESSES = [
  'Sari-sari store',
  'Carinderia',
  'Fish vendor, Commonwealth Market',
  'Tricycle operator',
  'Ukay-ukay stall',
  'Bakery',
  'Vegetable vendor',
  'Water refilling station',
  'Laundry service',
  'Online seller',
  'Barbershop',
  'Rice retailer',
];
const OWNERS = [
  'Owner, auto repair shop',
  'Jeepney operator',
  'Hardware store owner',
  'Rental income (apartment units)',
  'Ride-hailing driver',
  'Construction subcontractor',
  'Catering business',
];
const VEHICLES: [string, number][] = [
  ['2019 Toyota Vios 1.3 XLE', 520_000_00],
  ['2020 Mitsubishi Mirage G4 GLX', 480_000_00],
  ['2018 Toyota Innova 2.8 E', 780_000_00],
  ['2021 Suzuki Ertiga GL', 640_000_00],
  ['2017 Isuzu D-Max LS', 700_000_00],
  ['2020 Nissan Navara EL', 820_000_00],
  ['2022 Toyota Hilux 2.4 E', 950_000_00],
  ['2019 Mitsubishi L300 FB', 600_000_00],
];

interface BranchSpec {
  code: string;
  name: string;
  address: string;
  city: string;
  barangays: string[];
  /** New applications per business day */
  rate: number;
  staff: [string, StaffRole][];
}

const BRANCHES: BranchSpec[] = [
  {
    code: 'QC',
    name: 'Quezon City',
    address: '2/F Mercado Bldg., 411 Commonwealth Ave., Quezon City',
    city: 'Quezon City',
    barangays: ['Bagong Silangan', 'Batasan Hills', 'Commonwealth', 'Holy Spirit', 'Payatas', 'Fairview', 'Tandang Sora', 'Culiat'],
    rate: 0.6,
    staff: [
      ['Liza Mercado', 'manager'],
      ['Carlo Bautista', 'officer'],
      ['Joy Ramos', 'officer'],
      ['Grace Tan', 'cashier'],
      ['Noel Garcia', 'collector'],
      ['Arnel Cruz', 'collector'],
    ],
  },
  {
    code: 'CAL',
    name: 'Caloocan North',
    address: 'Unit 5, Zabarte Rd. cor. Camarin Rd., Caloocan City',
    city: 'Caloocan City',
    barangays: ['Bagong Silang', 'Camarin', 'Deparo', 'Tala', 'Bagumbong', 'Llano', 'Kaybiga'],
    rate: 0.4,
    staff: [
      ['Dennis Navarro', 'manager'],
      ['Kristine Lim', 'officer'],
      ['Mae Flores', 'cashier'],
      ['Jun Ocampo', 'collector'],
    ],
  },
];

const HEAD_OFFICE: [string, StaffRole][] = [
  ['Teresa Villanueva', 'admin'],
  ['Ramon Aquino', 'manager'],
];

type Kind = 'salary' | 'micro' | 'secured';

const PRODUCTS: Record<Kind, Json> = {
  salary: {
    name: 'Salary Loan',
    kind: 'personal',
    method: 'flat',
    frequency: 'semi_monthly',
    ratePerMonthBp: 300,
    minPrincipal: 5_000_00,
    maxPrincipal: 100_000_00,
    minInstallments: 6,
    maxInstallments: 24,
    fees: [
      { name: 'Processing fee', kind: 'percent', bp: 300 },
      { name: 'Documentary stamp tax', kind: 'per_bracket', per: 200_00, amount: 1_50 },
    ],
    penalty: { rateBp: 500, graceDays: 3, capBp: 3_000 },
    payoffRule: 'full_interest',
    requiresCollateral: false,
    maxLtvBp: null,
    coMakersRequired: 0,
    active: true,
  },
  micro: {
    name: 'Negosyo Weekly',
    kind: 'microfinance',
    method: 'flat',
    frequency: 'weekly',
    ratePerMonthBp: 250,
    minPrincipal: 3_000_00,
    maxPrincipal: 50_000_00,
    minInstallments: 12,
    maxInstallments: 26,
    fees: [
      { name: 'Service fee', kind: 'percent', bp: 200 },
      { name: 'Documentary stamp tax', kind: 'per_bracket', per: 200_00, amount: 1_50 },
    ],
    penalty: { rateBp: 300, graceDays: 2, capBp: 2_000 },
    payoffRule: 'full_interest',
    requiresCollateral: false,
    maxLtvBp: null,
    coMakersRequired: 1,
    active: true,
  },
  secured: {
    name: 'Vehicle-Secured Loan',
    kind: 'secured',
    method: 'diminishing',
    frequency: 'monthly',
    ratePerMonthBp: 200,
    minPrincipal: 50_000_00,
    maxPrincipal: 1_000_000_00,
    minInstallments: 12,
    maxInstallments: 36,
    fees: [
      { name: 'Processing fee', kind: 'percent', bp: 200 },
      { name: 'Chattel mortgage registration', kind: 'fixed', amount: 2_500_00 },
      { name: 'Documentary stamp tax', kind: 'per_bracket', per: 200_00, amount: 1_50 },
    ],
    penalty: { rateBp: 300, graceDays: 5, capBp: 2_000 },
    payoffRule: 'waive_future_interest',
    requiresCollateral: true,
    maxLtvBp: 7_000,
    coMakersRequired: 0,
    active: true,
  },
};

const PURPOSES: Record<Kind, string[]> = {
  salary: ['Tuition', 'Home repair', 'Medical bills', 'Appliance purchase', 'Debt consolidation', 'Family emergency'],
  micro: ['Additional store inventory', 'Working capital', 'Buy a chest freezer', 'Restock before payday', 'New stall equipment'],
  secured: ['Business expansion', 'Working capital', 'Second unit downpayment', 'Shop equipment'],
};
const CREDIT_NOTES: Record<Kind, string[]> = {
  salary: [
    'Payslips (3 months) and certificate of employment verified with HR. Net take-home supports the amortization.',
    'COE and payslips checked; employer confirmed regular status by phone. CI at residence done.',
  ],
  micro: [
    'Business visited; daily sales around ₱3,000. Barangay clearance and co-maker interview done.',
    'Stall inspected; inventory matches. Co-maker is a neighbor with a stable business. Center meeting attended.',
  ],
  secured: [
    'OR/CR verified with LTO; unit inspected and photographed. Business permit and bank statements reviewed.',
    'Collateral inspected; chattel mortgage to be registered. Income from business confirmed by site visit.',
  ],
};
const REJECT_REASONS = [
  'Net take-home pay too low after existing deductions',
  'Employment could not be verified',
  'Negative findings from the barangay and neighbors',
  'Existing arrears with another lender',
];
const CANCEL_REASONS = ['Client withdrew the application', 'Client no longer needs the loan', 'Client did not return to sign'];
const OUTCOMES: Record<'call' | 'sms' | 'visit', string[]> = {
  call: ['No answer', 'Client promised to pay on payday', 'Number unreachable', 'Spouse answered; client at work'],
  sms: ['Sent payment reminder', 'Sent past-due notice'],
  visit: [
    'Talked to client; sales slow this month',
    'Client not home; left notice with family',
    'Client asked for more time',
    'Store closed during visit',
  ],
};

const emailOf = (name: string) =>
  `${name
    .toLowerCase()
    .replace(/ñ/g, 'n')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '')}@example.com`;

// ---------- connection and app ----------

const config = loadConfig();
const reset = process.argv.includes('--reset');
if (config.NODE_ENV === 'production' && !process.argv.includes('--production-ok')) {
  console.error('NODE_ENV is production. Seeding demo data there needs --production-ok.');
  process.exit(1);
}

let conn: Connection;
if (isPglite(config.DATABASE_URL)) conn = await openPglite(config.DATABASE_URL);
else {
  await migrateDatabase(config.DATABASE_URL);
  conn = connect(config.DATABASE_URL, { max: 4 });
}

const fieldCrypto = createFieldCrypto(config.ENCRYPTION_KEY, config.LOOKUP_KEY);

if (reset) {
  // Start over: erase every table, keeping only staff accounts that are not the demo's own
  const demoLookups = new Set([...HEAD_OFFICE, ...BRANCHES.flatMap((b) => b.staff)].map(([name]) => fieldCrypto.lookup(emailOf(name))));
  const kept = (await conn.db.select().from(staff)).filter((s) => !demoLookups.has(s.contactLookup));
  const tables = (await conn.db.execute<{ name: string }>(
    sql`select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname = 'public'`,
  )) as unknown as { rows: { name: string }[] };
  await conn.db.transaction(async (tx) => {
    await tx.execute(sql.raw(`truncate ${tables.rows.map((t) => t.name).join(', ')} restart identity cascade`));
    if (kept.length > 0) await tx.insert(staff).values(kept.map((s) => ({ ...s, branchId: null })));
  });
  console.log(
    `Reset: all data erased; kept ${kept.length} staff account(s) of your own (${kept.map((s) => s.name).join(', ') || 'none'}).`,
  );
}

const existing = await Promise.all([
  conn.db.select({ id: branchesTable.id }).from(branchesTable).limit(1),
  conn.db.select({ id: products.id }).from(products).limit(1),
  conn.db.select({ id: clients.id }).from(clients).limit(1),
  conn.db.select({ id: loans.id }).from(loans).limit(1),
]);
if (existing.some((rows) => rows.length > 0)) {
  console.error('The database already has branches, products, clients or loans. To erase it and start over: npm run demo:reset');
  await conn.close();
  process.exit(1);
}

const today = civilDateAt(Date.now());
const at10 = (d: CivilDate) => Date.parse(`${d}T01:00:00Z`); // 9am Manila
// History runs on a simulated clock from 9am each day; today's work happens at the real time
let now = 0;
let simulating = true;
const clock = () => (simulating ? now : Date.now());

const codes = new Map<string, string>();
const capture = async (to: string, text: string) => {
  const m = /^(\d{6})/.exec(text);
  if (m) codes.set(to, m[1]!);
};
const messenger: Messenger = { sendSms: capture, sendEmail: (to, _s, text) => capture(to, text) };
const noQueue: Queue = { send: async () => undefined };

const deps: Deps = {
  config,
  db: conn.db,
  crypto: fieldCrypto,
  clock,
  messenger,
  queue: noQueue,
  storage: memoryStorage(),
  chain: config.CHAIN_DRIVER === 'none' ? null : await chainFor(config),
};
const app: App = await buildApp(deps, { rateLimit: false });

// ---------- staff sessions ----------

interface Staff {
  id: string;
  name: string;
  role: StaffRole;
  email: string;
  get(url: string): Promise<Json>;
  post(url: string, body?: unknown): Promise<Json>;
  put(url: string, body?: unknown): Promise<Json>;
}

let requests = 0;
async function call(cookie: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown): Promise<Json> {
  requests++;
  if (simulating) now += 20_000;
  const res = await app.inject({
    method,
    url: `/api${url}`,
    headers: { cookie, 'x-csrf': '1', ...(payload !== undefined ? { 'content-type': 'application/json' } : {}) },
    payload: payload as never,
  });
  if (res.statusCode !== 200) throw new Error(`${method} ${url} → ${res.statusCode}: ${res.body}`);
  return res.json();
}

async function signIn(id: string, name: string, role: StaffRole, email: string): Promise<Staff> {
  const contact = { channel: 'email', destination: email };
  const sent = await app.inject({ method: 'POST', url: '/api/auth/code', headers: { 'x-csrf': '1' }, payload: contact });
  if (sent.statusCode !== 204) throw new Error(`code request failed for ${email}: ${sent.body}`);
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/verify',
    headers: { 'x-csrf': '1' },
    payload: { contact, code: codes.get(email) },
  });
  if (res.statusCode !== 200) throw new Error(`sign-in failed for ${email}: ${res.body}`);
  const cookie = String(res.headers['set-cookie']).split(';')[0]!;
  return {
    id,
    name,
    role,
    email,
    get: (url) => call(cookie, 'GET', url),
    post: (url, body) => call(cookie, 'POST', url, body ?? {}),
    put: (url, body) => call(cookie, 'PUT', url, body ?? {}),
  };
}

const everyone: Staff[] = [];
async function keepSessionsAlive() {
  await conn.db
    .update(sessions)
    .set({ lastSeenAt: new Date(clock()), expiresAt: new Date(clock() + 12 * 3_600_000) })
    .where(
      inArray(
        sessions.staffId,
        everyone.map((s) => s.id),
      ),
    );
}

async function startDay(d: CivilDate) {
  now = at10(d);
  await keepSessionsAlive();
}

// ---------- the company ----------

const START = (() => {
  let d = addDays(today, -Math.round(MONTHS_OF_HISTORY * 30.4));
  while (weekday(d) !== 1) d = addDays(d, 1);
  return d;
})();
await startDay(addDays(START, -7));

const adminRow = await createStaff(deps, null, {
  name: HEAD_OFFICE[0]![0],
  role: 'admin',
  branchId: null,
  approvalLimit: null,
  contact: { channel: 'email', destination: emailOf(HEAD_OFFICE[0]![0]) },
  active: true,
});
const admin = await signIn(adminRow.id, adminRow.name, 'admin', emailOf(adminRow.name));
everyone.push(admin);

await admin.put('/settings', {
  name: 'Bayanihan Lending Corp.',
  address: '2/F Mercado Bldg., 411 Commonwealth Ave., Quezon City 1121',
  secRegistration: 'CS201912345',
  tin: '123-456-789-000',
  writeOffDpd: 180,
  reminderDaysBefore: 3,
});

const productIds = {} as Record<Kind, string>;
for (const kind of Object.keys(PRODUCTS) as Kind[]) productIds[kind] = (await admin.post('/products', PRODUCTS[kind])).id;

async function addStaff(name: string, role: StaffRole, branchId: string | null): Promise<Staff> {
  const email = emailOf(name);
  const approvalLimit = role === 'manager' && branchId ? MANAGER_LIMIT : null;
  const row = await admin.post('/staff', { name, role, branchId, approvalLimit, contact: { channel: 'email', destination: email } });
  const s = await signIn(row.id, name, role, email);
  everyone.push(s);
  return s;
}

const opsHead = await addStaff(HEAD_OFFICE[1]![0], 'manager', null);

interface Branch {
  spec: BranchSpec;
  id: string;
  manager: Staff;
  officers: Staff[];
  cashier: Staff;
  collectors: Staff[];
  /** Client ids with no open loan, for repeat borrowers */
  returning: Map<Kind, string[]>;
  clientIds: string[];
}

const branchList: Branch[] = [];
for (const spec of BRANCHES) {
  const b = await admin.post('/branches', { code: spec.code, name: spec.name, address: spec.address });
  const members = [];
  for (const [name, role] of spec.staff) members.push(await addStaff(name, role, b.id));
  branchList.push({
    spec,
    id: b.id,
    manager: members.find((m) => m.role === 'manager')!,
    officers: members.filter((m) => m.role === 'officer'),
    cashier: members.find((m) => m.role === 'cashier')!,
    collectors: members.filter((m) => m.role === 'collector'),
    returning: new Map([
      ['salary', []],
      ['micro', []],
      ['secured', []],
    ]),
    clientIds: [],
  });
}

// ---------- clients ----------

let clientSeq = 0;
async function newClient(b: Branch, kind: Kind, fixed?: { first: string; last: string; email: string }): Promise<string> {
  clientSeq++;
  const first = fixed?.first ?? pick(FIRST);
  const last = fixed?.last ?? pick(LAST);
  const income = kind === 'salary' ? int(18, 55) * 1_000_00 : kind === 'micro' ? int(12, 35) * 1_000_00 : int(45, 150) * 1_000_00;
  const c = await pick(b.officers).post('/clients', {
    branchId: b.id,
    firstName: first,
    middleName: pick(LAST.filter((n) => n !== last)),
    lastName: last,
    birthDate: `${int(1965, 2001)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`,
    address: `Blk ${int(1, 40)} Lot ${int(1, 30)}, Brgy. ${pick(b.spec.barangays)}, ${b.spec.city}`,
    contact: { channel: 'email', destination: fixed?.email ?? emailOf(`${first} ${last} ${String(clientSeq).padStart(4, '0')}`) },
    idType: pick(ID_TYPES),
    idNumber: `${int(1000, 9999)}-${int(1000, 9999)}-${int(1000, 9999)}`,
    employer: kind === 'salary' ? pick(EMPLOYERS) : kind === 'micro' ? pick(BUSINESSES) : pick(OWNERS),
    monthlyIncome: income,
  });
  b.clientIds.push(c.id);
  return c.id;
}

// ---------- loans ----------

type Profile = 'good' | 'late' | 'payoff' | 'delinquent' | 'default' | 'restructure';
const PROFILES: Record<Kind, Record<Profile, number>> = {
  salary: { good: 0.7, late: 0.12, payoff: 0.08, delinquent: 0.05, default: 0.02, restructure: 0.03 },
  micro: { good: 0.62, late: 0.18, payoff: 0.03, delinquent: 0.09, default: 0.04, restructure: 0.04 },
  secured: { good: 0.7, late: 0.12, payoff: 0.08, delinquent: 0.05, default: 0.03, restructure: 0.02 },
};

interface Track {
  id: string;
  loanNo: string;
  b: Branch;
  kind: Kind;
  clientId: string;
  officer: Staff;
  principal: number;
  profile: Profile;
  stage: 'submitted' | 'approved' | 'active' | 'done';
  /** Next business day the pipeline moves this loan */
  stageDay: CivilDate;
  schedule: { dueDate: CivilDate }[];
  /** Days from each due date to the planned payment */
  offsets: number[];
  /** Installment index where regular payments stop (delinquent, default, restructure) */
  stopAt: number;
  payoffAt: number | null;
  /** Index of the oldest installment not fully paid */
  next: number;
  collectorId: string | null;
  lastWorked: CivilDate | null;
  promise: { date: CivilDate; amount: number } | null;
  writtenOffOn: CivilDate | null;
  recovery: CivilDate | null;
}

const tracks: Track[] = [];
const isBusinessDay = (d: CivilDate) => weekday(d) !== 0;
function nextBusinessDay(d: CivilDate, n = 1): CivilDate {
  let out = d;
  for (let i = 0; i < n; i++) {
    out = addDays(out, 1);
    while (!isBusinessDay(out)) out = addDays(out, 1);
  }
  return out;
}

const counts: Record<string, number> = {};
const count = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);

function principalFor(kind: Kind): number {
  if (kind === 'salary') return int(10, 60) * 1_000_00;
  if (kind === 'micro') return int(10, 50) * 500_00;
  return int(16, 60) * 5_000_00;
}
function installmentsFor(kind: Kind): number {
  if (kind === 'salary') return pick([6, 12, 12, 18, 24]);
  if (kind === 'micro') return pick([12, 16, 16, 24]);
  return pick([12, 18, 24, 24, 36]);
}

interface Forced {
  kind: Kind;
  profile: Profile;
  principal: number;
  installments: number;
  fixedClient: { first: string; last: string; email: string };
}

async function originate(b: Branch, d: CivilDate, opts: { submit: boolean; forced?: Forced }) {
  const kind: Kind = opts.forced?.kind ?? weighted({ micro: 0.45, salary: 0.4, secured: 0.15 });
  const officer = pick(b.officers);
  const pool = b.returning.get(kind)!;
  const clientId = opts.forced
    ? await newClient(b, kind, opts.forced.fixedClient)
    : pool.length > 0 && chance(0.3)
      ? pool.splice(Math.floor(rand() * pool.length), 1)[0]!
      : await newClient(b, kind);
  const coMakerIds: string[] = [];
  if (kind === 'micro') {
    const others = b.clientIds.filter((c) => c !== clientId);
    coMakerIds.push(others.length >= 8 && chance(0.6) ? pick(others) : await newClient(b, 'micro'));
  }
  const principal = opts.forced?.principal ?? principalFor(kind);
  const vehicle = pick(VEHICLES);
  const collateral =
    kind === 'secured'
      ? {
          kind: 'vehicle',
          description: `${vehicle[0]}, plate ${String.fromCharCode(65 + int(0, 25), 65 + int(0, 25), 65 + int(0, 25))} ${int(1000, 9999)}`,
          documentRef: `OR ${int(10_000_000, 99_999_999)} / CR ${int(10_000_000, 99_999_999)}`,
        }
      : null;
  const loan = await officer.post('/loans', {
    clientId,
    productId: productIds[kind],
    principal,
    installments: opts.forced?.installments ?? installmentsFor(kind),
    purpose: pick(PURPOSES[kind]),
    collateral,
    coMakerIds,
  });
  const id = loan.loan.id;
  if (collateral) {
    // Appraised so the loan sits within the 70% loan-to-value limit
    const value = Math.max(vehicle[1], Math.ceil(principal / 0.6 / 10_000_00) * 10_000_00);
    await officer.post(`/loans/${id}/appraise`, { value });
  }
  const t: Track = {
    id,
    loanNo: loan.loanNo,
    b,
    kind,
    clientId,
    officer,
    principal,
    profile: opts.forced?.profile ?? weighted(PROFILES[kind]),
    stage: 'submitted',
    stageDay: nextBusinessDay(d),
    schedule: [],
    offsets: [],
    stopAt: Infinity,
    payoffAt: null,
    next: 0,
    collectorId: null,
    lastWorked: null,
    promise: null,
    writtenOffOn: null,
    recovery: null,
  };
  if (!opts.submit) {
    count('draft');
    return t;
  }
  await officer.post(`/loans/${id}/submit`, { creditNotes: pick(CREDIT_NOTES[kind]) });
  tracks.push(t);
  return t;
}

let signedToday = 0;

/** Approve or reject submitted applications; prepare, sign and release approved ones */
async function movePipeline(d: CivilDate, isToday: boolean) {
  for (const t of tracks) {
    if (t.stageDay > d) continue;
    if (t.stage === 'submitted') {
      const approver = t.principal > MANAGER_LIMIT ? opsHead : t.b.manager;
      if (chance(0.08)) {
        await approver.post(`/loans/${t.id}/reject`, { reason: pick(REJECT_REASONS) });
        t.stage = 'done';
        count('rejected');
        returnClient(t);
        continue;
      }
      await approver.post(`/loans/${t.id}/approve`);
      t.stage = 'approved';
      t.stageDay = nextBusinessDay(d);
    } else if (t.stage === 'approved') {
      if (chance(0.04)) {
        await t.officer.post(`/loans/${t.id}/cancel`, { reason: pick(CANCEL_REASONS) });
        t.stage = 'done';
        count('cancelled');
        returnClient(t);
        continue;
      }
      const prepared = await t.officer.post(`/loans/${t.id}/documents/prepare`, { releaseDate: d });
      await t.officer.post(`/loans/${t.id}/sign`, { termsHash: prepared.loan.termsHash });
      // Today's signed loans wait in the cashier's release queue
      if (isToday) {
        t.stage = 'done';
        signedToday++;
        continue;
      }
      await releaseLoan(t);
    }
  }
}

async function releaseLoan(t: Track, restructure = false) {
  const method = restructure
    ? 'restructure'
    : t.kind === 'secured'
      ? 'bank'
      : t.kind === 'salary'
        ? pick(['cash', 'bank', 'gcash'])
        : 'cash';
  const reference =
    method === 'bank' ? `BDO-${int(100_000, 999_999)}` : method === 'gcash' ? `${int(1_000_000, 9_999_999)}${int(100_000, 999_999)}` : '';
  const released = await t.b.cashier.post(`/loans/${t.id}/release`, { method, reference });
  t.stage = 'active';
  t.schedule = released.loan.schedule;
  const n = t.schedule.length;
  t.offsets = t.schedule.map(() => (t.profile === 'late' ? (chance(0.7) ? int(4, 18) : int(-1, 2)) : int(-2, 1)));
  if (t.profile === 'delinquent' || t.profile === 'restructure') t.stopAt = int(1, Math.max(1, Math.floor(n * 0.6)));
  if (t.profile === 'default') t.stopAt = int(0, 1);
  if (t.profile === 'payoff') t.payoffAt = int(Math.ceil(n * 0.3), Math.floor(n * 0.7));
  if (t.kind === 'micro') {
    t.collectorId = pick(t.b.collectors).id;
    await t.b.manager.put(`/loans/${t.id}/collector`, { collectorId: t.collectorId });
  }
  count(restructure ? 'restructure released' : 'released');
}

function returnClient(t: Track) {
  t.b.returning.get(t.kind)!.push(t.clientId);
}

const unpaid = (i: Json) => i.principal + i.interest - i.principalPaid - i.interestPaid - i.interestWaived;
const firstUnpaid = (ledger: Json) => {
  const i = ledger.installments.findIndex((x: Json) => unpaid(x) > 0);
  return i === -1 ? ledger.installments.length : i;
};

const forRemittance: { t: Track; index: number }[] = [];

/** One payment through the right person; returns the loan detail after it */
async function pay(t: Track, d: CivilDate, amount: number, opts: { payoff?: boolean; collector?: boolean } = {}): Promise<Json> {
  const byCollector = opts.collector ?? (t.kind === 'micro' && !opts.payoff);
  const poster = byCollector ? (t.b.collectors.find((c) => c.id === t.collectorId) ?? t.b.collectors[0]!) : t.b.cashier;
  const method = byCollector
    ? 'cash'
    : weighted(
        t.kind === 'salary'
          ? { cash: 0.4, gcash: 0.2, bank: 0.15, payroll: 0.2, maya: 0.05 }
          : { cash: 0.5, gcash: 0.25, bank: 0.2, payroll: 0, maya: 0.05 },
      );
  const reference =
    method === 'cash' ? '' : method === 'payroll' ? `Payroll ${d.slice(0, 7)}` : `${method.toUpperCase()}-${int(10_000_000, 99_999_999)}`;

  // Now and then the cashier keys in a wrong amount and the manager reverses it
  if (!byCollector && !opts.payoff && amount >= 1_000_00 && chance(0.012)) {
    const wrong = await poster.post(`/loans/${t.id}/payments`, { date: d, amount: Math.floor(amount / 10), method, reference });
    const index = wrong.loan.payments.length - 1;
    await t.b.manager.post(`/loans/${t.id}/payments/${index}/reverse`, { reason: 'Wrong amount keyed in; reposted' });
    count('reversed');
  }
  const after = await poster.post(`/loans/${t.id}/payments`, { date: d, amount, method, reference, payoff: opts.payoff ?? false });
  count(opts.payoff ? 'payoff' : 'payment');
  if (byCollector) forRemittance.push({ t, index: after.loan.payments.length - 1 });
  if (after.loan.status === 'closed') {
    t.stage = 'done';
    count('closed');
    returnClient(t);
  } else {
    t.next = firstUnpaid(after.ledger);
  }
  return after;
}

async function regularPayments(t: Track, d: CivilDate) {
  if (t.next >= t.schedule.length || t.next >= t.stopAt) return;
  const due = t.schedule[t.next]!.dueDate;
  if (d < addDays(due, t.offsets[t.next]!)) return;
  if (t.payoffAt !== null && t.next >= t.payoffAt) {
    const quote = await t.b.cashier.get(`/loans/${t.id}/payoff?date=${d}`);
    await pay(t, d, quote.amount, { payoff: true });
    return;
  }
  const { ledger } = await t.b.cashier.get(`/loans/${t.id}`);
  const nextInst = ledger.installments.find((x: Json) => unpaid(x) > 0);
  let amount = Math.max(ledger.dueNow, nextInst ? unpaid(nextInst) : 0);
  if (ledger.outstanding - amount < 100_00) amount = ledger.outstanding;
  if (amount > 0) await pay(t, d, Math.min(amount, ledger.outstanding));
}

/** Past-due accounts: collector assignment, calls and visits, promises, restructures and write-offs */
async function collections(t: Track, d: CivilDate, saturday: boolean) {
  if (t.next < t.stopAt && t.writtenOffOn === null) return;
  if (t.writtenOffOn !== null) {
    if (t.recovery === d) {
      await pay(t, d, 1_000_00, { collector: false });
      count('recovery');
      t.recovery = null;
    }
    return;
  }
  const firstDue = t.schedule[t.next]?.dueDate;
  if (!firstDue || d <= firstDue) return;
  const dpd = daysBetween(firstDue, d);
  const collector = () => t.b.collectors.find((c) => c.id === t.collectorId)!;

  if (t.promise?.date === d) {
    const { ledger } = await t.b.cashier.get(`/loans/${t.id}`);
    await pay(t, d, Math.min(t.promise.amount, ledger.outstanding), { collector: true });
    t.promise = null;
    if (t.stage === 'done') return;
  }
  if (t.collectorId === null && dpd > 3) {
    t.collectorId = pick(t.b.collectors).id;
    await t.b.manager.put(`/loans/${t.id}/collector`, { collectorId: t.collectorId });
  }
  if (t.collectorId && (t.lastWorked === null || daysBetween(t.lastWorked, d) >= int(5, 9))) {
    t.lastWorked = d;
    const kind = pick(['call', 'call', 'sms', 'visit', 'visit'] as const);
    await collector().post(`/loans/${t.id}/activities`, {
      kind,
      outcome: pick(OUTCOMES[kind]),
      note: kind === 'visit' && chance(0.4) ? 'Spoke with the client at home; reminded of penalties.' : '',
    });
    count('activity');
    if (t.profile !== 'default' && t.promise === null && chance(0.5)) {
      const { ledger } = await t.b.cashier.get(`/loans/${t.id}`);
      const nextInst = ledger.installments.find((x: Json) => unpaid(x) > 0);
      const amount = Math.max(
        100_00,
        Math.min(ledger.outstanding, Math.round((nextInst ? unpaid(nextInst) : ledger.dueNow) * pick([0.5, 1]))),
      );
      let date = addDays(d, int(2, 6));
      while (!isBusinessDay(date)) date = addDays(date, 1);
      await collector().post(`/loans/${t.id}/promises`, { promisedDate: date, amount });
      count('promise');
      // Promises not kept are marked broken by the nightly sweep
      if (chance(0.6)) t.promise = { date, amount };
    }
  }
  if (!saturday) return;
  if (t.profile === 'restructure' && dpd >= 30 && dpd <= 75) await restructure(t, d);
  else if (dpd >= 180) {
    const detail = await t.b.manager.get(`/loans/${t.id}`);
    if (detail.ledger.dpd < 180) return;
    await t.b.manager.post(`/loans/${t.id}/write-off`);
    t.writtenOffOn = d;
    count('written off');
    if (t.kind === 'secured') {
      await t.b.manager.post(`/loans/${t.id}/foreclose`);
      count('foreclosed');
    } else if (chance(0.35)) {
      t.recovery = nextBusinessDay(d, int(5, 20));
    }
  }
}

async function restructure(t: Track, d: CivilDate) {
  const m = t.b.manager;
  const { ledger } = await m.get(`/loans/${t.id}`);
  if (ledger.outstanding < PRODUCTS[t.kind].minPrincipal) {
    // Too small to restructure under the product's minimum; it stays in collections
    t.profile = 'delinquent';
    return;
  }
  const installments = t.kind === 'micro' ? 26 : 24;
  const created = await m.post(`/loans/${t.id}/restructure`, { productId: productIds[t.kind], installments });
  const id = created.loan.id;
  await m.post(`/loans/${id}/submit`, { creditNotes: 'Client lost income for two months; restructure endorsed by the branch manager.' });
  await opsHead.post(`/loans/${id}/approve`);
  const prepared = await t.officer.post(`/loans/${id}/documents/prepare`, { releaseDate: d });
  await t.officer.post(`/loans/${id}/sign`, { termsHash: prepared.loan.termsHash });
  t.stage = 'done';
  count('restructured');
  const nt: Track = {
    ...t,
    id,
    loanNo: created.loanNo,
    principal: created.loan.terms.principal,
    profile: chance(0.75) ? 'good' : 'late',
    stage: 'approved',
    stopAt: Infinity,
    payoffAt: null,
    next: 0,
    collectorId: t.collectorId,
    lastWorked: null,
    promise: null,
  };
  tracks.push(nt);
  await releaseLoan(nt, true);
}

async function remitAll(keepToday: boolean) {
  const queue = forRemittance.splice(0);
  for (const { t, index } of queue) {
    if (keepToday && chance(0.85)) {
      forRemittance.push({ t, index });
      continue;
    }
    await t.b.cashier.post(`/loans/${t.id}/payments/${index}/remit`);
  }
}

// ---------- the simulation ----------

const FEATURED = { first: 'Juan', last: 'Dela Cruz', email: 'juan.delacruz@example.com' };
const featuredDay = nextBusinessDay(addDays(today, -95));
let anchors = 0;
const started = Date.now();
console.log(`Simulating ${START} to ${today}...`);

for (let d = START; d <= today; d = addDays(d, 1)) {
  const isToday = d === today;
  if (isToday) simulating = false;
  await startDay(d);
  if (!isBusinessDay(d)) continue;
  const saturday = weekday(d) === 6;

  await movePipeline(d, isToday);
  if (isToday) {
    // Two signed loans wait in the cashier's release queue
    for (const t of tracks.filter((x) => x.stage === 'approved').slice(0, Math.max(0, 2 - signedToday))) {
      const prepared = await t.officer.post(`/loans/${t.id}/documents/prepare`, { releaseDate: d });
      await t.officer.post(`/loans/${t.id}/sign`, { termsHash: prepared.loan.termsHash });
      t.stage = 'done';
    }
  }
  for (const t of tracks.filter((x) => x.stage === 'active')) {
    await regularPayments(t, d);
    if (t.stage === 'active') await collections(t, d, saturday);
  }
  await remitAll(isToday);

  for (const b of branchList) {
    if (b.spec.code === 'QC' && d === featuredDay) {
      await originate(b, d, {
        submit: true,
        forced: { kind: 'salary', profile: 'good', principal: 30_000_00, installments: 12, fixedClient: FEATURED },
      });
    }
    const n = (chance(b.spec.rate) ? 1 : 0) + (chance(b.spec.rate / 3) ? 1 : 0);
    for (let i = 0; i < n; i++) await originate(b, d, { submit: true });
    if (isToday) for (let i = 0; i < 2; i++) await originate(b, d, { submit: false });
  }

  if (saturday && !isToday) {
    await runSweep(deps);
    if (deps.chain?.network === 'fake' && (await runAnchor(deps)) !== null) anchors++;
  }
  if (weekday(d) === 6 && Number(d.slice(8)) <= 7) {
    console.log(`  ${d}: ${tracks.filter((t) => t.stage === 'active').length} active loans, ${requests} requests`);
  }
}

// Tonight's jobs, run now so the balances, reminders and anchors are current
await runSweep(deps);
await runReminders(deps);
try {
  if (deps.chain && (await runAnchor(deps)) !== null) anchors++;
} catch (e) {
  // e.g. an unfunded wallet; the data is complete and the nightly job publishes it later
  console.warn(`Anchoring failed (${(e as Error).message.split('\n')[0]}). Run it later from Admin › Audit & blockchain.`);
}

// Older notifications have been read; staff sessions made here are not needed
await conn.db
  .update(notifications)
  .set({ readAt: new Date(clock()) })
  .where(and(isNull(notifications.readAt), lt(notifications.createdAt, new Date(at10(addDays(today, -2))))));
await conn.db.delete(sessions).where(
  inArray(
    sessions.staffId,
    everyone.map((s) => s.id),
  ),
);

const verify = await verifyAuditChain(conn.db);
await app.close();
await conn.close();

console.log(
  `\nDone in ${Math.round((Date.now() - started) / 1000)}s: ${requests} requests, ${anchors} anchors, audit chain ${verify.ok ? 'intact' : 'BROKEN'}.`,
);
console.log(
  Object.entries(counts)
    .map(([k, v]) => `  ${k}: ${v}`)
    .join('\n'),
);
console.log('\nSign in with any of these (codes appear in the API log when MESSENGER=console):');
for (const s of everyone) console.log(`  ${s.role.padEnd(9)} ${s.name.padEnd(18)} ${s.email}`);
console.log(`  client portal      ${FEATURED.first} ${FEATURED.last}    ${FEATURED.email}`);
if (!verify.ok) process.exitCode = 1;
