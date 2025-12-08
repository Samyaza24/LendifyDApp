// Minimal browser-native TOTP implementation (RFC 6238 with SHA-1)
// Avoids otplib to remove Node Buffer dependency issues.

// Base32 decode (RFC 4648) without padding handling (strip '=')
export function base32Decode(base32) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const clean = base32.replace(/=+$/, '').toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = '';
    for (const c of clean) {
        const val = alphabet.indexOf(c);
        if (val === -1) continue;
        bits += val.toString(2).padStart(5, '0');
    }
    const bytes = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) {
        bytes.push(parseInt(bits.substring(i, i + 8), 2));
    }
    return new Uint8Array(bytes);
}

function counterBuffer(counter) {
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    // Big-endian 64-bit
    view.setUint32(0, Math.floor(counter / 0x100000000));
    view.setUint32(4, counter & 0xffffffff);
    return new Uint8Array(buf);
}

export async function generateTotp(secret, time = Date.now(), step = 30) {
    const keyBytes = base32Decode(secret);
    const counter = Math.floor(time / 1000 / step);
    const cBuf = counterBuffer(counter);
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, cBuf));
    const offset = sig[sig.length - 1] & 0x0f;
    const binary = ((sig[offset] & 0x7f) << 24) | (sig[offset + 1] << 16) | (sig[offset + 2] << 8) | (sig[offset + 3]);
    const code = binary % 1_000_000;
    return code.toString().padStart(6, '0');
}

export async function verifyTotp(token, secret, window = 1, step = 30) {
    const t = Date.now();
    const trimmed = (token || '').trim();
    if (!/^[0-9]{6}$/.test(trimmed)) return false;
    for (let w = -window; w <= window; w++) {
        const candidate = await generateTotp(secret, t + w * step * 1000, step);
        if (candidate === trimmed) return true;
    }
    return false;
}

export function buildOtpauthUri(secret, label, issuer) {
    return `otpauth://totp/${encodeURIComponent(label)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function randomBase32Secret(length = 32) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
    return out;
}
