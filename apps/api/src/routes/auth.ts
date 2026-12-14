import { contactSchema } from '@lendify/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { endSession, requestCode, startSession, verifyCode } from '../auth.ts';
import type { Deps } from '../context.ts';
import { me } from '../services/users.ts';

const FIFTEEN_MIN = 15 * 60_000;

export const authRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    app.post(
      '/auth/code',
      {
        schema: { body: contactSchema, tags: ['auth'], summary: 'Send a sign-in code by SMS or email' },
        config: {
          // Per destination, so nobody can flood one person's phone
          rateLimit: {
            max: 5,
            timeWindow: FIFTEEN_MIN,
            keyGenerator: (req) => `code:${deps.crypto.lookup((req.body as { destination?: string })?.destination ?? '')}`,
          },
        },
      },
      async (req, reply) => {
        await requestCode(deps, req.body);
        return reply.status(204).send();
      },
    );

    app.post(
      '/auth/verify',
      {
        schema: {
          tags: ['auth'],
          summary: 'Check a code and sign in (creates the account on first sign-in)',
          body: z.object({
            contact: contactSchema,
            code: z
              .string()
              .trim()
              .regex(/^\d{6}$/, 'Enter the 6-digit code'),
            signup: z
              .object({
                displayName: z.string().trim().min(1, 'Enter your name').max(100),
                acceptTerms: z.literal(true, { error: 'Accept the terms and privacy notice to continue' }),
              })
              .optional(),
          }),
        },
        config: { rateLimit: { max: 20, timeWindow: FIFTEEN_MIN } },
      },
      async (req, reply) => {
        const { userId } = await verifyCode(deps, req.body);
        await startSession(deps, reply, userId, req.headers['user-agent']);
        return me(deps, userId);
      },
    );

    app.post('/auth/logout', { schema: { tags: ['auth'] } }, async (req, reply) => {
      await endSession(deps, req, reply);
      return reply.status(204).send();
    });
  };
