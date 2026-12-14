// The daily sweep: expire unanswered requests and move past-due loans to
// overdue. Works in batches, so it never reads the whole loan book at once, and
// each loan moves at most once, so penalties and messages are applied once.

import { PENDING_EXPIRY_MS, SCORE_OVERDUE, expire, formatPeso, markOverdue } from '@lendify/domain';
import { sweepCandidates } from '@lendify/db';
import type { Deps } from '../context.ts';
import { runLoanAction } from './loans.ts';
import { adjustScore } from './users.ts';

export interface SweepResult {
  expired: number;
  overdue: number;
}

export async function runSweep(deps: Deps, batchSize = 200): Promise<SweepResult> {
  const result: SweepResult = { expired: 0, overdue: 0 };
  const seen = new Set<string>();
  for (;;) {
    const now = deps.clock();
    const ids = (await sweepCandidates(deps.db, new Date(now), new Date(now - PENDING_EXPIRY_MS), batchSize)).filter((id) => !seen.has(id));
    if (ids.length === 0) return result;
    for (const id of ids) {
      seen.add(id);
      await runLoanAction(
        deps,
        'system',
        id,
        (l, t) => (expire(l, t) ? 'expired' : markOverdue(l, t) ? 'overdue' : null),
        async ({ tx, after, result: moved }) => {
          if (moved === 'expired') {
            result.expired++;
            return [
              {
                userId: after.borrowerId,
                kind: 'loan_expired',
                loanId: after.id,
                title: 'Request expired',
                body: `Your request for ${formatPeso(after.amount)} expired without an answer.`,
              },
            ];
          }
          if (moved === 'overdue') {
            result.overdue++;
            await adjustScore(tx, after.borrowerId, SCORE_OVERDUE);
            return [
              {
                userId: after.borrowerId,
                kind: 'loan_overdue',
                loanId: after.id,
                title: 'Payment overdue',
                body: `Your loan of ${formatPeso(after.amount)} is past its due date. Late charges are now adding up daily.`,
                channels: ['sms', 'email'],
              },
              {
                userId: after.lenderId,
                kind: 'loan_overdue',
                loanId: after.id,
                title: 'Borrower is overdue',
                body: `A loan of ${formatPeso(after.amount)} you made is past its due date.`,
                channels: ['email'],
              },
            ];
          }
          return [];
        },
      ).catch((e) => {
        // One bad loan must not stop the sweep; it is retried on the next run
        console.error(`sweep failed for loan ${id}`, e);
      });
    }
  }
}
