// Nightly jobs: refresh loan balances and settle due promises (00:05), and send client
// payment reminders (08:00). Both work in batches and are safe to re-run.

import { civilDateAt, daysBetween, formatPeso, ledger, unpaid } from '@lendify/domain';
import { findLoans, loans, openLoanIds, payments, promisesToPay, refreshSnapshot, reminders } from '@lendify/db';
import { and, eq, gte, inArray, lt, lte, ne, sum } from 'drizzle-orm';
import { todayOf, type Deps } from '../context.ts';
import { queueMessages } from './notify.ts';
import { getSettings } from './settings.ts';

const BATCH = 200;

async function* openLoans(deps: Deps) {
  let after: string | null = null;
  for (;;) {
    const ids = await openLoanIds(deps.db, after, BATCH);
    if (ids.length === 0) return;
    for (const s of await findLoans(deps.db, ids)) yield s;
    after = ids.at(-1)!;
  }
}

export interface SweepResult {
  loans: number;
  promisesKept: number;
  promisesBroken: number;
}

export async function runSweep(deps: Deps): Promise<SweepResult> {
  const today = todayOf(deps);
  const result: SweepResult = { loans: 0, promisesKept: 0, promisesBroken: 0 };
  for await (const { loan } of openLoans(deps)) {
    await refreshSnapshot(deps.db, loan, today);
    result.loans++;
  }

  const due = await deps.db
    .select()
    .from(promisesToPay)
    .where(and(eq(promisesToPay.status, 'open'), lt(promisesToPay.promisedDate, today)));
  for (const p of due) {
    const from = civilDateAt(p.createdAt.getTime());
    const [paid] = await deps.db
      .select({ total: sum(payments.amount) })
      .from(payments)
      .where(
        and(eq(payments.loanId, p.loanId), ne(payments.status, 'reversed'), gte(payments.date, from), lte(payments.date, p.promisedDate)),
      );
    const kept = Number(paid?.total ?? 0) >= p.amount;
    await deps.db
      .update(promisesToPay)
      .set({ status: kept ? 'kept' : 'broken', resolvedAt: new Date(deps.clock()) })
      .where(eq(promisesToPay.id, p.id));
    if (kept) result.promisesKept++;
    else result.promisesBroken++;
  }
  return result;
}

type ReminderKind = 'before_due' | 'on_due' | 'overdue';

export async function runReminders(deps: Deps): Promise<number> {
  const today = todayOf(deps);
  const settings = await getSettings(deps.db);
  let sent = 0;
  for await (const { loan, loanNo } of openLoans(deps)) {
    if (loan.status !== 'active') continue;
    const l = ledger(loan, today);
    const next = l.installments.find((i) => unpaid(i) > 0);
    if (!next) continue;
    const days = daysBetween(today, next.dueDate);
    const kind: ReminderKind | null =
      days === settings.reminderDaysBefore && days > 0
        ? 'before_due'
        : days === 0
          ? 'on_due'
          : days === -(loan.terms.penalty.graceDays + 1)
            ? 'overdue'
            : null;
    if (!kind) continue;
    const inserted = await deps.db
      .insert(reminders)
      .values({ loanId: loan.id, installmentNo: next.number, kind, sentAt: new Date(deps.clock()) })
      .onConflictDoNothing()
      .returning({ loanId: reminders.loanId });
    if (inserted.length === 0) continue;
    const amount = kind === 'overdue' ? l.dueNow : unpaid(next);
    const text =
      kind === 'before_due'
        ? `Reminder: your payment of ${formatPeso(amount)} for loan ${loanNo} is due on ${next.dueDate}.`
        : kind === 'on_due'
          ? `Reminder: your payment of ${formatPeso(amount)} for loan ${loanNo} is due today.`
          : `Your payment for loan ${loanNo} was due on ${next.dueDate}. Amount due now: ${formatPeso(amount)}. Please pay at your branch to stop penalties.`;
    await queueMessages(deps, [{ to: { type: 'client', id: loan.clientId }, subject: settings.name, text, channels: ['sms', 'email'] }]);
    sent++;
  }
  return sent;
}

/** Active loans whose stored snapshot is older than today (monitoring) */
export async function staleSnapshots(deps: Deps): Promise<number> {
  const rows = await deps.db
    .select({ id: loans.id })
    .from(loans)
    .where(and(inArray(loans.status, ['active', 'written_off']), lt(loans.snapshotDate, todayOf(deps))));
  return rows.length;
}
