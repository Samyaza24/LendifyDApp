import { randomUUID } from 'node:crypto';
import {
  LOAN_STATUSES,
  addNote,
  appraisalSchema,
  appraiseCollateral,
  applicationSchema,
  approve,
  cancel,
  civilDate,
  closeAsRestructured,
  conflict,
  documentsSchema,
  forecloseCollateral,
  formatPeso,
  id,
  invalid,
  ledger,
  markSigned,
  noteSchema,
  notFound,
  paymentSchema,
  payoffQuote,
  postPayment,
  prepareDocuments,
  reasonSchema,
  reject,
  release,
  releaseSchema,
  remitPayment,
  reversePayment,
  signSchema,
  submit,
  submitSchema,
  updateApplication,
  writeOff,
} from '@lendify/domain';
import { documents, findProduct, listLoans, setCollector, staff, writeAudit } from '@lendify/db';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { canSeeBranch, requireCan, requireUser } from '../auth.ts';
import { sha256Hex, todayOf, type Deps } from '../context.ts';
import type { LoanDetailDto, LoanSummaryDto, Page } from '../dto.ts';
import { fullName, getClient, getClientRow } from '../services/clients.ts';
import {
  applyInTx,
  createApplication,
  createRestructure,
  loadLoan,
  receiptNumber,
  runLoanAction,
  toDetail,
  toSummaries,
} from '../services/loans.ts';
import { staffFor, type Notice } from '../services/notify.ts';
import { renderLoanDocuments, renderReceipt, renderStatement } from '../services/pdf.ts';
import { getSettings } from '../services/settings.ts';
import { eventHash, verifyUrl } from '../services/anchor.ts';
import { staffNames } from '../services/staff.ts';

const params = z.object({ id: z.uuid() });
const paymentParams = z.object({ id: z.uuid(), index: z.coerce.number().int().min(0) });
const ACTION_LIMIT = { rateLimit: { max: 60, timeWindow: 60_000 } };
const MAX_UPLOAD = 10 * 1024 * 1024;
const UPLOAD_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

const listQuery = z.object({
  status: z
    .string()
    .optional()
    .transform((s) =>
      s ? s.split(',').filter((x): x is (typeof LOAN_STATUSES)[number] => (LOAN_STATUSES as readonly string[]).includes(x)) : undefined,
    ),
  clientId: z.uuid().optional(),
  collectorId: z.uuid().optional(),
  branchId: z.uuid().optional(),
  minDpd: z.coerce.number().int().min(0).optional(),
  cursor: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const updateSchema = applicationSchema.omit({ clientId: true });

export const loanRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    const detail = async (loanId: string): Promise<LoanDetailDto> => toDetail(deps, await loadLoan(deps.db, 'system', loanId));
    const pdf = (reply: { header: (k: string, v: string) => unknown }, name: string, bytes: Uint8Array) => {
      reply.header('content-type', 'application/pdf');
      reply.header('content-disposition', `inline; filename="${name}"`);
      return Buffer.from(bytes);
    };

    app.get('/loans', { schema: { tags: ['loans'], querystring: listQuery } }, async (req): Promise<Page<LoanSummaryDto>> => {
      const user = requireUser(req);
      const q = req.query;
      if (q.branchId && !canSeeBranch(user, q.branchId)) return { items: [], nextCursor: null };
      const page = await listLoans(
        deps.db,
        {
          branchId: user.branchId ?? q.branchId,
          clientId: q.clientId,
          collectorId: user.role === 'collector' ? user.id : q.collectorId,
          status: q.status,
          minDpd: q.minDpd,
        },
        { limit: q.limit, cursor: q.cursor },
      );
      return { items: await toSummaries(deps.db, page.items), nextCursor: page.nextCursor };
    });

    app.post('/loans', { schema: { tags: ['loans'], body: applicationSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireCan(req, 'loan.prepare');
      const stored = await createApplication(deps, user, req.body);
      return toDetail(deps, stored);
    });

    app.get('/loans/:id', { schema: { tags: ['loans'], params } }, async (req) => {
      const user = requireUser(req);
      return toDetail(deps, await loadLoan(deps.db, user, req.params.id));
    });

    app.put('/loans/:id', { schema: { tags: ['loans'], params, body: updateSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      const product = await findProduct(deps.db, req.body.productId);
      if (!product) throw invalid('Choose a loan product');
      for (const c of req.body.coMakerIds) await getClientRow(deps.db, user, c);
      await runLoanAction(deps, user, req.params.id, {
        rule: (l, { now }) => updateApplication(l, req.body, product, user, now),
      });
      return detail(req.params.id);
    });

    app.post('/loans/:id/appraise', { schema: { tags: ['loans'], params, body: appraisalSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, { rule: (l, { now }) => appraiseCollateral(l, user, req.body.value, now) });
      return detail(req.params.id);
    });

    app.post('/loans/:id/submit', { schema: { tags: ['loans'], params, body: submitSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, {
        rule: (l, { now }) => submit(l, user, req.body.creditNotes, now),
        effects: async ({ tx, after, stored }) => ({
          notices: (await staffFor(tx, after.branchId, ['manager', 'admin']))
            .filter((s) => s !== user.id)
            .map((staffId): Notice => ({
              staffId,
              kind: 'loan_submitted',
              loanId: after.id,
              title: 'Loan for approval',
              body: `${stored.loanNo} for ${formatPeso(after.terms.principal)} is waiting for approval.`,
            })),
        }),
      });
      return detail(req.params.id);
    });

    const notifyPreparer =
      (kind: string, title: string) => (ctx: { after: { id: string; preparedBy: string }; stored: { loanNo: string } }) => ({
        notices: [
          { staffId: ctx.after.preparedBy, kind, loanId: ctx.after.id, title, body: `${ctx.stored.loanNo}: ${title.toLowerCase()}.` },
        ],
      });

    app.post('/loans/:id/approve', { schema: { tags: ['loans'], params }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, {
        rule: (l, { now }) => approve(l, user, now),
        effects: notifyPreparer('loan_approved', 'Loan approved'),
      });
      return detail(req.params.id);
    });

    app.post('/loans/:id/reject', { schema: { tags: ['loans'], params, body: reasonSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, {
        rule: (l, { now }) => reject(l, user, req.body.reason, now),
        effects: notifyPreparer('loan_rejected', 'Loan rejected'),
      });
      return detail(req.params.id);
    });

    app.post('/loans/:id/cancel', { schema: { tags: ['loans'], params, body: reasonSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, { rule: (l, { now }) => cancel(l, user, req.body.reason, now) });
      return detail(req.params.id);
    });

    app.post(
      '/loans/:id/documents/prepare',
      { schema: { tags: ['loans'], params, body: documentsSchema }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        await runLoanAction(deps, user, req.params.id, {
          rule: (l, { now, today }) => prepareDocuments(l, user, req.body.releaseDate, today, sha256Hex, now),
        });
        return detail(req.params.id);
      },
    );

    app.post('/loans/:id/sign', { schema: { tags: ['loans'], params, body: signSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, {
        rule: (l, { now }) => markSigned(l, user, req.body.termsHash, now),
        effects: async ({ tx, after, stored }) => ({
          notices: (await staffFor(tx, after.branchId, ['cashier'])).map((staffId) => ({
            staffId,
            kind: 'loan_for_release',
            loanId: after.id,
            title: 'Loan ready for release',
            body: `${stored.loanNo} is signed and ready for release on ${after.releaseDate}.`,
          })),
        }),
      });
      return detail(req.params.id);
    });

    app.post('/loans/:id/release', { schema: { tags: ['loans'], params, body: releaseSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, {
        rule: (l, { now, today }) => release(l, user, req.body, today, now),
        effects: async ({ tx, after, stored, result: net, now, today }) => {
          if (after.restructureOf)
            await applyInTx(tx, after.restructureOf, (old) => closeAsRestructured(old, user.id, after.id, now), now, today);
          const text =
            after.restructureOf === null
              ? `Your loan ${stored.loanNo} was released. Net proceeds: ${formatPeso(net)}. First payment due ${after.schedule[0]?.dueDate}.`
              : `Your loan was restructured as ${stored.loanNo}. First payment due ${after.schedule[0]?.dueDate}.`;
          const { name } = await getSettings(tx);
          return { messages: [{ to: { type: 'client', id: after.clientId }, subject: name, text, channels: ['sms', 'email'] }] };
        },
      });
      return detail(req.params.id);
    });

    app.post('/loans/:id/payments', { schema: { tags: ['payments'], params, body: paymentSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, {
        prepare: (tx, stored) => receiptNumber(tx, stored.loan.branchId),
        rule: (l, { now, today, prepared: receiptNo }) => postPayment(l, user, { ...req.body, receiptNo }, today, now),
        effects: async ({ tx, after, stored, result, today }) => {
          const p = after.payments[result.index]!;
          const { name } = await getSettings(tx);
          const balance = ledger(after, today).outstanding;
          const text = result.closed
            ? `Payment of ${formatPeso(p.amount)} received (${p.receiptNo}). Loan ${stored.loanNo} is fully paid. Thank you!`
            : `Payment of ${formatPeso(p.amount)} received for loan ${stored.loanNo} (${p.receiptNo}). Balance: ${formatPeso(balance)}.`;
          return { messages: [{ to: { type: 'client', id: after.clientId }, subject: name, text, channels: ['sms', 'email'] }] };
        },
      });
      return detail(req.params.id);
    });

    app.post(
      '/loans/:id/payments/:index/remit',
      { schema: { tags: ['payments'], params: paymentParams }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        await runLoanAction(deps, user, req.params.id, { rule: (l, { now }) => remitPayment(l, user, req.params.index, now) });
        return detail(req.params.id);
      },
    );

    app.post(
      '/loans/:id/payments/:index/reverse',
      { schema: { tags: ['payments'], params: paymentParams, body: reasonSchema }, config: ACTION_LIMIT },
      async (req) => {
        const user = requireUser(req);
        await runLoanAction(deps, user, req.params.id, {
          rule: (l, { now, today }) => reversePayment(l, user, req.params.index, req.body.reason, today, now),
        });
        return detail(req.params.id);
      },
    );

    app.post('/loans/:id/write-off', { schema: { tags: ['loans'], params }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      const { writeOffDpd } = await getSettings(deps.db);
      await runLoanAction(deps, user, req.params.id, { rule: (l, { now, today }) => writeOff(l, user, today, writeOffDpd, now) });
      return detail(req.params.id);
    });

    app.post(
      '/loans/:id/restructure',
      {
        schema: {
          tags: ['loans'],
          params,
          body: z.object({
            productId: id,
            installments: z.number().int().min(1).max(260),
            purpose: z.string().trim().max(500).default(''),
          }),
        },
        config: ACTION_LIMIT,
      },
      async (req) => {
        const user = requireCan(req, 'loan.restructure');
        return toDetail(deps, await createRestructure(deps, user, req.params.id, req.body));
      },
    );

    app.post('/loans/:id/foreclose', { schema: { tags: ['loans'], params }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, { rule: (l, { now }) => forecloseCollateral(l, user, now) });
      return detail(req.params.id);
    });

    app.post('/loans/:id/notes', { schema: { tags: ['loans'], params, body: noteSchema }, config: ACTION_LIMIT }, async (req) => {
      const user = requireUser(req);
      await runLoanAction(deps, user, req.params.id, { rule: (l, { now }) => addNote(l, user, req.body.text, now) });
      return detail(req.params.id);
    });

    app.put(
      '/loans/:id/collector',
      { schema: { tags: ['collections'], params, body: z.object({ collectorId: z.uuid().nullable() }) } },
      async (req) => {
        const user = requireCan(req, 'collections.assign');
        const stored = await loadLoan(deps.db, user, req.params.id);
        if (req.body.collectorId) {
          const [c] = await deps.db
            .select({ id: staff.id, branchId: staff.branchId })
            .from(staff)
            .where(and(eq(staff.id, req.body.collectorId), eq(staff.role, 'collector'), eq(staff.active, true)))
            .limit(1);
          if (!c || (c.branchId !== null && c.branchId !== stored.loan.branchId))
            throw invalid('Choose an active collector of this branch');
        }
        await deps.db.transaction(async (tx) => {
          await setCollector(tx, stored.loan.id, req.body.collectorId);
          await writeAudit(
            tx,
            [{ actorId: user.id, action: 'loan.collector_assigned', entityType: 'loan', entityId: stored.loan.id, data: { ...req.body } }],
            new Date(deps.clock()),
          );
        });
        return detail(req.params.id);
      },
    );

    app.get(
      '/loans/:id/payoff',
      { schema: { tags: ['payments'], params, querystring: z.object({ date: civilDate.optional() }) } },
      async (req) => {
        const user = requireUser(req);
        const { loan } = await loadLoan(deps.db, user, req.params.id);
        if (loan.status !== 'active') throw conflict('Only active loans have a payoff amount');
        return payoffQuote(loan, req.query.date ?? todayOf(deps));
      },
    );

    // ---------- PDFs ----------

    app.get('/loans/:id/documents.pdf', { schema: { tags: ['documents'], params } }, async (req, reply) => {
      const user = requireUser(req);
      const { loan, loanNo } = await loadLoan(deps.db, user, req.params.id);
      if (!loan.termsHash || !loan.releaseDate) throw conflict('Prepare the documents first');
      const client = await getClient(deps, user, loan.clientId);
      const coMakers = await Promise.all(loan.coMakerIds.map((c) => getClient(deps, user, c)));
      const bytes = await renderLoanDocuments({
        verifyUrl: verifyUrl(deps, await eventHash(deps, loan.id, 'loan.documents_prepared')),
        settings: await getSettings(deps.db),
        loan,
        loanNo,
        client: { name: client.name, address: client.address },
        coMakers: coMakers.map((c) => ({ name: c.name, address: c.address })),
      });
      return pdf(reply, `${loanNo}-documents.pdf`, bytes);
    });

    app.get('/loans/:id/statement.pdf', { schema: { tags: ['documents'], params } }, async (req, reply) => {
      const user = requireUser(req);
      const { loan, loanNo } = await loadLoan(deps.db, user, req.params.id);
      if (!loan.release) throw conflict('The loan has not been released');
      const client = await getClientRow(deps.db, user, loan.clientId);
      const bytes = await renderStatement({
        settings: await getSettings(deps.db),
        loanNo,
        clientName: fullName(client),
        loan,
        ledger: ledger(loan, todayOf(deps)),
      });
      return pdf(reply, `${loanNo}-statement.pdf`, bytes);
    });

    app.get('/loans/:id/payments/:index/receipt.pdf', { schema: { tags: ['documents'], params: paymentParams } }, async (req, reply) => {
      const user = requireUser(req);
      const { loan, loanNo } = await loadLoan(deps.db, user, req.params.id);
      const payment = loan.payments[req.params.index];
      if (!payment) throw notFound('Payment not found');
      const client = await getClientRow(deps.db, user, loan.clientId);
      const names = await staffNames(deps.db, [payment.postedBy]);
      const bytes = await renderReceipt({
        settings: await getSettings(deps.db),
        loanNo,
        clientName: fullName(client),
        payment,
        balanceAfter: ledger({ ...loan, payments: loan.payments.filter((p) => p.index <= payment.index) }, payment.date).outstanding,
        postedByName: names[payment.postedBy] ?? '',
        verifyUrl: verifyUrl(deps, await eventHash(deps, loan.id, 'loan.payment_posted', payment.index)),
      });
      return pdf(reply, `${payment.receiptNo}.pdf`, bytes);
    });

    // ---------- uploaded files ----------

    app.post(
      '/loans/:id/files',
      {
        schema: {
          tags: ['documents'],
          params,
          querystring: z.object({ kind: z.enum(['signed_documents', 'government_id', 'payslip', 'collateral', 'other']) }),
        },
        config: ACTION_LIMIT,
      },
      async (req) => {
        const user = requireUser(req);
        const { loan } = await loadLoan(deps.db, user, req.params.id);
        const file = await req.file({ limits: { fileSize: MAX_UPLOAD } });
        if (!file) throw invalid('Attach a file');
        if (!UPLOAD_TYPES.has(file.mimetype)) throw invalid('Upload a PDF or a JPEG, PNG or WebP image');
        const body = await file.toBuffer();
        const docId = randomUUID();
        const key = `documents/${loan.id}/${docId}`;
        await deps.storage.put(key, body, file.mimetype);
        const now = new Date(deps.clock());
        await deps.db.transaction(async (tx) => {
          await tx.insert(documents).values({
            id: docId,
            loanId: loan.id,
            clientId: loan.clientId,
            kind: req.query.kind,
            storageKey: key,
            contentType: file.mimetype,
            sha256: sha256Hex(body),
            size: body.length,
            uploadedBy: user.id,
            createdAt: now,
          });
          await writeAudit(
            tx,
            [
              {
                actorId: user.id,
                action: 'document.uploaded',
                entityType: 'loan',
                entityId: loan.id,
                data: { documentId: docId, kind: req.query.kind, sha256: sha256Hex(body) },
              },
            ],
            now,
          );
        });
        return detail(loan.id);
      },
    );

    app.get('/files/:id', { schema: { tags: ['documents'], params } }, async (req, reply) => {
      const user = requireUser(req);
      const [doc] = await deps.db.select().from(documents).where(eq(documents.id, req.params.id)).limit(1);
      if (!doc?.loanId) throw notFound('File not found');
      await loadLoan(deps.db, user, doc.loanId);
      const file = await deps.storage.get(doc.storageKey);
      if (!file) throw notFound('File not found');
      reply.header('content-type', doc.contentType);
      reply.header('content-disposition', 'inline');
      reply.header('x-content-type-options', 'nosniff');
      return file.body;
    });
  };
