// The outside world, behind small interfaces so tests and local development
// run without SMS, email or cloud storage accounts.

import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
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

/** Publishes a 32-byte hash on a public chain */
export interface Chain {
  network: string;
  publish(rootHex: string): Promise<{ txHash: string; blockNumber: number }>;
  explorerTxUrl(txHash: string): string;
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

/** Appends each message as a JSON line (end-to-end tests read sign-in codes from it) */
export function fileMessenger(file: string): Messenger {
  const append = async (entry: Record<string, string>) => {
    await mkdir(path.dirname(path.resolve(file)), { recursive: true });
    await appendFile(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  };
  return {
    sendSms: (to, text) => append({ channel: 'sms', to, text }),
    sendEmail: (to, subject, text) => append({ channel: 'email', to, subject, text }),
  };
}

export function messengerFor(config: Config, log: FastifyBaseLogger | Console): Messenger {
  if (config.MESSENGER === 'live') return liveMessenger(config);
  return config.MESSENGER === 'file' ? fileMessenger(config.MESSAGE_LOG) : consoleMessenger(log);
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

// ---------- chains ----------

export async function chainFor(config: Config): Promise<Chain | null> {
  if (config.CHAIN_DRIVER === 'evm') return evmChain(config);
  return config.CHAIN_DRIVER === 'fake' ? fakeChain() : null;
}

/** Records publications in memory (development and tests) */
export function fakeChain(): Chain & { published: string[] } {
  const published: string[] = [];
  return {
    network: 'fake',
    published,
    async publish(rootHex) {
      published.push(rootHex);
      return { txHash: `0x${rootHex}`, blockNumber: published.length };
    },
    explorerTxUrl: (txHash) => `about:blank#${txHash}`,
  };
}

/** A zero-value transaction to the wallet itself carrying the root as calldata (no contract needed) */
export async function evmChain(config: Config): Promise<Chain> {
  const { createWalletClient, createPublicClient, http, defineChain } = await import('viem');
  const { privateKeyToAccount } = await import('viem/accounts');
  const { base, baseSepolia } = await import('viem/chains');
  const chain =
    config.CHAIN_ID === base.id
      ? base
      : config.CHAIN_ID === baseSepolia.id
        ? baseSepolia
        : defineChain({
            id: config.CHAIN_ID,
            name: `chain-${config.CHAIN_ID}`,
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: { default: { http: [config.CHAIN_RPC_URL!] } },
          });
  const account = privateKeyToAccount(config.CHAIN_PRIVATE_KEY as `0x${string}`);
  const transport = http(config.CHAIN_RPC_URL);
  const wallet = createWalletClient({ account, chain, transport });
  const reader = createPublicClient({ chain, transport });
  return {
    network: chain.name,
    async publish(rootHex) {
      const hash = await wallet.sendTransaction({ to: account.address, value: 0n, data: `0x${rootHex}` });
      const receipt = await reader.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error(`Anchor transaction ${hash} failed`);
      return { txHash: hash, blockNumber: Number(receipt.blockNumber) };
    },
    explorerTxUrl: (txHash) => `${config.CHAIN_EXPLORER_URL}/tx/${txHash}`,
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
