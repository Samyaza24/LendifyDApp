// One error shape for every failure: { error: { kind, message, details? } }

import { DomainError, type ErrorKind } from '@lendify/domain';
import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import type { ErrorDto } from './dto.ts';

const STATUS: Record<ErrorKind | 'signup_required', number> = {
  invalid: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  limit_exceeded: 422,
  signup_required: 422,
  rate_limited: 429,
};

export class SignupRequired extends Error {}

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const send = (kind: keyof typeof STATUS, message: string, details?: Record<string, unknown>) =>
      reply.status(STATUS[kind]).send({ error: { kind, message, details } } satisfies ErrorDto);

    if (err instanceof DomainError) return send(err.kind, err.message, err.details);
    if (err instanceof SignupRequired)
      return send('signup_required', 'Tell us your name and accept the terms to finish creating your account.');
    if (hasZodFastifySchemaValidationErrors(err)) {
      const first = err.validation[0];
      const field = first?.instancePath.replace(/^\//, '').replace(/\//g, '.');
      return send('invalid', first?.message ?? 'Invalid input', field ? { field } : undefined);
    }
    if (err.statusCode === 429) return send('rate_limited', 'Too many requests. Please wait a little and try again.');
    if (err.statusCode && err.statusCode < 500) return send('invalid', err.message);

    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({ error: { kind: 'invalid', message: 'Something went wrong on our side. Please try again.' } });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: { kind: 'not_found', message: 'Not found' } } satisfies ErrorDto),
  );
}
