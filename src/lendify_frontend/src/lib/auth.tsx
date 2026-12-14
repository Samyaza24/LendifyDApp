// Internet Identity session and the backend actor bound to it.

import { AuthClient } from '@icp-sdk/auth/client';
import { HttpAgent, type Identity } from '@icp-sdk/core/agent';
import type { Principal } from '@icp-sdk/core/principal';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createActor, type Lendify_backend } from '../bindings/lendify_backend';
import { DEV_LOGIN_ENABLED, devIdentity, saveDevUser, savedDevUser } from './devIdentity';
import { BACKEND_ID, HOST, IDENTITY_PROVIDER, IS_LOCAL } from './env';

export type Backend = Lendify_backend;

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
/** Never trust a sign-in for longer than this */
const SESSION_TTL_NS = 8n * 60n * 60n * 1_000_000_000n;
const SESSION_CHECK_MS = 60 * 1000;

type Session = { principal: Principal; backend: Backend };

type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out'; notice?: string }
  | { status: 'signed-in'; session: Session };

type AuthContextValue = {
  state: AuthState;
  signIn: () => Promise<void>;
  /** Local development only: sign in as a fixed test user */
  signInAsDevUser: (name: string) => Promise<void>;
  signOut: (notice?: string) => Promise<void>;
};

// One client per page, created before anyone can click "Sign in": the login
// window must open inside the click, with no await in between, or browsers block it.
let onIdle: () => void = () => {};
let client: AuthClient | null = null;
const clientReady = AuthClient.create({
  idleOptions: { idleTimeout: IDLE_TIMEOUT_MS, disableDefaultIdleCallback: true, onIdle: () => onIdle() },
}).then((c) => (client = c));

async function sessionFor(identity: Identity): Promise<Session> {
  // A local replica has its own root key. Never fetch it on mainnet.
  const agent = await HttpAgent.create({ host: HOST, identity, shouldFetchRootKey: IS_LOCAL });
  return { principal: identity.getPrincipal(), backend: createActor(BACKEND_ID, { agent }) };
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  const signOut = useCallback(async (notice?: string) => {
    if (import.meta.env.DEV) saveDevUser(null);
    try {
      await client?.logout();
    } finally {
      setState({ status: 'signed-out', notice });
    }
  }, []);

  // Restore a previous session on load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const c = await clientReady;
        // `import.meta.env.DEV` at each use lets production builds drop the test-user code
        const devUser = import.meta.env.DEV ? savedDevUser() : null;
        const identity = devUser ? await devIdentity(devUser) : (await c.isAuthenticated()) ? c.getIdentity() : null;
        const next: AuthState = identity ? { status: 'signed-in', session: await sessionFor(identity) } : { status: 'signed-out' };
        if (!cancelled) setState(next);
      } catch {
        if (!cancelled) setState({ status: 'signed-out' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Sign out when idle, and when the delegation runs out
  useEffect(() => {
    if (state.status !== 'signed-in' || (import.meta.env.DEV && savedDevUser())) return;
    onIdle = () => void signOut('You were signed out after 30 minutes without activity.');
    const timer = setInterval(async () => {
      if (client && !(await client.isAuthenticated())) void signOut('Your session expired. Please sign in again.');
    }, SESSION_CHECK_MS);
    return () => {
      onIdle = () => {};
      clearInterval(timer);
    };
  }, [state.status, signOut]);

  const signIn = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        if (!client) return reject(new Error('Sign-in is still loading'));
        const c = client;
        void c.login({
          identityProvider: IDENTITY_PROVIDER,
          maxTimeToLive: SESSION_TTL_NS,
          onSuccess: () =>
            sessionFor(c.getIdentity()).then((session) => {
              setState({ status: 'signed-in', session });
              resolve();
            }, reject),
          onError: (err) => reject(new Error(err ?? 'Sign-in failed')),
        });
      }),
    [],
  );

  const signInAsDevUser = useCallback(async (name: string) => {
    if (!import.meta.env.DEV || !DEV_LOGIN_ENABLED) throw new Error('Test users exist only on the local dev server');
    const session = await sessionFor(await devIdentity(name));
    saveDevUser(name);
    setState({ status: 'signed-in', session });
  }, []);

  const value = useMemo(() => ({ state, signIn, signInAsDevUser, signOut }), [state, signIn, signInAsDevUser, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** The signed-in session. Only valid below the signed-in part of the tree. */
export function useSession(): Session {
  const { state } = useAuth();
  if (state.status !== 'signed-in') throw new Error('Not signed in');
  return state.session;
}
