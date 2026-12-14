// Staff tools. Support staff can look things up, verify people and settle
// contested payments; only admins change roles and run maintenance.

import { conflict, formatPeso, invalid, notFound, resolveContest } from '@lendify/domain';
import { auditLog, loans, notifications, repayments, users, verifications, verifyAuditChain, writeAudit } from '@lendify/db';
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireRole } from '../auth.ts';
import type { Deps } from '../context.ts';
import type { AdminUserDto, AuditEntryDto, ContestDto, Page, VerificationDto } from '../dto.ts';
import { runLoanAction } from '../services/loans.ts';
import type { Notice } from '../services/notify.ts';
import { runSweep } from '../services/sweep.ts';
import { isVerified, toPerson } from '../services/users.ts';
import { completionEffects } from './loans.ts';

const MONTH = 30 * 86_400_000;
const idParams = z.object({ id: z.uuid() });

export const adminRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    const people = async (ids: string[]) => {
      const rows = ids.length
        ? await deps.db
            .select()
            .from(users)
            .where(inArray(users.id, [...new Set(ids)]))
        : [];
      return new Map(rows.map((u) => [u.id, toPerson(u)]));
    };

    app.get(
      '/admin/users',
      {
        schema: {
          tags: ['admin'],
          querystring: z.object({
            q: z.string().trim().max(100).optional(),
            cursor: z.string().optional(),
            limit: z.coerce.number().int().min(1).max(100).default(50),
          }),
        },
      },
      async (req): Promise<Page<AdminUserDto>> => {
        requireRole(req, 'support');
        const { q, cursor, limit } = req.query;
        const now = deps.clock();
        const rows = await deps.db
          .select()
          .from(users)
          .where(
            and(
              q
                ? or(ilike(users.displayName, `%${q}%`), ilike(users.legalName, `%${q}%`), ilike(users.handle, `%${q.replace(/^@/, '')}%`))
                : undefined,
              cursor ? lt(users.createdAt, new Date(Number(cursor))) : undefined,
            ),
          )
          .orderBy(desc(users.createdAt))
          .limit(limit + 1);
        const page = rows.slice(0, limit);
        return {
          items: page.map((u) => ({
            ...toPerson(u),
            legalName: u.legalName,
            role: u.role,
            verified: isVerified(u, now),
            verifiedUntil: u.verifiedUntil?.getTime() ?? null,
            creditScore: u.creditScore,
            defaulted: u.defaulted,
            createdAt: u.createdAt.getTime(),
            deleted: u.deletedAt !== null,
          })),
          nextCursor: rows.length > limit ? String(page[page.length - 1]!.createdAt.getTime()) : null,
        };
      },
    );

    app.get(
      '/admin/users/:id/verifications',
      { schema: { tags: ['admin'], params: idParams } },
      async (req): Promise<VerificationDto[]> => {
        requireRole(req, 'support');
        const rows = await deps.db
          .select()
          .from(verifications)
          .where(eq(verifications.userId, req.params.id))
          .orderBy(desc(verifications.verifiedAt));
        const by = await people(rows.map((r) => r.verifiedBy));
        return rows.map((r) => ({
          id: r.id,
          method: r.method,
          evidenceNote: r.evidenceNote,
          verifiedBy: by.get(r.verifiedBy) ?? { id: r.verifiedBy, handle: null, displayName: 'Unknown' },
          verifiedAt: r.verifiedAt.getTime(),
          expiresAt: r.expiresAt.getTime(),
          revokedAt: r.revokedAt?.getTime() ?? null,
        }));
      },
    );

    app.post(
      '/admin/users/:id/verify',
      {
        schema: {
          tags: ['admin'],
          params: idParams,
          body: z.object({
            method: z.string().trim().min(3, 'Say how you checked their identity').max(200),
            evidenceNote: z.string().trim().min(3, 'Note what you saw, e.g. the ID type and its last 4 digits').max(1000),
            validMonths: z.number().int().min(1).max(36).default(12),
          }),
        },
      },
      async (req) => {
        const staff = requireRole(req, 'support');
        const now = deps.clock();
        const [target] = await deps.db
          .select()
          .from(users)
          .where(and(eq(users.id, req.params.id), isNull(users.deletedAt)))
          .limit(1);
        if (!target) throw notFound('That person was not found');
        if (target.id === staff.id) throw invalid('Ask another staff member to verify you');
        const expiresAt = new Date(now + req.body.validMonths * MONTH);
        await deps.db.transaction(async (tx) => {
          await tx.insert(verifications).values({
            userId: target.id,
            verifiedBy: staff.id,
            method: req.body.method,
            evidenceNote: req.body.evidenceNote,
            verifiedAt: new Date(now),
            expiresAt,
          });
          await tx.update(users).set({ verifiedUntil: expiresAt }).where(eq(users.id, target.id));
          await writeAudit(
            tx,
            [
              {
                actorId: staff.id,
                action: 'user.verified',
                entityType: 'user',
                entityId: target.id,
                data: { method: req.body.method, expiresAt: expiresAt.toISOString() },
              },
            ],
            new Date(now),
          );
          await tx.insert(notifications).values({
            userId: target.id,
            kind: 'verified',
            title: 'You are verified',
            body: 'Your identity was verified. You can now request unsecured loans and higher amounts.',
            createdAt: new Date(now),
          });
        });
        return { ok: true, verifiedUntil: expiresAt.getTime() };
      },
    );

    app.post(
      '/admin/users/:id/revoke',
      { schema: { tags: ['admin'], params: idParams, body: z.object({ reason: z.string().trim().min(3).max(1000) }) } },
      async (req) => {
        const staff = requireRole(req, 'support');
        const now = new Date(deps.clock());
        await deps.db.transaction(async (tx) => {
          await tx
            .update(verifications)
            .set({ revokedAt: now, revokedBy: staff.id })
            .where(and(eq(verifications.userId, req.params.id), isNull(verifications.revokedAt)));
          await tx.update(users).set({ verifiedUntil: null }).where(eq(users.id, req.params.id));
          await writeAudit(
            tx,
            [
              {
                actorId: staff.id,
                action: 'user.verification_revoked',
                entityType: 'user',
                entityId: req.params.id,
                data: { reason: req.body.reason },
              },
            ],
            now,
          );
        });
        return { ok: true };
      },
    );

    app.put(
      '/admin/users/:id/role',
      { schema: { tags: ['admin'], params: idParams, body: z.object({ role: z.enum(['user', 'support', 'admin']) }) } },
      async (req) => {
        const admin = requireRole(req, 'admin');
        if (req.params.id === admin.id && req.body.role !== 'admin') {
          const [{ n } = { n: 0 }] = await deps.db.select({ n: count() }).from(users).where(eq(users.role, 'admin'));
          if (n <= 1) throw conflict('You are the last administrator. Make someone else an administrator first.');
        }
        await deps.db.transaction(async (tx) => {
          const updated = await tx
            .update(users)
            .set({ role: req.body.role })
            .where(eq(users.id, req.params.id))
            .returning({ id: users.id });
          if (!updated.length) throw notFound('That person was not found');
          await writeAudit(
            tx,
            [
              {
                actorId: admin.id,
                action: 'user.role_changed',
                entityType: 'user',
                entityId: req.params.id,
                data: { role: req.body.role },
              },
            ],
            new Date(deps.clock()),
          );
        });
        return { ok: true };
      },
    );

    // ---------- contests ----------

    app.get('/admin/contests', { schema: { tags: ['admin'] } }, async (req): Promise<ContestDto[]> => {
      requireRole(req, 'support');
      const rows = await deps.db
        .select({ r: repayments, borrowerId: loans.borrowerId, lenderId: loans.lenderId })
        .from(repayments)
        .innerJoin(loans, eq(loans.id, repayments.loanId))
        .where(and(isNotNull(repayments.contestOpenedAt), isNull(repayments.contestResolvedAt)))
        .orderBy(asc(repayments.contestOpenedAt))
        .limit(200);
      const who = await people(rows.flatMap((x) => [x.borrowerId, x.lenderId]));
      const unknown = (id: string) => ({ id, handle: null, displayName: 'Unknown' });
      return rows.map(({ r, borrowerId, lenderId }) => ({
        loanId: r.loanId,
        index: r.idx,
        amount: r.amount,
        method: r.method,
        borrower: who.get(borrowerId) ?? unknown(borrowerId),
        lender: who.get(lenderId) ?? unknown(lenderId),
        reason: r.contestReason ?? '',
        rejectionReason: r.responseNote,
        openedAt: r.contestOpenedAt!.getTime(),
      }));
    });

    app.post(
      '/admin/loans/:id/repayments/:index/resolve',
      {
        schema: {
          tags: ['admin'],
          params: z.object({ id: z.uuid(), index: z.coerce.number().int().min(0).max(99) }),
          body: z.object({
            outcome: z.enum(['borrower', 'lender']),
            note: z.string().trim().min(3, 'Record why you decided this way').max(2000),
          }),
        },
      },
      async (req) => {
        const staff = requireRole(req, 'support');
        const { outcome, note } = req.body;
        await runLoanAction(
          deps,
          staff,
          req.params.id,
          (l, now) => resolveContest(l, staff.id, req.params.index, outcome, note, now),
          async ({ tx, after, result }) => {
            const verdict = (userId: string) => ({
              userId,
              kind: 'contest_resolved',
              loanId: after.id,
              title: 'Contested payment decided',
              body:
                outcome === 'borrower'
                  ? `An administrator counted the ${formatPeso(after.repayments[req.params.index]!.amount)} payment as paid. ${note}`
                  : `An administrator upheld the lender's rejection. ${note}`,
              channels: ['email' as const],
            });
            const notices: Notice[] = [verdict(after.borrowerId), verdict(after.lenderId)];
            if (result) notices.push(...(await completionEffects(tx, after, result)));
            return notices;
          },
          { staff: true },
        );
        return { ok: true };
      },
    );

    // ---------- audit & maintenance ----------

    app.get(
      '/admin/audit',
      {
        schema: {
          tags: ['admin'],
          querystring: z.object({
            entityId: z.string().max(80).optional(),
            cursor: z.coerce.number().int().optional(),
            limit: z.coerce.number().int().min(1).max(200).default(100),
          }),
        },
      },
      async (req): Promise<Page<AuditEntryDto>> => {
        requireRole(req, 'support');
        const { entityId, cursor, limit } = req.query;
        const rows = await deps.db
          .select()
          .from(auditLog)
          .where(and(entityId ? eq(auditLog.entityId, entityId) : undefined, cursor ? lt(auditLog.id, cursor) : undefined))
          .orderBy(desc(auditLog.id))
          .limit(limit + 1);
        const page = rows.slice(0, limit);
        const who = await people(page.map((r) => r.actorId).filter((x): x is string => !!x));
        return {
          items: page.map((r) => ({
            id: r.id,
            at: r.at.getTime(),
            actor: r.actorId ? (who.get(r.actorId) ?? null) : null,
            action: r.action,
            entityType: r.entityType,
            entityId: r.entityId,
            data: r.data,
          })),
          nextCursor: rows.length > limit ? String(page[page.length - 1]!.id) : null,
        };
      },
    );

    app.get('/admin/audit/verify', { schema: { tags: ['admin'] } }, async (req) => {
      requireRole(req, 'admin');
      return verifyAuditChain(deps.db);
    });

    app.post(
      '/admin/sweep',
      { schema: { tags: ['admin'], summary: 'Run the overdue/expiry sweep now (it also runs daily)' } },
      async (req) => {
        requireRole(req, 'admin');
        return runSweep(deps);
      },
    );
  };
