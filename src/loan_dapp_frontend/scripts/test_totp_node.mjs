// Node test harness for Web Crypto TOTP utils
import { randomBase32Secret, generateTotp, verifyTotp, buildOtpauthUri } from '../src/utils/totp.js';

// Polyfill Web Crypto in Node if needed
if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    const { webcrypto } = await import('crypto');
    globalThis.crypto = webcrypto;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
    const issuer = 'LoanDApp';
    const account = 'test@example.com';
    const secretBase32 = randomBase32Secret(32);
    const uri = buildOtpauthUri(secretBase32, `${issuer}:${account}`, issuer);

    console.log('Secret (base32):', secretBase32);
    console.log('otpauth URI:', uri);

    const code = await generateTotp(secretBase32, Date.now(), 30);
    console.log('Generated TOTP:', code);

    const ok = await verifyTotp(code, secretBase32, 1, 30);
    console.log('Verify immediately:', ok);

    await sleep(31000); // wait just over one step
    const code2 = await generateTotp(secretBase32, Date.now(), 30);
    const ok2 = await verifyTotp(code2, secretBase32, 1, 30);
    console.log('Verify after 31s new code:', ok2);

    if (!ok || !ok2) {
        console.error('TOTP verification failed.');
        process.exit(1);
    }
    console.log('TOTP utils working as expected.');
}

main().catch(err => { console.error(err); process.exit(1); });
