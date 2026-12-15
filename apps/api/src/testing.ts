// The real app on in-process Postgres with a controllable clock and fake messaging, queue and storage.

import { createFieldCrypto, generateKeyB64, sessions, type Connection } from '@lendify/db';
import { createTestDb } from '@lendify/db/testing';
import type { StaffRole } from '@lendify/domain';
import { buildApp, type App } from './app.ts';
import { loadConfig } from './config.ts';
import type { Deps } from './context.ts';
import { fakeChain, memoryStorage, type Messenger, type Queue } from './ports.ts';
import { createStaff } from './services/staff.ts';

export const DAY = 86_400_000;

export interface Harness {
  app: App;
  deps: Deps;
  conn: Connection;
  /** Move time forward; sessions are kept alive */
  advance(ms: number): Promise<void>;
  /** Set the clock to 10am Manila on a date */
  setDate(date: string): Promise<void>;
  codes: Map<string, string>;
  sent: { to: string; text: string }[];
  jobs: { name: string; data: Record<string, unknown>; startAfter?: Date }[];
  close(): Promise<void>;
}

export async function createHarness(): Promise<Harness> {
  const conn = await createTestDb();
  let now = Date.UTC(2026, 0, 5, 2); // Monday 2026-01-05, 10am Manila
  const codes = new Map<string, string>();
  const sent: Harness['sent'] = [];
  const jobs: Harness['jobs'] = [];
  const capture = (to: string, text: string) => {
    sent.push({ to, text });
    const m = /^(\d{6})/.exec(text);
    if (m) codes.set(to, m[1]!);
  };
  const messenger: Messenger = {
    sendSms: async (to, text) => capture(to, text),
    sendEmail: async (to, _subject, text) => capture(to, text),
  };
  const queue: Queue = {
    async send(name, data, options) {
      jobs.push({ name, data, startAfter: options?.startAfter });
    },
  };
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'pglite://memory',
    ENCRYPTION_KEY: generateKeyB64(),
    LOOKUP_KEY: generateKeyB64(),
    OTP_PEPPER: 'test-pepper-0123456789',
    APP_ORIGIN: 'http://localhost:3000',
  });
  const deps: Deps = {
    config,
    db: conn.db,
    crypto: createFieldCrypto(config.ENCRYPTION_KEY, config.LOOKUP_KEY),
    clock: () => now,
    messenger,
    queue,
    storage: memoryStorage(),
    chain: fakeChain(),
  };
  const app = await buildApp(deps);
  const keepAlive = () => conn.db.update(sessions).set({ lastSeenAt: new Date(now), expiresAt: new Date(now + 12 * 3_600_000) });
  return {
    app,
    deps,
    conn,
    advance: async (ms) => {
      now += ms;
      await keepAlive();
    },
    setDate: async (date) => {
      now = Date.parse(`${date}T02:00:00Z`);
      await keepAlive();
    },
    codes,
    sent,
    jobs,
    close: async () => {
      await app.close();
      await conn.close();
    },
  };
}

/** Response bodies in tests are read field by field */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export interface Client {
  id: string;
  get(url: string): Promise<{ status: number; json: Json; body: Buffer; headers: Record<string, unknown> }>;
  post(url: string, body?: unknown): Promise<{ status: number; json: Json }>;
  put(url: string, body?: unknown): Promise<{ status: number; json: Json }>;
}

let phoneSeq = 0;

/** Create a staff member directly and sign them in */
export async function staffMember(
  h: Harness,
  role: StaffRole,
  opts: { branchId?: string | null; approvalLimit?: number | null; name?: string } = {},
): Promise<Client> {
  const phone = `+63917${String(10_000_000 + ++phoneSeq).slice(1)}`;
  const s = await createStaff(h.deps, null, {
    name: opts.name ?? `${role} ${phoneSeq}`,
    role,
    branchId: opts.branchId ?? null,
    approvalLimit: opts.approvalLimit ?? null,
    contact: { channel: 'sms', destination: phone },
    active: true,
  });
  return signIn(h, s.id, phone);
}

export async function signIn(h: Harness, id: string, phone: string): Promise<Client> {
  const contact = { channel: 'sms', destination: phone };
  const sent = await h.app.inject({ method: 'POST', url: '/api/auth/code', headers: { 'x-csrf': '1' }, payload: contact });
  if (sent.statusCode !== 204) throw new Error(`code request failed: ${sent.body}`);
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/auth/verify',
    headers: { 'x-csrf': '1' },
    payload: { contact, code: h.codes.get(phone) },
  });
  if (res.statusCode !== 200) throw new Error(`sign-in failed: ${res.body}`);
  return clientFor(h, id, String(res.headers['set-cookie']).split(';')[0]!);
}

export function clientFor(h: Harness, id: string, cookie: string): Client {
  const send = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) => {
    const res = await h.app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie, 'x-csrf': '1', ...(payload !== undefined ? { 'content-type': 'application/json' } : {}) },
      payload: payload as never,
    });
    let json: unknown = null;
    try {
      json = res.json();
    } catch {
      // PDF or empty
    }
    return { status: res.statusCode, json, body: res.rawPayload, headers: res.headers as Record<string, unknown> };
  };
  return {
    id,
    get: (url) => send('GET', url),
    post: (url, body) => send('POST', url, body ?? {}),
    put: (url, body) => send('PUT', url, body ?? {}),
  };
}
