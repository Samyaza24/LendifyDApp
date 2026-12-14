// Development-only test identities, so several people can be played on one
// machine without Internet Identity. Each name always maps to the same principal.
//
// Only available on the Vite dev server against a local replica: production
// builds replace `import.meta.env.DEV` with false and drop this path entirely.

import { Ed25519KeyIdentity } from '@icp-sdk/core/identity';
import { IS_LOCAL } from './env';

export const DEV_LOGIN_ENABLED = import.meta.env.DEV && IS_LOCAL;
export const DEV_USERS = ['Alice', 'Bob', 'Carol'] as const;

const KEY = 'lendify:dev-user';

export async function devIdentity(name: string): Promise<Ed25519KeyIdentity> {
  const seed = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`lendify-dev-user:${name}`));
  return Ed25519KeyIdentity.generate(new Uint8Array(seed));
}

/** The dev user this tab is signed in as, if any. Per tab, so two tabs can be two people. */
export function savedDevUser(): string | null {
  if (!DEV_LOGIN_ENABLED) return null;
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveDevUser(name: string | null) {
  try {
    if (name) sessionStorage.setItem(KEY, name);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Without storage the dev sign-in lasts until reload
  }
}
