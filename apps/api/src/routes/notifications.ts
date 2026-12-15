import { notifications } from '@lendify/db';
import { and, desc, eq, isNull, lt } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireUser } from '../auth.ts';
import type { Deps } from '../context.ts';
import type { NotificationDto, Page } from '../dto.ts';

export const notificationRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/notifications',
      {
        schema: {
          tags: ['notifications'],
          querystring: z.object({ cursor: z.coerce.number().int().optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }),
        },
      },
      async (req): Promise<Page<NotificationDto>> => {
        const user = requireUser(req);
        const { cursor, limit } = req.query;
        const rows = await deps.db
          .select()
          .from(notifications)
          .where(and(eq(notifications.staffId, user.id), cursor ? lt(notifications.id, cursor) : undefined))
          .orderBy(desc(notifications.id))
          .limit(limit + 1);
        const page = rows.slice(0, limit);
        return {
          items: page.map((n) => ({
            id: n.id,
            kind: n.kind,
            loanId: n.loanId,
            title: n.title,
            body: n.body,
            read: n.readAt !== null,
            createdAt: n.createdAt.getTime(),
          })),
          nextCursor: rows.length > limit ? String(page[page.length - 1]!.id) : null,
        };
      },
    );

    app.post(
      '/notifications/:id/read',
      { schema: { tags: ['notifications'], params: z.object({ id: z.coerce.number().int() }) } },
      async (req) => {
        const user = requireUser(req);
        await deps.db
          .update(notifications)
          .set({ readAt: new Date(deps.clock()) })
          .where(and(eq(notifications.id, req.params.id), eq(notifications.staffId, user.id), isNull(notifications.readAt)));
        return { ok: true };
      },
    );

    app.post('/notifications/read-all', { schema: { tags: ['notifications'] } }, async (req) => {
      const user = requireUser(req);
      await deps.db
        .update(notifications)
        .set({ readAt: new Date(deps.clock()) })
        .where(and(eq(notifications.staffId, user.id), isNull(notifications.readAt)));
      return { ok: true };
    });
  };
