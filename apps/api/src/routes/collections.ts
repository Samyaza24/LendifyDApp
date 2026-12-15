// Collections queue, activities, promises to pay, and the cashier's remittance queue.

import { civilDate, invalid } from '@lendify/domain';
import { collectionActivities, loans, payments, promisesToPay, writeAudit } from '@lendify/db';
import { and, desc, eq, gt, inArray, lte, or } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireCan, requireUser } from '../auth.ts';
import { todayOf, type Deps } from '../context.ts';
import type { ActivityDto, CollectionItemDto, PromiseDto, RemittanceDto } from '../dto.ts';
import { clientSummaries } from '../services/clients.ts';
import { loadLoan, toSummaries } from '../services/loans.ts';

const params = z.object({ id: z.uuid() });

const toActivity = (a: typeof collectionActivities.$inferSelect): ActivityDto => ({
  id: a.id,
  staffId: a.staffId,
  kind: a.kind,
  outcome: a.outcome,
  note: a.note,
  at: a.at.getTime(),
});

const toPromise = (p: typeof promisesToPay.$inferSelect): PromiseDto => ({
  id: p.id,
  staffId: p.staffId,
  promisedDate: p.promisedDate,
  amount: p.amount,
  status: p.status,
  createdAt: p.createdAt.getTime(),
});

export const collectionRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    /** Active loans past due or due today, worst first. Collectors see only loans assigned to them. */
    app.get(
      '/collections',
      { schema: { tags: ['collections'], querystring: z.object({ collectorId: z.uuid().optional(), branchId: z.uuid().optional() }) } },
      async (req): Promise<CollectionItemDto[]> => {
        const user = requireCan(req, 'collections.work');
        const today = todayOf(deps);
        const collectorId = user.role === 'collector' ? user.id : req.query.collectorId;
        const branchId = user.branchId ?? req.query.branchId;
        const rows = await deps.db
          .select()
          .from(loans)
          .where(
            and(
              eq(loans.status, 'active'),
              or(gt(loans.dpd, 0), lte(loans.nextDueDate, today)),
              collectorId ? eq(loans.collectorId, collectorId) : undefined,
              branchId ? eq(loans.branchId, branchId) : undefined,
            ),
          )
          .orderBy(desc(loans.dpd))
          .limit(500);
        const ids = rows.map((r) => r.id);
        const [activities, promises] = ids.length
          ? await Promise.all([
              deps.db
                .select()
                .from(collectionActivities)
                .where(inArray(collectionActivities.loanId, ids))
                .orderBy(desc(collectionActivities.at)),
              deps.db
                .select()
                .from(promisesToPay)
                .where(and(inArray(promisesToPay.loanId, ids), eq(promisesToPay.status, 'open'))),
            ])
          : [[], []];
        return (await toSummaries(deps.db, rows)).map((s) => {
          const a = activities.find((x) => x.loanId === s.id);
          const p = promises.find((x) => x.loanId === s.id);
          return { ...s, lastActivity: a ? toActivity(a) : null, openPromise: p ? toPromise(p) : null };
        });
      },
    );

    app.get('/loans/:id/activities', { schema: { tags: ['collections'], params } }, async (req) => {
      const user = requireUser(req);
      await loadLoan(deps.db, user, req.params.id);
      const [activities, promises] = await Promise.all([
        deps.db
          .select()
          .from(collectionActivities)
          .where(eq(collectionActivities.loanId, req.params.id))
          .orderBy(desc(collectionActivities.at)),
        deps.db.select().from(promisesToPay).where(eq(promisesToPay.loanId, req.params.id)).orderBy(desc(promisesToPay.createdAt)),
      ]);
      return { activities: activities.map(toActivity), promises: promises.map(toPromise) };
    });

    app.post(
      '/loans/:id/activities',
      {
        schema: {
          tags: ['collections'],
          params,
          body: z.object({
            kind: z.enum(['call', 'sms', 'visit', 'other']),
            outcome: z.string().trim().min(1, 'Describe the outcome').max(200),
            note: z.string().trim().max(2_000).default(''),
          }),
        },
      },
      async (req) => {
        const user = requireCan(req, 'collections.work');
        const { loan } = await loadLoan(deps.db, user, req.params.id);
        const now = new Date(deps.clock());
        const [row] = await deps.db.transaction(async (tx) => {
          const inserted = await tx
            .insert(collectionActivities)
            .values({ loanId: loan.id, staffId: user.id, ...req.body, at: now })
            .returning();
          await writeAudit(
            tx,
            [{ actorId: user.id, action: 'collection.activity', entityType: 'loan', entityId: loan.id, data: { ...req.body } }],
            now,
          );
          return inserted;
        });
        return toActivity(row!);
      },
    );

    app.post(
      '/loans/:id/promises',
      { schema: { tags: ['collections'], params, body: z.object({ promisedDate: civilDate, amount: z.number().int().min(1) }) } },
      async (req) => {
        const user = requireCan(req, 'collections.work');
        const { loan } = await loadLoan(deps.db, user, req.params.id);
        if (loan.status !== 'active') throw invalid('Promises can be recorded only on active loans');
        if (req.body.promisedDate < todayOf(deps)) throw invalid('The promised date cannot be in the past');
        const now = new Date(deps.clock());
        const [row] = await deps.db.transaction(async (tx) => {
          const inserted = await tx
            .insert(promisesToPay)
            .values({ loanId: loan.id, staffId: user.id, ...req.body, createdAt: now })
            .returning();
          await writeAudit(
            tx,
            [{ actorId: user.id, action: 'collection.promise', entityType: 'loan', entityId: loan.id, data: { ...req.body } }],
            now,
          );
          return inserted;
        });
        return toPromise(row!);
      },
    );

    /** Field collections waiting for the cashier */
    app.get('/remittances', { schema: { tags: ['payments'] } }, async (req): Promise<RemittanceDto[]> => {
      const user = requireCan(req, 'payment.remit');
      const rows = await deps.db
        .select({ p: payments, loanNo: loans.loanNo, clientId: loans.clientId })
        .from(payments)
        .innerJoin(loans, eq(loans.id, payments.loanId))
        .where(and(eq(payments.status, 'for_remittance'), user.branchId ? eq(loans.branchId, user.branchId) : undefined))
        .orderBy(payments.postedAt);
      const names = await clientSummaries(
        deps.db,
        rows.map((r) => r.clientId),
      );
      return rows.map(({ p, loanNo, clientId }) => ({
        loanId: p.loanId,
        loanNo,
        clientName: names.get(clientId)?.name ?? '',
        index: p.idx,
        date: p.date,
        amount: p.amount,
        method: p.method,
        receiptNo: p.receiptNo,
        postedBy: p.postedBy,
        postedAt: p.postedAt.getTime(),
      }));
    });
  };
