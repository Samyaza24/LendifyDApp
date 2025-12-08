// Basic backend TOTP endpoint smoke test via @dfinity/agent
import { HttpAgent } from '@dfinity/agent';
import { Ed25519KeyIdentity } from '@dfinity/identity';
import { createActor } from '../src/declarations/loan_dapp_backend/index.js';
import fs from 'fs/promises';

// Bring in frontend totp utils for generating a base32 secret
import { randomBase32Secret } from '../src/loan_dapp_frontend/src/utils/totp.js';

// Web Crypto for hashing backup codes
if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    const { webcrypto } = await import('crypto');
    globalThis.crypto = webcrypto;
}

async function sha256Hex(message) {
    const enc = new TextEncoder();
    const data = enc.encode(message);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function genBackupCodes(n = 4) {
    const out = [];
    for (let i = 0; i < n; i++) {
        const bytes = new Uint8Array(8);
        crypto.getRandomValues(bytes);
        out.push(Array.from(bytes).map(b => (b % 10).toString()).join('').slice(0, 8));
    }
    return out;
}

async function main() {
    // Create a fresh identity for this smoke test
    const seed = new Uint8Array(32);
    crypto.getRandomValues(seed);
    const identity = Ed25519KeyIdentity.generate(seed);

    const host = 'http://127.0.0.1:4943';
    const agent = new HttpAgent({ host, identity });
    await agent.fetchRootKey();

    const idsRaw = await fs.readFile(new URL('../.dfx/local/canister_ids.json', import.meta.url));
    const ids = JSON.parse(idsRaw.toString());
    const backendId = ids?.loan_dapp_backend?.local;
    if (!backendId) throw new Error('Missing loan_dapp_backend canister id in .dfx/local/canister_ids.json');
    const actor = createActor(backendId, { agent });

    const initial = await actor.isTotpEnabled();
    console.log('Initial isTotpEnabled:', initial);

    const secret = randomBase32Secret(32);
    const backups = genBackupCodes(4);
    const hashed = await Promise.all(backups.map(sha256Hex));

    const enabled = await actor.enableTotp(secret, hashed, 1n);
    console.log('enableTotp returned:', enabled);

    const afterEnable = await actor.isTotpEnabled();
    console.log('After enable isTotpEnabled:', afterEnable);

    const consumed = await actor.consumeTotpBackup(hashed[0]);
    console.log('consumeTotpBackup first returned:', consumed);
    const consumedAgain = await actor.consumeTotpBackup(hashed[0]);
    console.log('consumeTotpBackup same again returned:', consumedAgain);

    const disabled = await actor.disableTotp();
    console.log('disableTotp returned:', disabled);

    const afterDisable = await actor.isTotpEnabled();
    console.log('After disable isTotpEnabled:', afterDisable);

    if (initial !== false || enabled !== true || afterEnable !== true || consumed !== true || consumedAgain !== false || disabled !== true || afterDisable !== false) {
        console.error('TOTP backend smoke test FAILED');
        process.exit(1);
    }
    console.log('TOTP backend smoke test PASSED');
}

main().catch(err => { console.error(err); process.exit(1); });
