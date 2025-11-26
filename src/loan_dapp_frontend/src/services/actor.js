// services/actor.js
import { HttpAgent } from "@dfinity/agent";
import { AuthClient } from "@dfinity/auth-client";
import { Ed25519KeyIdentity } from "@dfinity/identity";
import { createActor, canisterId } from "declarations/loan_dapp_backend";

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
  console.log("🚀 initActor - Local environment:", local);
  
  let identity;
  
  if (local) {
    // LOCAL DEVELOPMENT: Use mock identity (no II needed)
    identity = createMockIdentity();
    principal = identity.getPrincipal().toString();
    console.log("✅ LOCAL MODE - Mock identity:", principal);
  } else {
    // PRODUCTION: Use real Internet Identity
    authClient = await AuthClient.create();
    const isAuth = await authClient.isAuthenticated();
    
    if (!isAuth) {
      console.log("❌ Not authenticated");
      return { authenticated: false, authClient };
    }
    
    identity = await authClient.getIdentity();
    principal = identity.getPrincipal().toString();
    console.log("✅ PRODUCTION - Authenticated:", principal);
  }

  // Create agent
  const host = local ? window.location.origin : "https://ic0.app";
  const agent = new HttpAgent({ host, identity });
  
  // Fetch root key for local development (disables certificate verification)
  if (local) {
    try {
      await agent.fetchRootKey();
      console.log("✅ Root key fetched - certificate verification disabled");
    } catch (err) {
      console.error("❌ Failed to fetch root key:", err);
    }
  }

  // Create actor
  loanActor = createActor(canisterId, { agent });
  window.loanActor = loanActor;
  
  console.log("✅ Actor initialized successfully");
  console.log("📍 Canister ID:", canisterId);
  
  return { authenticated: true, actor: loanActor, principal };
}

export async function login() {
  const local = isLocalEnv();
  console.log("🔐 Login called - Local environment:", local);
  
  if (local) {
    // LOCAL: Auto-login with mock identity (no popup)
    console.log("✅ LOCAL MODE - Auto-login with mock identity");
    return await initActor();
  }
  
  // PRODUCTION: Show Internet Identity popup
  console.log("🌐 PRODUCTION - Opening Internet Identity...");
  authClient = authClient || await AuthClient.create();
  const identityProvider = "https://identity.ic0.app/#authorize";

  return new Promise((resolve, reject) => {
    let settled = false;
    try {
      authClient.login({
        identityProvider,
        onSuccess: async () => {
          if (settled) return;
          settled = true;
          try {
            const res = await initActor();
            console.log("✅ Login successful");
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