import { branchSchema, can, notFound, settingsSchema, staffSchema } from '@lendify/domain';
import { auditLog, branches, verifyAuditChain, writeAudit } from '@lendify/db';
import { and, asc, desc, eq, lt } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireCan, requireUser } from '../auth.ts';
import type { Deps } from '../context.ts';
import type { AuditEntryDto, BranchDto, Page } from '../dto.ts';
import { getSettings, putSettings } from '../services/settings.ts';
import { createStaff, listStaff, me, updateStaff } from '../services/staff.ts';

const params = z.object({ id: z.uuid() });

export const adminRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    app.get('/me', { schema: { tags: ['me'] } }, async (req) => me(deps, requireUser(req).id));

    app.get('/settings', { schema: { tags: ['admin'] } }, async (req) => {
      requireUser(req);
      return getSettings(deps.db);
    });

    app.put('/settings', { schema: { tags: ['admin'], body: settingsSchema } }, async (req) => {
      const user = requireCan(req, 'staff.manage');
      return putSettings(deps.db, user.id, req.body, new Date(deps.clock()));
    });

    app.get('/branches', { schema: { tags: ['admin'] } }, async (req): Promise<BranchDto[]> => {
      requireUser(req);
      return deps.db.select().from(branches).orderBy(asc(branches.code));
    });

    app.post('/branches', { schema: { tags: ['admin'], body: branchSchema } }, async (req): Promise<BranchDto> => {
      const user = requireCan(req, 'staff.manage');
      const now = new Date(deps.clock());
      return deps.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(branches)
          .values({ ...req.body, createdAt: now })
          .returning();
        await writeAudit(
          tx,
          [{ actorId: user.id, action: 'branch.created', entityType: 'branch', entityId: row!.id, data: { ...req.body } }],
          now,
        );
        const { createdAt: _c, ...dto } = row!;
        return dto;
      });
    });

    app.put('/branches/:id', { schema: { tags: ['admin'], params, body: branchSchema } }, async (req): Promise<BranchDto> => {
      const user = requireCan(req, 'staff.manage');
      const now = new Date(deps.clock());
      return deps.db.transaction(async (tx) => {
        const [row] = await tx.update(branches).set(req.body).where(eq(branches.id, req.params.id)).returning();
        if (!row) throw notFound('Branch not found');
        await writeAudit(
          tx,
          [{ actorId: user.id, action: 'branch.updated', entityType: 'branch', entityId: row.id, data: { ...req.body } }],
          now,
        );
        const { createdAt: _c, ...dto } = row;
        return dto;
      });
    });

    app.get('/staff', { schema: { tags: ['admin'] } }, async (req) => {
      const user = requireUser(req);
      return listStaff(deps, can(user.role, 'staff.manage'));
    });

    app.post('/staff', { schema: { tags: ['admin'], body: staffSchema } }, async (req) => {
      const user = requireCan(req, 'staff.manage');
      return createStaff(deps, user.id, req.body);
    });

    app.put('/staff/:id', { schema: { tags: ['admin'], params, body: staffSchema } }, async (req) => {
      const user = requireCan(req, 'staff.manage');
      return updateStaff(deps, user.id, req.params.id, req.body);
    });

    app.get(
      '/audit',
      {
        schema: {
          tags: ['admin'],
          querystring: z.object({
            entityId: z.string().max(100).optional(),
            cursor: z.coerce.number().int().optional(),
            limit: z.coerce.number().int().min(1).max(200).default(100),
          }),
        },
      },
      async (req): Promise<Page<AuditEntryDto>> => {
        requireCan(req, 'audit.view');
        const { entityId, cursor, limit } = req.query;
        const rows = await deps.db
          .select()
          .from(auditLog)
          .where(and(entityId ? eq(auditLog.entityId, entityId) : undefined, cursor ? lt(auditLog.id, cursor) : undefined))
          .orderBy(desc(auditLog.id))
          .limit(limit + 1);
        const page = rows.slice(0, limit);
        return {
          items: page.map((r) => ({
            id: r.id,
            at: r.at.getTime(),
            actorId: r.actorId,
            action: r.action,
            entityType: r.entityType,
            entityId: r.entityId,
            data: r.data,
            hash: r.hash,
          })),
          nextCursor: rows.length > limit ? String(page.at(-1)!.id) : null,
        };
      },
    );

    app.get('/audit/verify', { schema: { tags: ['admin'] } }, async (req) => {
      requireCan(req, 'audit.view');
      return verifyAuditChain(deps.db);
    });
  };
