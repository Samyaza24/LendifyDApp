// Failures a caller should see. The API maps each kind to an HTTP status.

export type ErrorKind = 'invalid' | 'forbidden' | 'not_found' | 'conflict' | 'limit_exceeded' | 'rate_limited' | 'unauthenticated';

export class DomainError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export const invalid = (message: string) => new DomainError('invalid', message);
export const forbidden = (message: string) => new DomainError('forbidden', message);
export const conflict = (message: string) => new DomainError('conflict', message);
export const notFound = (message = 'Not found') => new DomainError('not_found', message);
