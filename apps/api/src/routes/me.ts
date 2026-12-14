import { conflict, notFound, profileSchema } from '@lendify/domain';
import { allLoansOf, notifications, sessions, userPrivate, users, writeAudit } from '@lendify/db';
import { and, desc, eq, ne } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { SESSION_COOKIE, requireUser } from '../auth.ts';
import type { Deps } from '../context.ts';
import type { PrivateProfileDto } from '../dto.ts';
import { toLoanDto } from '../services/loans.ts';
import { findByHandle, me, publicProfile } from '../services/users.ts';

export const meRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    app.get('/me', { schema: { tags: ['me'] } }, async (req) => me(deps, requireUser(req).id));

    app.get(
      '/me/private',
      { schema: { tags: ['me'], summary: 'My private details (decrypted)' } },
      async (req): Promise<PrivateProfileDto> => {
        const user = requireUser(req);
        const [p] = await deps.db.select().from(userPrivate).where(eq(userPrivate.userId, user.id)).limit(1);
        if (!p) throw notFound();
        const income = deps.crypto.decryptOptional(p.monthlyIncomeEnc);
        return {
          contact: { channel: p.contactChannel, value: deps.crypto.decrypt(p.contactEnc) },
          employment: deps.crypto.decryptOptional(p.employmentEnc),
          monthlyIncome: income === null ? null : Number(income),
          bankAccount: deps.crypto.decryptOptional(p.bankAccountEnc),
        };
      },
    );

    app.put('/me/profile', { schema: { tags: ['me'], body: profileSchema } }, async (req) => {
      const user = requireUser(req);
      const body = req.body;
      const [taken] = await deps.db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.handle, body.handle), ne(users.id, user.id)))
        .limit(1);
      if (taken) throw conflict('That handle is taken. Try another.');
      await deps.db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ displayName: body.displayName, handle: body.handle, legalName: body.legalName ?? null })
          .where(eq(users.id, user.id));
        await tx
          .update(userPrivate)
          .set({
            employmentEnc: deps.crypto.encryptOptional(body.employment),
            monthlyIncomeEnc: deps.crypto.encryptOptional(body.monthlyIncome === undefined ? null : String(body.monthlyIncome)),
            bankAccountEnc: deps.crypto.encryptOptional(body.bankAccount),
          })
          .where(eq(userPrivate.userId, user.id));
        // Record that the profile changed, never the personal values themselves
        await writeAudit(
          tx,
          [
            {
              actorId: user.id,
              action: 'user.profile_updated',
              entityType: 'user',
              entityId: user.id,
              data: { fields: Object.keys(body) },
            },
          ],
          new Date(deps.clock()),
        );
      });
      return me(deps, user.id);
    });

    app.get('/users/:handle', { schema: { tags: ['me'], params: z.object({ handle: z.string().max(40) }) } }, async (req) => {
      requireUser(req);
      const found = await findByHandle(deps.db, req.params.handle);
      if (!found) throw notFound('Nobody on Lendify uses that handle');
      return publicProfile(deps.db, found.id, deps.clock());
    });

    // Data Privacy Act: a person can take a copy of everything held about them
    app.get('/me/export', { schema: { tags: ['me'] } }, async (req, reply) => {
      const user = requireUser(req);
      const [profile, [p], myLoans, notes] = await Promise.all([
        me(deps, user.id),
        deps.db.select().from(userPrivate).where(eq(userPrivate.userId, user.id)).limit(1),
        allLoansOf(deps.db, user.id),
        deps.db.select().from(notifications).where(eq(notifications.userId, user.id)).orderBy(desc(notifications.createdAt)),
      ]);
      const data = {
        exportedAt: new Date(deps.clock()).toISOString(),
        profile,
        private: p
          ? {
              contact: deps.crypto.decrypt(p.contactEnc),
              employment: deps.crypto.decryptOptional(p.employmentEnc),
              monthlyIncome: deps.crypto.decryptOptional(p.monthlyIncomeEnc),
              bankAccount: deps.crypto.decryptOptional(p.bankAccountEnc),
              consentVersion: p.consentVersion,
              consentAt: p.consentAt.toISOString(),
            }
          : null,
        loans: myLoans.map(toLoanDto),
        notifications: notes,
      };
      return reply.header('Content-Disposition', 'attachment; filename="lendify-my-data.json"').send(data);
    });

    // Erase personal data. Loan records stay (the other party relies on them) under an anonymous name.
    app.delete('/me', { schema: { tags: ['me'] } }, async (req, reply) => {
      const user = requireUser(req);
      const open = (await allLoansOf(deps.db, user.id)).filter((l) => ['pending', 'funded', 'active', 'overdue'].includes(l.status));
      if (open.length) throw conflict('Close or settle your open loans before deleting your account.');
      await deps.db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ displayName: 'Deleted user', legalName: null, handle: null, deletedAt: new Date(deps.clock()) })
          .where(eq(users.id, user.id));
        await tx.delete(userPrivate).where(eq(userPrivate.userId, user.id));
        await tx.delete(notifications).where(eq(notifications.userId, user.id));
        await tx.delete(sessions).where(eq(sessions.userId, user.id));
        await writeAudit(
          tx,
          [{ actorId: user.id, action: 'user.deleted', entityType: 'user', entityId: user.id, data: {} }],
          new Date(deps.clock()),
        );
      });
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.status(204).send();
    });
  };
