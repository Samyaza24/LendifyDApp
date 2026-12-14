// A real app on in-process Postgres, with a controllable clock and fake
// messaging, queue and storage. Used by the integration tests.

import { createFieldCrypto, generateKeyB64, sessions, users, type Connection } from '@lendify/db';
import { createTestDb } from '@lendify/db/testing';
import { eq } from 'drizzle-orm';
import { buildApp, type App } from './app.ts';
import { loadConfig } from './config.ts';
import type { Deps } from './context.ts';
import type { Role } from './dto.ts';
import { memoryStorage, type Messenger, type Queue } from './ports.ts';

export const DAY = 86_400_000;

export interface Harness {
  app: App;
  deps: Deps;
  conn: Connection;
  /**
   * Move time forward. Sessions are kept alive unless `idle` is set, so tests about
   * loans are not also tests about session expiry.
   */
  advance(ms: number, opts?: { idle?: boolean }): Promise<void>;
  /** Latest sign-in code sent to a phone or email */
  codes: Map<string, string>;
  jobs: { name: string; data: Record<string, unknown> }[];
  close(): Promise<void>;
}

export async function createHarness(): Promise<Harness> {
  const conn = await createTestDb();
  let now = Date.UTC(2027, 0, 4, 1); // a Monday, 9am in Manila
  const codes = new Map<string, string>();
  const jobs: Harness['jobs'] = [];
  const capture = (to: string, text: string) => {
    const m = /^(\d{6})/.exec(text);
    if (m) codes.set(to, m[1]!);
  };
  const messenger: Messenger = {
    async sendSms(to, text) {
      capture(to, text);
    },
    async sendEmail(to, _subject, text) {
      capture(to, text);
    },
  };
  const queue: Queue = {
    async send(name, data) {
      jobs.push({ name, data });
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
  };
  const app = await buildApp(deps);
  return {
    app,
    deps,
    conn,
    advance: async (ms, opts = {}) => {
      now += ms;
      if (!opts.idle) await conn.db.update(sessions).set({ lastSeenAt: new Date(now), expiresAt: new Date(now + 30 * DAY) });
    },
    codes,
    jobs,
    close: async () => {
      await app.close();
      await conn.close();
    },
  };
}

/** Response bodies in tests are read field by field, so they stay untyped */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export interface Client {
  id: string;
  handle: string;
  cookie: string;
  get(url: string): Promise<{ status: number; json: Json; body: Buffer; headers: Record<string, unknown> }>;
  post(url: string, body?: unknown): Promise<{ status: number; json: Json }>;
  put(url: string, body?: unknown): Promise<{ status: number; json: Json }>;
  del(url: string): Promise<{ status: number; json: Json }>;
}

/** Sign up a person by phone and return a client that carries their session cookie */
export async function signUp(h: Harness, name: string, phone: string, role: Role = 'user'): Promise<Client> {
  const contact = { channel: 'sms', destination: phone };
  const sent = await h.app.inject({ method: 'POST', url: '/api/auth/code', headers: { 'x-csrf': '1' }, payload: contact });
  if (sent.statusCode !== 204) throw new Error(`code request failed: ${sent.body}`);
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/auth/verify',
    headers: { 'x-csrf': '1' },
    payload: { contact, code: h.codes.get(phone), signup: { displayName: name, acceptTerms: true } },
  });
  if (res.statusCode !== 200) throw new Error(`sign-up failed: ${res.body}`);
  const cookie = String(res.headers['set-cookie']).split(';')[0]!;
  const me = res.json();
  if (role !== 'user') await h.deps.db.update(users).set({ role }).where(eq(users.id, me.id));
  return clientFor(h, me.id, me.handle, cookie);
}

export function clientFor(h: Harness, id: string, handle: string, cookie: string): Client {
  const send = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => {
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
      // not JSON (PDF, receipt, empty)
    }
    return { status: res.statusCode, json, body: res.rawPayload, headers: res.headers as Record<string, unknown> };
  };
  return {
    id,
    handle,
    cookie,
    get: (url) => send('GET', url),
    post: (url, body) => send('POST', url, body ?? {}),
    put: (url, body) => send('PUT', url, body ?? {}),
    del: (url) => send('DELETE', url),
  };
}
