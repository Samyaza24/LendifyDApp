// services/actor.js
import { HttpAgent } from "@dfinity/agent";
import { AuthClient } from "@dfinity/auth-client";
import { DelegationIdentity, isDelegationValid } from "@dfinity/identity";
import { createActor, canisterId } from "declarations/loan_dapp_backend";

// Sign users out after this long without activity, and never trust a login for
// longer than the delegation lifetime below.
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const SESSION_TTL_NS = 8n * 60n * 60n * 1_000_000_000n;

// Local Internet Identity canister id. dfx exposes it as CANISTER_ID_INTERNET_IDENTITY;
// the fallback is the id a fresh local replica assigns to the first canister it creates.
const LOCAL_II_CANISTER_ID =
  (typeof process !== "undefined" && process.env && process.env.CANISTER_ID_INTERNET_IDENTITY) ||
  "bkyz2-fmaaa-aaaaa-qaaaq-cai";

export const SESSION_EXPIRED_EVENT = "lendify:session-expired";

let authClient = null;
let loanActor = null;
let principal = null;
let sessionIdentity = null;

function isLocalEnv() {
  const network = (import.meta?.env?.DFX_NETWORK || "local").toLowerCase();
  // The dev server is localhost:3000; a canister served by the local replica is <id>.localhost:4943
  const host = typeof window !== "undefined" ? window.location.hostname : "";
  const isLocalHost = host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
  return network !== "ic" && isLocalHost;
}

function clearSession() {
  loanActor = null;
  principal = null;
  sessionIdentity = null;
}

// A delegated login stops working when its delegation expires. Check it before
// using it so the user is sent back to the login screen instead of seeing
// opaque replica errors.
export function isSessionValid() {
  if (!sessionIdentity) return false;
  return !(sessionIdentity instanceof DelegationIdentity) || isDelegationValid(sessionIdentity.getDelegation());
}

async function getAuthClient_() {
  if (!authClient) {
    authClient = await AuthClient.create({
      idleOptions: {
        idleTimeout: IDLE_TIMEOUT_MS,
        disableDefaultIdleCallback: true,
        onIdle: async () => {
          await logout();
          window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        },
      },
    });
  }
  return authClient;
}

export async function initActor() {
  const local = isLocalEnv();
  const client = await getAuthClient_();

  if (!(await client.isAuthenticated())) {
    return { authenticated: false, authClient: client };
  }

  const identity = client.getIdentity();
  if (identity instanceof DelegationIdentity && !isDelegationValid(identity.getDelegation())) {
    await client.logout();
    clearSession();
    return { authenticated: false, authClient: client };
  }
  sessionIdentity = identity;
  principal = identity.getPrincipal().toString();

  // Local replica listens on 127.0.0.1:4943, not on the vite dev server origin
  const host = local ? "http://127.0.0.1:4943" : "https://ic0.app";
  const agent = new HttpAgent({ host, identity });

  // Local replicas have their own root key. Never do this against the real network.
  if (local) {
    await agent.fetchRootKey();
  }

  loanActor = createActor(canisterId, { agent });
  return { authenticated: true, actor: loanActor, principal };
}

export async function login() {
  const local = isLocalEnv();
  const client = await getAuthClient_();
  const identityProvider = local
    ? `http://${LOCAL_II_CANISTER_ID}.localhost:4943/`
    : "https://identity.ic0.app";

  return new Promise((resolve, reject) => {
    client.login({
      identityProvider,
      maxTimeToLive: SESSION_TTL_NS,
      onSuccess: () => initActor().then(resolve, reject),
      onError: (err) => reject(err || new Error("Login failed")),
    });
  });
}

export async function logout() {
  try {
    await authClient?.logout();
  } finally {
    clearSession();
    // Drop anything the service worker may have cached for this user
    if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({ type: "CLEAR_CACHE" });
    }
  }
}

export function getActor() {
  if (!loanActor) {
    throw new Error("Actor not initialized. Please sign in first.");
  }
  return loanActor;
}

export function getPrincipal() {
  if (!principal) {
    throw new Error("Principal not available. Please sign in first.");
  }
  return principal;
}

export function getAuthClient() {
  return authClient;
}

// Export for use in service layer
export { canisterId };
