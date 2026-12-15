// Client portal: a client sees only their own loans (as borrower). Read-only.

import { contactSchema, disclose, ledger, notFound, payoffQuote, unpaid, type Loan } from '@lendify/domain';
import { clients, findLoan, listLoans } from '@lendify/db';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { endClientSession, requestCode, requireClient, startClientSession, verifyCode, type SessionClient } from '../auth.ts';
import { todayOf, type Deps } from '../context.ts';
import type { PortalLoanDetailDto, PortalLoanDto, PortalMeDto } from '../dto.ts';
import { eventHash, verifyUrl } from '../services/anchor.ts';
import { fullName } from '../services/clients.ts';
import { renderLoanDocuments, renderReceipt, renderStatement } from '../services/pdf.ts';
import { getSettings } from '../services/settings.ts';

const FIFTEEN_MIN = 15 * 60_000;
const params = z.object({ id: z.uuid() });
const HIDDEN = new Set(['draft']);

function summary(id: string, loanNo: string, loan: Loan, today: string): PortalLoanDto {
  const l = loan.release ? ledger(loan, today) : null;
  return {
    id,
    loanNo,
    status: loan.status,
    productName: loan.terms.productName,
    principal: loan.terms.principal,
    releaseDate: loan.releaseDate,
    outstanding: l?.outstanding ?? 0,
    dueNow: l?.dueNow ?? 0,
    dpd: l?.dpd ?? 0,
    nextDueDate: l?.installments.find((i) => unpaid(i) > 0)?.dueDate ?? null,
  };
}

export const portalRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    /** The client's own loan; anything else is "not found" */
    const ownLoan = async (client: SessionClient, id: string) => {
      const stored = await findLoan(deps.db, id);
      if (!stored || stored.loan.clientId !== client.id || HIDDEN.has(stored.loan.status)) throw notFound('Loan not found');
      return stored;
    };
    const clientRow = async (id: string) => (await deps.db.select().from(clients).where(eq(clients.id, id)).limit(1))[0]!;

    app.post(
      '/portal/auth/code',
      {
        schema: { body: contactSchema, tags: ['portal'] },
        config: {
          rateLimit: {
            hook: 'preHandler',
            max: 5,
            timeWindow: FIFTEEN_MIN,
            keyGenerator: (req) => `portal-code:${deps.crypto.lookup((req.body as { destination?: string })?.destination ?? '')}`,
          },
        },
      },
      async (req, reply) => {
        await requestCode(deps, req.body, 'client');
        return reply.status(204).send();
      },
    );

    app.post(
      '/portal/auth/verify',
      {
        schema: {
          tags: ['portal'],
          body: z.object({
            contact: contactSchema,
            code: z
              .string()
              .trim()
              .regex(/^\d{6}$/, 'Enter the 6-digit code'),
          }),
        },
        config: { rateLimit: { max: 20, timeWindow: FIFTEEN_MIN } },
      },
      async (req, reply) => {
        const clientId = await verifyCode(deps, req.body.contact, req.body.code, 'client');
        await startClientSession(deps, reply, clientId);
        return reply.status(204).send();
      },
    );

    app.post('/portal/auth/logout', { schema: { tags: ['portal'] } }, async (req, reply) => {
      await endClientSession(deps, req, reply);
      return reply.status(204).send();
    });

    app.get('/portal/me', { schema: { tags: ['portal'] } }, async (req): Promise<PortalMeDto> => {
      const c = await clientRow(requireClient(req).id);
      return { id: c.id, name: fullName(c), clientNo: c.clientNo, companyName: (await getSettings(deps.db)).name };
    });

    app.get('/portal/loans', { schema: { tags: ['portal'] } }, async (req): Promise<PortalLoanDto[]> => {
      const client = requireClient(req);
      const page = await listLoans(deps.db, { clientId: client.id }, { limit: 200 });
      const today = todayOf(deps);
      const out: PortalLoanDto[] = [];
      for (const row of page.items) {
        if (HIDDEN.has(row.status)) continue;
        const stored = (await findLoan(deps.db, row.id))!;
        out.push(summary(row.id, row.loanNo, stored.loan, today));
      }
      return out;
    });

    app.get('/portal/loans/:id', { schema: { tags: ['portal'], params } }, async (req): Promise<PortalLoanDetailDto> => {
      const { loan, loanNo } = await ownLoan(requireClient(req), req.params.id);
      const today = todayOf(deps);
      const payments = await Promise.all(
        loan.payments.map(async (p) => ({
          index: p.index,
          date: p.date,
          amount: p.amount,
          method: p.method,
          receiptNo: p.receiptNo,
          status: p.status,
          verifyHash: await eventHash(deps, loan.id, 'loan.payment_posted', p.index),
        })),
      );
      return {
        ...summary(loan.id, loanNo, loan, today),
        today,
        terms: loan.terms,
        ledger: loan.release ? ledger(loan, today) : null,
        disclosure: loan.releaseDate && loan.schedule.length ? disclose(loan.terms, loan.releaseDate, loan.schedule) : null,
        payoff: loan.status === 'active' ? payoffQuote(loan, today) : null,
        payments,
        termsVerifyHash: loan.termsHash ? await eventHash(deps, loan.id, 'loan.documents_prepared') : null,
      };
    });

    const pdf = (reply: { header: (k: string, v: string) => unknown }, name: string, bytes: Uint8Array) => {
      reply.header('content-type', 'application/pdf');
      reply.header('content-disposition', `inline; filename="${name}"`);
      return Buffer.from(bytes);
    };

    app.get('/portal/loans/:id/statement.pdf', { schema: { tags: ['portal'], params } }, async (req, reply) => {
      const client = requireClient(req);
      const { loan, loanNo } = await ownLoan(client, req.params.id);
      if (!loan.release) throw notFound('No statement before release');
      const c = await clientRow(client.id);
      const bytes = await renderStatement({
        settings: await getSettings(deps.db),
        loanNo,
        clientName: fullName(c),
        loan,
        ledger: ledger(loan, todayOf(deps)),
      });
      return pdf(reply, `${loanNo}-statement.pdf`, bytes);
    });

    app.get('/portal/loans/:id/documents.pdf', { schema: { tags: ['portal'], params } }, async (req, reply) => {
      const client = requireClient(req);
      const { loan, loanNo } = await ownLoan(client, req.params.id);
      if (!loan.termsHash || !loan.releaseDate) throw notFound('Documents are not ready');
      const c = await clientRow(client.id);
      const coMakers = await Promise.all(loan.coMakerIds.map(clientRow));
      const bytes = await renderLoanDocuments({
        settings: await getSettings(deps.db),
        loan,
        loanNo,
        client: { name: fullName(c), address: deps.crypto.decryptOptional(c.addressEnc) ?? '' },
        coMakers: coMakers.map((m) => ({ name: fullName(m), address: '' })),
        verifyUrl: verifyUrl(deps, await eventHash(deps, loan.id, 'loan.documents_prepared')),
      });
      return pdf(reply, `${loanNo}-documents.pdf`, bytes);
    });

    app.get(
      '/portal/loans/:id/payments/:index/receipt.pdf',
      { schema: { tags: ['portal'], params: z.object({ id: z.uuid(), index: z.coerce.number().int().min(0) }) } },
      async (req, reply) => {
        const client = requireClient(req);
        const { loan, loanNo } = await ownLoan(client, req.params.id);
        const payment = loan.payments[req.params.index];
        if (!payment) throw notFound('Payment not found');
        const c = await clientRow(client.id);
        const bytes = await renderReceipt({
          settings: await getSettings(deps.db),
          loanNo,
          clientName: fullName(c),
          payment,
          balanceAfter: ledger({ ...loan, payments: loan.payments.filter((p) => p.index <= payment.index) }, payment.date).outstanding,
          postedByName: '',
          verifyUrl: verifyUrl(deps, await eventHash(deps, loan.id, 'loan.payment_posted', payment.index)),
        });
        return pdf(reply, `${payment.receiptNo}.pdf`, bytes);
      },
    );
  };
