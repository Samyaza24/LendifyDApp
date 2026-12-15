import { civilDate } from '@lendify/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireCan, type SessionUser } from '../auth.ts';
import { todayOf, type Deps } from '../context.ts';
import { cash, collections, disbursements, portfolio } from '../services/reports.ts';
import { runAnchor } from '../services/anchor.ts';
import { runReminders, runSweep } from '../services/sweep.ts';

const range = z.object({ from: civilDate, to: civilDate, branchId: z.uuid().optional() });

/** Branch staff are limited to their branch */
const branchOf = (user: SessionUser, requested?: string) => user.branchId ?? requested ?? null;

export const reportRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/reports/portfolio',
      { schema: { tags: ['reports'], querystring: z.object({ branchId: z.uuid().optional() }) } },
      async (req) => {
        const user = requireCan(req, 'reports.view');
        return portfolio(deps, branchOf(user, req.query.branchId), todayOf(deps));
      },
    );

    app.get('/reports/collections', { schema: { tags: ['reports'], querystring: range } }, async (req) => {
      const user = requireCan(req, 'reports.view');
      return collections(deps, branchOf(user, req.query.branchId), req.query.from, req.query.to);
    });

    app.get('/reports/disbursements', { schema: { tags: ['reports'], querystring: range } }, async (req) => {
      const user = requireCan(req, 'reports.view');
      return disbursements(deps, branchOf(user, req.query.branchId), req.query.from, req.query.to);
    });

    app.get(
      '/reports/cash',
      { schema: { tags: ['reports'], querystring: z.object({ date: civilDate, branchId: z.uuid().optional() }) } },
      async (req) => {
        const user = requireCan(req, 'reports.view');
        return cash(deps, branchOf(user, req.query.branchId), req.query.date);
      },
    );

    /** Run the nightly jobs now (administrators) */
    app.post('/admin/sweep', { schema: { tags: ['admin'] } }, async (req) => {
      requireCan(req, 'staff.manage');
      return { sweep: await runSweep(deps), reminders: await runReminders(deps), anchor: await runAnchor(deps) };
    });
  };
