// Configuration from environment variables, validated once at start-up.
// See .env.example at the repo root for every variable.

import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1')
  .optional();

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    HOST: z.string().default('0.0.0.0'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    /** The web app's origin; the only origin allowed to make credentialed calls */
    APP_ORIGIN: z.string().url().default('http://localhost:3000'),
    /** 32-byte base64 keys from the secret manager */
    ENCRYPTION_KEY: z.string().min(1, 'ENCRYPTION_KEY is required'),
    LOOKUP_KEY: z.string().min(1, 'LOOKUP_KEY is required'),
    OTP_PEPPER: z.string().min(16, 'OTP_PEPPER must be at least 16 characters'),
    COOKIE_SECURE: bool,
    TRUST_PROXY: bool,
    /** Rate-limit store shared by all instances. Without it, limits are per instance. */
    REDIS_URL: z.string().optional(),

    STORAGE_DRIVER: z.enum(['disk', 's3']).default('disk'),
    STORAGE_DIR: z.string().default('.data/uploads'),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default('auto'),
    S3_ENDPOINT: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),

    /** console: print codes and messages to the log (development only) */
    MESSENGER: z.enum(['console', 'file', 'live']).default('console'),
    /** file messenger: append messages as JSON lines here (end-to-end tests) */
    MESSAGE_LOG: z.string().default('.data/messages.jsonl'),
    SEMAPHORE_API_KEY: z.string().optional(),
    SMS_SENDER_NAME: z.string().default('LENDIFY'),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default('Lendify <no-reply@lendify.ph>'),

    /** none: no anchoring; fake: record locally (development); evm: publish to an EVM chain */
    CHAIN_DRIVER: z.enum(['none', 'fake', 'evm']).default('none'),
    CHAIN_RPC_URL: z.string().url().optional(),
    /** 8453 Base mainnet, 84532 Base Sepolia */
    CHAIN_ID: z.coerce.number().int().default(84532),
    /** 0x-prefixed hex key of the anchoring wallet, from the secret manager */
    CHAIN_PRIVATE_KEY: z
      .string()
      .regex(/^0x[0-9a-fA-F]{64}$/)
      .optional(),
    CHAIN_EXPLORER_URL: z.string().url().default('https://sepolia.basescan.org'),
  })
  .superRefine((c, ctx) => {
    if (c.NODE_ENV !== 'production') return;
    const need = (cond: boolean, message: string) => cond || ctx.addIssue({ code: 'custom', message });
    need(c.MESSENGER === 'live', 'MESSENGER must be "live" in production');
    need(c.MESSENGER !== 'live' || !!(c.SEMAPHORE_API_KEY && c.RESEND_API_KEY), 'SEMAPHORE_API_KEY and RESEND_API_KEY are required');
    need(c.STORAGE_DRIVER === 's3', 'STORAGE_DRIVER must be "s3" in production');
    need(!!c.REDIS_URL, 'REDIS_URL is required in production so rate limits hold across instances');
    need(c.CHAIN_DRIVER !== 'fake', 'CHAIN_DRIVER cannot be "fake" in production');
    need(c.CHAIN_DRIVER !== 'evm' || !!(c.CHAIN_RPC_URL && c.CHAIN_PRIVATE_KEY), 'CHAIN_RPC_URL and CHAIN_PRIVATE_KEY are required');
  });

export type Config = z.infer<typeof schema> & { cookieSecure: boolean };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || 'config'}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const c = parsed.data;
  return { ...c, cookieSecure: c.COOKIE_SECURE ?? c.NODE_ENV === 'production' };
}
