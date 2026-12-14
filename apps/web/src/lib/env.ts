// Where the canisters are. `dfx deploy` writes the ids to the repo root .env.

export const BACKEND_ID = import.meta.env.CANISTER_ID_LENDIFY_BACKEND;
const LOCAL_II_ID = import.meta.env.CANISTER_ID_INTERNET_IDENTITY;

export const IS_LOCAL = (import.meta.env.DFX_NETWORK ?? 'local') !== 'ic';

/**
 * Where the agent sends calls. Locally that is this page's own origin: the Vite
 * dev server proxies /api to the replica, and the asset canister is the replica.
 */
export const HOST = IS_LOCAL ? window.location.origin : 'https://icp-api.io';

export const IDENTITY_PROVIDER = IS_LOCAL ? `http://${LOCAL_II_ID}.localhost:4943` : 'https://identity.ic0.app';

if (!BACKEND_ID) {
  console.error('CANISTER_ID_LENDIFY_BACKEND is not set. Run `dfx deploy` so the root .env exists, then restart Vite.');
}
