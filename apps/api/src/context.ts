import { createHash } from 'node:crypto';
import type { Db, FieldCrypto } from '@lendify/db';
import type { Config } from './config.ts';
import type { Clock, Messenger, Queue, Storage } from './ports.ts';

/** Everything a route needs, passed in so tests can swap any part */
export interface Deps {
  config: Config;
  db: Db;
  crypto: FieldCrypto;
  clock: Clock;
  messenger: Messenger;
  queue: Queue;
  storage: Storage;
}

export const sha256Hex = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
