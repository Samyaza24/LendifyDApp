// services/actor.js
import { HttpAgent } from "@dfinity/agent";
import { AuthClient } from "@dfinity/auth-client";
import { Ed25519KeyIdentity } from "@dfinity/identity";
import { createActor, canisterId } from "declarations/loan_dapp_backend";
import { AUTH } from "../config/constants";

let authClient = null;
let loanActor = null;
let principal = null;
let mockIdentity = null;

function isLocalEnv() {
  const network = (import.meta?.env?.DFX_NETWORK || "local").toLowerCase();
  const isLocalHost = typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname);
  return network !== "ic" && isLocalHost;
}

// Create a unique mock identity for each browser session
function createMockIdentity() {
  if (mockIdentity) return mockIdentity;

  // Check if we have a stored identity in sessionStorage
  const storedSeed = sessionStorage.getItem('mockIdentitySeed');

  let seed;
  if (storedSeed) {
    // Use existing seed from this session
    seed = new Uint8Array(JSON.parse(storedSeed));
  } else {
    // Generate random seed for new session
    seed = new Uint8Array(32);
    crypto.getRandomValues(seed);
    // Store it so refreshing keeps the same identity
    sessionStorage.setItem('mockIdentitySeed', JSON.stringify(Array.from(seed)));
  }

  mockIdentity = Ed25519KeyIdentity.generate(seed);
  return mockIdentity;
}

export async function initActor() {
  const local = isLocalEnv();
  const forceII = AUTH?.FORCE_II_ON_LOCAL === true;
  const useMock = local && !forceII;

  let identity;

  if (useMock) {
    // LOCAL DEVELOPMENT: Use mock identity (no II needed)
    identity = createMockIdentity();
    principal = identity.getPrincipal().toString();
  } else {
    // PRODUCTION: Use real Internet Identity
    if (!authClient) {
      authClient = await AuthClient.create();
    }
    const isAuth = await authClient.isAuthenticated();

    if (!isAuth) {
      return { authenticated: false, authClient };
    }

    identity = await authClient.getIdentity();
    principal = identity.getPrincipal().toString();
  }

  // Create agent
  // For local development the replica runs on 127.0.0.1:4943, NOT the vite dev server origin (3000)
  const host = local ? "http://127.0.0.1:4943" : "https://ic0.app";
  const agent = new HttpAgent({ host, identity });

  // Fetch root key for local development (disables certificate verification)
  if (local) {
    try {
      await agent.fetchRootKey();
    } catch (err) {
      console.error("❌ Failed to fetch root key:", err);
    }
  }

  // Create actor
  console.log("🔧 Creating actor with canisterId:", canisterId);
  console.log("🔧 Agent host:", host);
  loanActor = createActor(canisterId, { agent });
  window.loanActor = loanActor;

  console.log("✅ Actor created successfully");
  return { authenticated: true, actor: loanActor, principal };
}

export async function login() {
  const local = isLocalEnv();
  const forceII = AUTH?.FORCE_II_ON_LOCAL === true;
  const useMock = local && !forceII;

  if (useMock) {
    // LOCAL: Auto-login with mock identity (no popup)
    return await initActor();
  }

  // Internet Identity popup (local or production)
  authClient = authClient || await AuthClient.create();
  // Use local II when running against local replica; fall back to ic0 for prod
  const localIiCanister = "bkyz2-fmaaa-aaaaa-qaaaq-cai";
  const identityProvider = local
    ? `http://bkyz2-fmaaa-aaaaa-qaaaq-cai.localhost:4943/`
    : "https://identity.ic0.app/#authorize";

  return new Promise((resolve, reject) => {
    let settled = false;
    try {
      authClient.login({
        identityProvider,
        // Explicitly set derivation origin for local development
        derivationOrigin: local ? undefined : "https://identity.ic0.app",
        onSuccess: async () => {
          if (settled) return;
          settled = true;
          try {
            const res = await initActor();
            resolve(res);
          } catch (e) {
            console.error("❌ Init actor failed:", e);
            reject(e);
          }
        },
        onError: (err) => {
          if (settled) return;
          settled = true;
          console.error("❌ Login failed:", err);
          reject(err || new Error("Login failed"));
        },
        maxTimeToLive: BigInt(24n * 60n * 60n * 1_000_000_000n),
      });
    } catch (err) {
      if (settled) return;
      settled = true;
      console.error("❌ Login exception:", err);
      reject(err);
    }
  });
}

export async function logout() {
  await authClient?.logout();
  loanActor = null;
  principal = null;
}

export function getActor() {
  if (!loanActor) {
    throw new Error('Actor not initialized. Please sign in first.');
  }
  return loanActor;
}

export function getPrincipal() {
  if (!principal) {
    throw new Error('Principal not available. Please sign in first.');
  }
  return principal;
}

export function getAuthClient() {
  return authClient;
}

// Export for use in service layer
export { canisterId };