// Management reports from the stored loan snapshots, schedules and payments.

import { AGING_BUCKETS, agingBucket, disclose, portfolioAtRisk, type CivilDate } from '@lendify/domain';
import { installments, loans, payments } from '@lendify/db';
import { and, count, eq, gte, inArray, lte, ne, sql, sum, type SQL } from 'drizzle-orm';
import type { Deps } from '../context.ts';
import type { CashReportDto, CollectionsReportDto, DisbursementsReportDto, PortfolioReportDto } from '../dto.ts';

const inBranch = (branchId: string | null): SQL | undefined => (branchId ? eq(loans.branchId, branchId) : undefined);

export async function portfolio(deps: Deps, branchId: string | null, asOf: CivilDate): Promise<PortfolioReportDto> {
  const active = await deps.db
    .select({ principalBalance: loans.principalBalance, outstanding: loans.outstanding, dpd: loans.dpd })
    .from(loans)
    .where(and(eq(loans.status, 'active'), inBranch(branchId)));
  const [wo] = await deps.db
    .select({ n: count(), total: sum(loans.outstanding) })
    .from(loans)
    .where(and(eq(loans.status, 'written_off'), inBranch(branchId)));
  return {
    asOf,
    activeLoans: active.length,
    principalOutstanding: active.reduce((a, l) => a + l.principalBalance, 0),
    totalOutstanding: active.reduce((a, l) => a + l.outstanding, 0),
    aging: AGING_BUCKETS.map((bucket) => {
      const inBucket = active.filter((l) => agingBucket(l.dpd) === bucket);
      return { bucket, loans: inBucket.length, principal: inBucket.reduce((a, l) => a + l.principalBalance, 0) };
    }),
    par30: portfolioAtRisk(active, 30),
    par60: portfolioAtRisk(active, 60),
    par90: portfolioAtRisk(active, 90),
    writtenOff: { loans: wo?.n ?? 0, outstanding: Number(wo?.total ?? 0) },
  };
}

export async function collections(deps: Deps, branchId: string | null, from: CivilDate, to: CivilDate): Promise<CollectionsReportDto> {
  const [due] = await deps.db
    .select({ total: sql<string>`coalesce(sum(${installments.principal} + ${installments.interest}), 0)` })
    .from(installments)
    .innerJoin(loans, eq(loans.id, installments.loanId))
    .where(
      and(
        inArray(loans.status, ['active', 'closed', 'written_off', 'restructured']),
        gte(installments.dueDate, from),
        lte(installments.dueDate, to),
        inBranch(branchId),
      ),
    );
  const [paid] = await deps.db
    .select({ total: sum(payments.amount) })
    .from(payments)
    .innerJoin(loans, eq(loans.id, payments.loanId))
    .where(and(ne(payments.status, 'reversed'), gte(payments.date, from), lte(payments.date, to), inBranch(branchId)));
  const dueTotal = Number(due?.total ?? 0);
  const collected = Number(paid?.total ?? 0);
  return { from, to, due: dueTotal, collected, efficiency: dueTotal === 0 ? null : collected / dueTotal };
}

async function releasedBetween(deps: Deps, branchId: string | null, from: CivilDate, to: CivilDate) {
  const rows = await deps.db
    .select()
    .from(loans)
    .where(and(gte(loans.releaseDate, from), lte(loans.releaseDate, to), sql`${loans.releasedAt} is not null`, inBranch(branchId)));
  return rows.map((r) => ({ row: r, d: disclose(r.terms, r.releaseDate!, []) }));
}

export async function disbursements(deps: Deps, branchId: string | null, from: CivilDate, to: CivilDate): Promise<DisbursementsReportDto> {
  const rows = await releasedBetween(deps, branchId, from, to);
  const byProduct = new Map<string, { productName: string; loans: number; principal: number }>();
  for (const { row } of rows) {
    const p = byProduct.get(row.terms.productName) ?? { productName: row.terms.productName, loans: 0, principal: 0 };
    p.loans++;
    p.principal += row.principal;
    byProduct.set(p.productName, p);
  }
  return {
    from,
    to,
    loans: rows.length,
    principal: rows.reduce((a, r) => a + r.d.principal, 0),
    fees: rows.reduce((a, r) => a + r.d.totalFees, 0),
    netProceeds: rows.reduce((a, r) => a + r.d.netProceeds, 0),
    byProduct: [...byProduct.values()],
  };
}

export async function cash(deps: Deps, branchId: string | null, date: CivilDate): Promise<CashReportDto> {
  const collected = await deps.db
    .select({ staffId: payments.postedBy, method: payments.method, status: payments.status, n: count(), amount: sum(payments.amount) })
    .from(payments)
    .innerJoin(loans, eq(loans.id, payments.loanId))
    .where(and(eq(payments.date, date), inBranch(branchId)))
    .groupBy(payments.postedBy, payments.method, payments.status);
  const releases = new Map<string, CashReportDto['releases'][number]>();
  for (const { row, d } of await releasedBetween(deps, branchId, date, date)) {
    const key = `${row.releasedBy}|${row.releaseMethod}`;
    const r = releases.get(key) ?? { staffId: row.releasedBy!, method: row.releaseMethod!, count: 0, netProceeds: 0 };
    r.count++;
    r.netProceeds += row.releaseMethod === 'restructure' ? 0 : d.netProceeds;
    releases.set(key, r);
  }
  return {
    date,
    collections: collected.map((c) => ({
      staffId: c.staffId,
      method: c.method,
      status: c.status,
      count: c.n,
      amount: Number(c.amount ?? 0),
    })),
    releases: [...releases.values()],
  };
}
