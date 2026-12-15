// The outside world, behind small interfaces so tests and local development
// run without SMS, email or cloud storage accounts.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from './config.ts';

export type Clock = () => number;

export interface Messenger {
  sendSms(to: string, text: string): Promise<void>;
  sendEmail(to: string, subject: string, text: string): Promise<void>;
}

/** Background work handed to the worker (src/worker.ts) */
export interface Queue {
  send(name: JobName, data: Record<string, unknown>, options?: { startAfter?: Date }): Promise<void>;
}

export type JobName = 'message.send';

export interface Recipient {
  type: 'staff' | 'client';
  id: string;
}

export interface MessageJob {
  to: Recipient;
  subject: string;
  text: string;
  channels: ('sms' | 'email')[];
}

export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: Buffer; contentType: string } | null>;
}

// ---------- messengers ----------

export function consoleMessenger(log: FastifyBaseLogger | Console): Messenger {
  return {
    async sendSms(to, text) {
      log.info(`[sms to ${to}] ${text}`);
    },
    async sendEmail(to, subject, text) {
      log.info(`[email to ${to}] ${subject}: ${text}`);
    },
  };
}

/** Semaphore (Philippine SMS) and Resend (email), over plain HTTPS */
export function liveMessenger(config: Config): Messenger {
  return {
    async sendSms(to, text) {
      const res = await fetch('https://api.semaphore.co/api/v4/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ apikey: config.SEMAPHORE_API_KEY!, number: to, message: text, sendername: config.SMS_SENDER_NAME }),
      });
      if (!res.ok) throw new Error(`SMS failed: ${res.status} ${await res.text()}`);
    },
    async sendEmail(to, subject, text) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: config.EMAIL_FROM, to, subject, text }),
      });
      if (!res.ok) throw new Error(`Email failed: ${res.status} ${await res.text()}`);
    },
  };
}

// ---------- storage ----------

export function diskStorage(dir: string): Storage {
  const file = (key: string) => {
    const p = path.resolve(dir, key);
    if (!p.startsWith(path.resolve(dir))) throw new Error('Invalid storage key');
    return p;
  };
  return {
    async put(key, body, contentType) {
      await mkdir(path.dirname(file(key)), { recursive: true });
      await writeFile(file(key), body);
      await writeFile(`${file(key)}.type`, contentType);
    },
    async get(key) {
      try {
        return { body: await readFile(file(key)), contentType: await readFile(`${file(key)}.type`, 'utf8') };
      } catch {
        return null;
      }
    },
  };
}

/** S3 or any S3-compatible store (Cloudflare R2, MinIO) */
export function s3Storage(config: Config): Storage {
  const client = new S3Client({
    region: config.S3_REGION,
    endpoint: config.S3_ENDPOINT,
    forcePathStyle: !!config.S3_ENDPOINT,
    credentials:
      config.S3_ACCESS_KEY_ID && config.S3_SECRET_ACCESS_KEY
        ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY }
        : undefined,
  });
  const Bucket = config.S3_BUCKET!;
  return {
    async put(key, body, contentType) {
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType, ServerSideEncryption: 'AES256' }));
    },
    async get(key) {
      try {
        const out = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        return { body: Buffer.from(await out.Body!.transformToByteArray()), contentType: out.ContentType ?? 'application/octet-stream' };
      } catch (e) {
        if ((e as { name?: string }).name === 'NoSuchKey') return null;
        throw e;
      }
    },
  };
}

export function memoryStorage(): Storage & { files: Map<string, { body: Buffer; contentType: string }> } {
  const files = new Map<string, { body: Buffer; contentType: string }>();
  return {
    files,
    async put(key, body, contentType) {
      files.set(key, { body, contentType });
    },
    async get(key) {
      return files.get(key) ?? null;
    },
  };
}
