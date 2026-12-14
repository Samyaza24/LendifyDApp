// The canister answers every call with Ok or Err. `call` unwraps Ok and turns
// Err into an exception whose message is written for the user.

import type { Error_ } from '../bindings/lendify_backend';
import { peso } from './format';

type CanisterResult<T> = { __kind__: 'Ok'; Ok: T } | { __kind__: 'Err'; Err: Error_ };

export class ApiError extends Error {
  readonly kind: Error_['__kind__'];
  constructor(err: Error_) {
    super(describe(err));
    this.name = 'ApiError';
    this.kind = err.__kind__;
  }
}

export function describe(err: Error_): string {
  switch (err.__kind__) {
    case 'Invalid':
      return err.Invalid;
    case 'Forbidden':
      return err.Forbidden;
    case 'Conflict':
      return err.Conflict;
    case 'NotFound':
      return 'That loan or record was not found, or you do not have access to it.';
    case 'RateLimited':
      return 'Too many actions in a short time. Please wait a little and try again.';
    case 'Unauthenticated':
      return 'Please sign in again.';
    case 'LimitExceeded': {
      const { max, available } = err.LimitExceeded;
      return `That is over your borrowing limit of ${peso(max)}. You can still request up to ${peso(available)}.`;
    }
  }
}

export async function call<T>(request: Promise<CanisterResult<T>>): Promise<T> {
  const res = await request;
  if (res.__kind__ === 'Ok') return res.Ok;
  throw new ApiError(res.Err);
}

/** Message for anything thrown by a call: canister errors pass through, transport errors are explained */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  const raw = err instanceof Error ? err.message : String(err);
  if (/delegation|expired|ingress_expiry|signature/i.test(raw)) return 'Your session has expired. Please sign in again.';
  if (/Failed to fetch|NetworkError|ECONNREFUSED/i.test(raw)) return 'Cannot reach the network. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
}
