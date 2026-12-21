import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { DomainError } from '@lendify/domain';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { Redis } from 'ioredis';
import { loadSession } from './auth.ts';
import type { Deps } from './context.ts';
import { registerErrorHandler } from './errors.ts';
import { adminRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { catalogRoutes } from './routes/catalog.ts';
import { collectionRoutes } from './routes/collections.ts';
import { loanRoutes } from './routes/loans.ts';
import { notificationRoutes } from './routes/notifications.ts';
import { portalRoutes } from './routes/portal.ts';
import { publicRoutes } from './routes/public.ts';
import { reportRoutes } from './routes/reports.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** `rateLimit: false` is for in-process scripts such as the demo seed, which make thousands of requests */
export async function buildApp(deps: Deps, options: { logger?: FastifyServerOptions['logger']; rateLimit?: boolean } = {}) {
  const { config } = deps;
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: config.TRUST_PROXY ?? false,
    bodyLimit: 256 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandler(app);

  await app.register(cookie);
  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } });
  await app.register(cors, { origin: config.APP_ORIGIN, credentials: true });
  if (options.rateLimit !== false) {
    await app.register(rateLimit, {
      global: true,
      max: 300,
      timeWindow: 60_000,
      redis: config.REDIS_URL ? new Redis(config.REDIS_URL, { connectTimeout: 500, maxRetriesPerRequest: 1 }) : undefined,
    });
  }
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 } });

  if (config.NODE_ENV !== 'production') {
    await app.register(swagger, {
      openapi: { info: { title: 'Lendify API', version: '1.0.0' } },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: '/api/docs' });
  }

  app.decorateRequest('user', null);
  app.decorateRequest('client', null);

  // CSRF: state-changing requests must come from our own app. A custom header
  // cannot be set cross-site without a CORS preflight, which only APP_ORIGIN passes.
  app.addHook('onRequest', async (req) => {
    if (SAFE_METHODS.has(req.method)) return;
    const origin = req.headers.origin;
    if (req.headers['x-csrf'] !== '1' || (origin && origin !== config.APP_ORIGIN)) {
      throw new DomainError('forbidden', 'This request was blocked. Reload the page and try again.');
    }
  });
  app.addHook('preHandler', async (req) => loadSession(deps, req));

  app.get('/api/health', { config: { rateLimit: false } }, async () => {
    await deps.db.execute(sql`select 1`);
    return { ok: true };
  });

  await app.register(
    async (api) => {
      await api.register(authRoutes(deps));
      await api.register(adminRoutes(deps));
      await api.register(catalogRoutes(deps));
      await api.register(loanRoutes(deps));
      await api.register(collectionRoutes(deps));
      await api.register(reportRoutes(deps));
      await api.register(notificationRoutes(deps));
      await api.register(publicRoutes(deps));
      await api.register(portalRoutes(deps));
    },
    { prefix: '/api' },
  );

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
