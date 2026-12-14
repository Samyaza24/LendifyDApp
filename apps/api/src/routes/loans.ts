import { randomUUID } from 'node:crypto';
import {
  DomainError,
  OPEN_REQUESTS_MAX,
  SCORE_COMPLETED,
  SCORE_DEFAULT,
  SCORE_ON_TIME,
  accept,
  addNote,
  cancel,
  claimCollateral,
  confirmRepayment,
  conflict,
  contestRejection,
  decline,
  forbidden,
  formatPeso,
  invalid,
  loanRequestSchema,
  logRepayment,
  markDefaulted,
  newLoan,
  noteSchema,
  notFound,
  openRequestCount,
  questionRepayment,
  reasonSchema,
  rejectRepayment,
  repaymentSchema,
  requiredReasonSchema,
  sign,
  signSchema,
  viewerOf,
  type Confirmed,
  type Loan,
  type LoanStatus,
} from '@lendify/domain';
import { findLoan, insertLoan, loansOf, uploads, users, writeAudit, type Db } from '@lendify/db';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { isStaff, requireUser, type SessionUser } from '../auth.ts';
import { sha256Hex, type Deps } from '../context.ts';
import type { LoanSummaryDto, Page, UploadDto } from '../dto.ts';
import { renderAgreement } from '../services/agreement.ts';
import { runLoanAction, toDetail, toSummary } from '../services/loans.ts';
import { insertNotices, queueMessages, type Notice } from '../services/notify.ts';
import { adjustScore, findByHandle, publicProfile, standingOf, toPerson } from '../services/users.ts';

const HOUR = 60 * 60_000;
const RECEIPT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const userKey = (req: { user: SessionUser | null; ip: string }) => req.user?.id ?? req.ip;

const loanParams = z.object({ id: z.uuid('Not a valid loan id') });
const repaymentParams = loanParams.extend({ index: z.coerce.number().int().min(0).max(99) });

const VIEWS: Record<string, { status?: LoanStatus[]; role?: 'borrower' | 'lender' }> = {
  open: { status: ['pending', 'funded', 'active', 'overdue'] },
  borrowing: { role: 'borrower' },
  lending: { role: 'lender' },
  closed: { status: ['completed', 'defaulted', 'cancelled', 'declined', 'expired'] },
  all: {},
};

/** Score and messages when a confirmation (or a contest won by the borrower) settles a loan */
export async function completionEffects(tx: Db, loan: Loan, done: Confirmed): Promise<Notice[]> {
  const notices: Notice[] = [
    {
      userId: loan.borrowerId,
      kind: 'repayment_confirmed',
      loanId: loan.id,
      title: 'Payment confirmed',
      body: `Your payment of ${formatPeso(done.amount)} was confirmed.`,
    },
  ];
  if (done.completed) {
    await adjustScore(tx, loan.borrowerId, SCORE_COMPLETED + (done.completedOnTime ? SCORE_ON_TIME : 0));
    for (const userId of [loan.borrowerId, loan.lenderId]) {
      notices.push({
        userId,
        kind: 'loan_completed',
        loanId: loan.id,
        title: 'Loan fully repaid',
        body: `The ${formatPeso(loan.amount)} loan is fully repaid and closed.`,
        channels: ['email'],
      });
    }
  }
  return notices;
}

async function defaultEffects(tx: Db, loan: Loan, claimed: boolean): Promise<Notice[]> {
  await adjustScore(tx, loan.borrowerId, SCORE_DEFAULT, { defaulted: true });
  return [
    {
      userId: loan.borrowerId,
      kind: claimed ? 'collateral_claimed' : 'loan_defaulted',
      loanId: loan.id,
      title: claimed ? 'Collateral claimed' : 'Loan marked as defaulted',
      body: `${claimed ? 'The lender claimed the collateral and the' : 'The'} ${formatPeso(loan.amount)} loan was marked as defaulted. You cannot request new loans.`,
      channels: ['sms', 'email'],
    },
  ];
}

export const loanRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    const ACTION_LIMIT = { rateLimit: { max: 120, timeWindow: HOUR, keyGenerator: userKey } };
    // Called from inside a loan action's transaction, so it must use that transaction
    const nameOf = async (tx: Db, id: string) =>
      (await tx.select({ n: users.displayName }).from(users).where(eq(users.id, id)))[0]?.n ?? 'Someone';

    // ---------- reading ----------

    app.get(
      '/loans',
      {
        schema: {
          tags: ['loans'],
          querystring: z.object({
            view: z.enum(['open', 'borrowing', 'lending', 'closed', 'all']).default('all'),
            cursor: z.string().max(80).optional(),
            limit: z.coerce.number().int().min(1).max(100).default(50),
          }),
        },
      },
      async (req): Promise<Page<LoanSummaryDto>> => {
        const user = requireUser(req);
        const now = deps.clock();
        const page = await loansOf(deps.db, user.id, { ...VIEWS[req.query.view], cursor: req.query.cursor, limit: req.query.limit });
        const otherIds = [...new Set(page.items.map(({ loan }) => (loan.borrowerId === user.id ? loan.lenderId : loan.borrowerId)))];
        const people = otherIds.length ? await deps.db.select().from(users).where(inArray(users.id, otherIds)) : [];
        const byId = new Map(people.map((p) => [p.id, toPerson(p)]));
        return {
          items: page.items.map(({ loan }) => {
            const viewer = loan.borrowerId === user.id ? 'borrower' : 'lender';
            const other = viewer === 'borrower' ? loan.lenderId : loan.borrowerId;
            return toSummary(loan, viewer, byId.get(other) ?? { id: other, handle: null, displayName: 'Unknown' }, now);
          }),
          nextCursor: page.nextCursor,
        };
      },
    );

    app.get('/loans/:id', { schema: { tags: ['loans'], params: loanParams } }, async (req) => {
      const user = requireUser(req);
      const stored = await findLoan(deps.db, req.params.id);
      const viewer = stored ? viewerOf(stored.loan, user.id, isStaff(user)) : null;
      if (!stored || !viewer) throw notFound('Loan not found');
      return toDetail(deps, stored.loan, viewer, user.id);
    });

    app.get('/loans/:id/agreement.pdf', { schema: { tags: ['loans'], params: loanParams } }, async (req, reply) => {
      const user = requireUser(req);
      const stored = await findLoan(deps.db, req.params.id);
      if (!stored || !viewerOf(stored.loan, user.id, isStaff(user))) throw notFound('Loan not found');
      const now = deps.clock();
      const pdf = await renderAgreement(
        stored.loan,
        await publicProfile(deps.db, stored.loan.borrowerId, now),
        await publicProfile(deps.db, stored.loan.lenderId, now),
      );
      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `inline; filename="lendify-agreement-${stored.loan.id.slice(0, 8)}.pdf"`)
        .send(Buffer.from(pdf));
    });

    // ---------- requesting ----------

    app.post(
      '/loans',
      { schema: { tags: ['loans'], body: loanRequestSchema }, config: { rateLimit: { max: 10, timeWindow: HOUR, keyGenerator: userKey } } },
      async (req, reply) => {
        const user = requireUser(req);
        const now = deps.clock();
        const body = req.body;
        const lender = await findByHandle(deps.db, body.lenderHandle);
        if (!lender) throw invalid('Nobody on Lendify uses that handle');
        if (lender.id === user.id) throw invalid('You cannot request a loan from yourself');

        const standing = await standingOf(deps.db, user.id, now);
        if (standing.user.defaulted) throw forbidden('You have a defaulted loan and cannot borrow again');
        if (standing.limit.requiresCollateral && !body.collateral) {
          throw invalid('Offer collateral until an administrator verifies your identity. Verified members can request unsecured loans.');
        }
        if (openRequestCount(user.id, standing.loans) >= OPEN_REQUESTS_MAX)
          throw conflict('You have too many open requests. Cancel one or wait for a reply.');
        if (body.amount > standing.limit.available) {
          throw new DomainError(
            'limit_exceeded',
            `That is over your borrowing limit. You can request up to ${formatPeso(standing.limit.available)}.`,
            {
              max: standing.limit.max,
              available: standing.limit.available,
            },
          );
        }

        const loan = newLoan(randomUUID(), user.id, { ...body, lenderId: lender.id }, now);
        const notices: Notice[] = [
          {
            userId: lender.id,
            kind: 'loan_requested',
            loanId: loan.id,
            title: 'New loan request',
            body: `${standing.user.displayName} asked you for a loan of ${formatPeso(loan.amount)}.`,
            channels: ['sms', 'email'],
          },
        ];
        await deps.db.transaction(async (tx) => {
          await insertLoan(tx, loan);
          await writeAudit(
            tx,
            [
              {
                actorId: user.id,
                action: 'loan.requested',
                entityType: 'loan',
                entityId: loan.id,
                data: { amount: loan.amount, lenderId: lender.id },
              },
            ],
            new Date(now),
          );
          await insertNotices(tx, notices, now);
        });
        await queueMessages(deps, notices);
        return reply.status(201).send({ id: loan.id });
      },
    );

    // ---------- lifecycle ----------

    app.post('/loans/:id/accept', { schema: { tags: ['loans'], params: loanParams }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(
        deps,
        user,
        req.params.id,
        (l, now) => accept(l, user.id, now, sha256Hex),
        async ({ tx, after }) => [
          {
            userId: after.borrowerId,
            kind: 'loan_accepted',
            loanId: after.id,
            title: 'Request accepted',
            body: `${await nameOf(tx, user.id)} accepted your request for ${formatPeso(after.amount)}. Review and sign the agreement to activate it.`,
            channels: ['sms', 'email'],
          },
        ],
      );
      return { ok: true };
    });

    app.post(
      '/loans/:id/decline',
      { schema: { tags: ['loans'], params: loanParams, body: reasonSchema }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        await runLoanAction(
          deps,
          user,
          req.params.id,
          (l, now) => decline(l, user.id, req.body.reason, now),
          async ({ tx, after }) => [
            {
              userId: after.borrowerId,
              kind: 'loan_declined',
              loanId: after.id,
              title: 'Request declined',
              body: `${await nameOf(tx, user.id)} declined your request for ${formatPeso(after.amount)}.${req.body.reason ? ` Reason: ${req.body.reason}` : ''}`,
              channels: ['email'],
            },
          ],
        );
        return { ok: true };
      },
    );

    app.post('/loans/:id/cancel', { schema: { tags: ['loans'], params: loanParams }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(
        deps,
        user,
        req.params.id,
        (l, now) => cancel(l, user.id, now),
        async ({ tx, after }) => [
          {
            userId: after.lenderId,
            kind: 'loan_cancelled',
            loanId: after.id,
            title: 'Request withdrawn',
            body: `${await nameOf(tx, user.id)} withdrew the request for ${formatPeso(after.amount)}.`,
          },
        ],
      );
      return { ok: true };
    });

    app.post(
      '/loans/:id/sign',
      { schema: { tags: ['loans'], params: loanParams, body: signSchema }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        const { loan } = await runLoanAction(
          deps,
          user,
          req.params.id,
          (l, now) => sign(l, user.id, req.body.termsHash, now),
          async ({ tx, after, result: activated }) => {
            if (activated) {
              return [after.borrowerId, after.lenderId].map((userId) => ({
                userId,
                kind: 'loan_activated',
                loanId: after.id,
                title: 'Loan is active',
                body: `Both of you signed. The ${formatPeso(after.amount)} loan is now active.`,
                channels: ['email' as const],
              }));
            }
            const other = user.id === after.borrowerId ? after.lenderId : after.borrowerId;
            return [
              {
                userId: other,
                kind: 'signature_needed',
                loanId: after.id,
                title: 'Your signature is needed',
                body: `${await nameOf(tx, user.id)} signed the agreement. Sign it to activate the loan.`,
                channels: ['email'],
              },
            ];
          },
        );
        return { status: loan.status };
      },
    );

    app.post(
      '/loans/:id/notes',
      { schema: { tags: ['loans'], params: loanParams, body: noteSchema }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        await runLoanAction(
          deps,
          user,
          req.params.id,
          (l, now) => addNote(l, user.id, req.body.note, now),
          async ({ tx, after }) => [
            {
              userId: user.id === after.borrowerId ? after.lenderId : after.borrowerId,
              kind: 'note_added',
              loanId: after.id,
              title: 'New note on a loan',
              body: `${await nameOf(tx, user.id)}: ${req.body.note.slice(0, 140)}`,
            },
          ],
        );
        return { ok: true };
      },
    );

    app.post('/loans/:id/default', { schema: { tags: ['loans'], params: loanParams }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(
        deps,
        user,
        req.params.id,
        (l, now) => markDefaulted(l, user.id, now),
        ({ tx, after }) => defaultEffects(tx, after, false),
      );
      return { ok: true };
    });

    app.post('/loans/:id/claim-collateral', { schema: { tags: ['loans'], params: loanParams }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(
        deps,
        user,
        req.params.id,
        (l, now) => claimCollateral(l, user.id, now),
        ({ tx, after }) => defaultEffects(tx, after, true),
      );
      return { ok: true };
    });

    // ---------- repayments ----------

    app.post(
      '/loans/:id/receipts',
      { schema: { tags: ['repayments'], params: loanParams }, config: ACTION_LIMIT },
      async (req, reply): Promise<UploadDto> => {
        const user = requireUser(req);
        const stored = await findLoan(deps.db, req.params.id);
        if (!stored || stored.loan.borrowerId !== user.id) throw notFound('Loan not found');
        const file = await req.file();
        if (!file) throw invalid('Attach a receipt file');
        if (!RECEIPT_TYPES.has(file.mimetype)) throw invalid('Receipts must be JPEG, PNG, WebP or PDF');
        const body = await file.toBuffer();
        if (file.file.truncated) throw invalid('Receipts must be 5 MB or smaller');
        const key = `receipts/${stored.loan.id}/${randomUUID()}`;
        const sha256 = sha256Hex(body);
        await deps.storage.put(key, body, file.mimetype);
        await deps.db.insert(uploads).values({
          key,
          ownerId: user.id,
          loanId: stored.loan.id,
          contentType: file.mimetype,
          sha256,
          size: body.length,
          createdAt: new Date(deps.clock()),
        });
        reply.status(201);
        return { key, sha256 };
      },
    );

    app.post(
      '/loans/:id/repayments',
      {
        schema: { tags: ['repayments'], params: loanParams, body: repaymentSchema },
        config: { rateLimit: { max: 50, timeWindow: HOUR, keyGenerator: userKey } },
      },
      async (req, reply) => {
        const user = requireUser(req);
        const body = req.body;
        let receiptSha256: string | null = null;
        if (body.receiptKey) {
          // Only a receipt this borrower uploaded for this loan; its fingerprint comes from the server, not the client
          const [upload] = await deps.db
            .select()
            .from(uploads)
            .where(and(eq(uploads.key, body.receiptKey), eq(uploads.ownerId, user.id), eq(uploads.loanId, req.params.id)))
            .limit(1);
          if (!upload) throw invalid('Upload the receipt again');
          receiptSha256 = upload.sha256;
        }
        const { result: index } = await runLoanAction(
          deps,
          user,
          req.params.id,
          (l, now) => logRepayment(l, user.id, { ...body, receiptSha256 }, now),
          async ({ tx, after }) => [
            {
              userId: after.lenderId,
              kind: 'repayment_logged',
              loanId: after.id,
              title: 'Payment to review',
              body: `${await nameOf(tx, user.id)} logged a payment of ${formatPeso(body.amount)}. Confirm it once it reaches you.`,
              channels: ['email'],
            },
          ],
        );
        return reply.status(201).send({ index });
      },
    );

    app.post(
      '/loans/:id/repayments/:index/confirm',
      { schema: { tags: ['repayments'], params: repaymentParams, body: noteSchema }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        const { loan } = await runLoanAction(
          deps,
          user,
          req.params.id,
          (l, now) => confirmRepayment(l, user.id, req.params.index, req.body.note, now),
          ({ tx, after, result }) => completionEffects(tx, after, result),
        );
        return { status: loan.status };
      },
    );

    app.post(
      '/loans/:id/repayments/:index/reject',
      { schema: { tags: ['repayments'], params: repaymentParams, body: requiredReasonSchema }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        await runLoanAction(
          deps,
          user,
          req.params.id,
          (l, now) => rejectRepayment(l, user.id, req.params.index, req.body.reason, now),
          ({ after }) => [
            {
              userId: after.borrowerId,
              kind: 'repayment_rejected',
              loanId: after.id,
              title: 'Payment rejected',
              body: `The lender rejected a payment: ${req.body.reason}. If you did pay, you can contest it from the loan page.`,
              channels: ['sms', 'email'],
            },
          ],
        );
        return { ok: true };
      },
    );

    app.post(
      '/loans/:id/repayments/:index/question',
      { schema: { tags: ['repayments'], params: repaymentParams, body: requiredReasonSchema }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        await runLoanAction(
          deps,
          user,
          req.params.id,
          (l, now) => questionRepayment(l, user.id, req.params.index, req.body.reason, now),
          ({ after }) => [
            {
              userId: after.borrowerId,
              kind: 'repayment_questioned',
              loanId: after.id,
              title: 'Your lender has a question',
              body: req.body.reason,
              channels: ['email'],
            },
          ],
        );
        return { ok: true };
      },
    );

    app.post(
      '/loans/:id/repayments/:index/contest',
      { schema: { tags: ['repayments'], params: repaymentParams, body: requiredReasonSchema }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        await runLoanAction(
          deps,
          user,
          req.params.id,
          (l, now) => contestRejection(l, user.id, req.params.index, req.body.reason, now),
          ({ after }) => [
            {
              userId: after.lenderId,
              kind: 'contest_opened',
              loanId: after.id,
              title: 'A rejected payment is being contested',
              body: 'The borrower contested a payment you rejected. An administrator will review it; default actions are paused until then.',
              channels: ['email'],
            },
          ],
        );
        return { ok: true };
      },
    );

    app.get('/loans/:id/repayments/:index/receipt', { schema: { tags: ['repayments'], params: repaymentParams } }, async (req, reply) => {
      const user = requireUser(req);
      const stored = await findLoan(deps.db, req.params.id);
      if (!stored || !viewerOf(stored.loan, user.id, isStaff(user))) throw notFound('Loan not found');
      const key = stored.loan.repayments[req.params.index]?.receiptKey;
      const file = key ? await deps.storage.get(key) : null;
      if (!file) throw notFound('No receipt for this payment');
      return reply
        .header('Content-Type', file.contentType)
        .header('Cache-Control', 'private, no-store')
        .header('Content-Disposition', 'inline')
        .send(file.body);
    });
  };
