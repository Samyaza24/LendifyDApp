import { createHash } from 'node:crypto';
import { civilDateAt, type CivilDate } from '@lendify/domain';
import type { Db, FieldCrypto } from '@lendify/db';
import type { Config } from './config.ts';
import type { Chain, Clock, Messenger, Queue, Storage } from './ports.ts';

/** Everything a route needs, injected so tests can replace any part */
export interface Deps {
  config: Config;
  db: Db;
  crypto: FieldCrypto;
  clock: Clock;
  messenger: Messenger;
  queue: Queue;
  storage: Storage;
  /** Null when anchoring is off */
  chain: Chain | null;
}

export const sha256Hex = (data: string | Buffer | Uint8Array) => createHash('sha256').update(data).digest('hex');

/** Today's business date in Manila */
export const todayOf = (deps: Pick<Deps, 'clock'>): CivilDate => civilDateAt(deps.clock());
