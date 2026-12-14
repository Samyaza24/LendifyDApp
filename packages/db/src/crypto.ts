// Field-level encryption for personal data (AES-256-GCM) and keyed lookup hashes
// (HMAC-SHA256) so a contact can be found without decrypting every row.
// Keys come from the secret manager, never from the database.

import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const VERSION = 'v1';

export interface FieldCrypto {
  encrypt(plain: string): string;
  decrypt(stored: string): string;
  encryptOptional(plain: string | null | undefined): string | null;
  decryptOptional(stored: string | null): string | null;
  /** Stable keyed hash for equality lookups (e.g. sign-in by phone) */
  lookup(value: string): string;
}

function key(name: string, base64: string): Buffer {
  const k = Buffer.from(base64, 'base64');
  if (k.length !== 32) throw new Error(`${name} must be 32 bytes, base64-encoded`);
  return k;
}

export function createFieldCrypto(encryptionKeyB64: string, lookupKeyB64: string): FieldCrypto {
  const encKey = key('ENCRYPTION_KEY', encryptionKeyB64);
  const lookupKey = key('LOOKUP_KEY', lookupKeyB64);

  const encrypt = (plain: string) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encKey, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [VERSION, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
  };

  const decrypt = (stored: string) => {
    const [version, iv, tag, data] = stored.split(':');
    if (version !== VERSION || !iv || !tag || !data) throw new Error('Unrecognised encrypted value');
    const decipher = createDecipheriv('aes-256-gcm', encKey, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  };

  return {
    encrypt,
    decrypt,
    encryptOptional: (p) => (p === null || p === undefined || p === '' ? null : encrypt(p)),
    decryptOptional: (s) => (s === null ? null : decrypt(s)),
    lookup: (value) => createHmac('sha256', lookupKey).update(value.trim().toLowerCase()).digest('hex'),
  };
}

/** For local development and tests only */
export function generateKeyB64(): string {
  return randomBytes(32).toString('base64');
}
