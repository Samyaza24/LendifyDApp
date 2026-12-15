// Endpoints that need no sign-in.

import { notFound } from '@lendify/domain';
import { chainAnchors } from '@lendify/db';
import { desc } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireCan } from '../auth.ts';
import type { Deps } from '../context.ts';
import type { AnchorDto } from '../dto.ts';
import { verifyEntry } from '../services/anchor.ts';

export const publicRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/public/verify/:hash',
      {
        schema: { tags: ['public'], params: z.object({ hash: z.string().regex(/^[a-fA-F0-9]{64}$/, 'Not a valid verification code') }) },
        config: { rateLimit: { max: 30, timeWindow: 60_000 } },
      },
      async (req) => {
        const result = await verifyEntry(deps, req.params.hash);
        if (!result) throw notFound('No record has this verification code');
        return result;
      },
    );

    app.get('/anchors', { schema: { tags: ['admin'] } }, async (req): Promise<AnchorDto[]> => {
      requireCan(req, 'audit.view');
      const rows = await deps.db.select().from(chainAnchors).orderBy(desc(chainAnchors.id)).limit(100);
      return rows.map((a) => ({ ...a, createdAt: a.createdAt.getTime(), confirmedAt: a.confirmedAt?.getTime() ?? null }));
    });
  };
