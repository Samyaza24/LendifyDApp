// Products and clients.

import { clientSchema, notFound, productSchema } from '@lendify/domain';
import { insertProduct, listLoans, listProducts, updateProduct, writeAudit } from '@lendify/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireCan, requireUser } from '../auth.ts';
import type { Deps } from '../context.ts';
import { createClient, getClient, searchClients, updateClient } from '../services/clients.ts';
import { toSummaries } from '../services/loans.ts';

const params = z.object({ id: z.uuid() });

export const catalogRoutes =
  (deps: Deps): FastifyPluginAsyncZod =>
  async (app) => {
    app.get('/products', { schema: { tags: ['products'] } }, async (req) => {
      requireUser(req);
      return listProducts(deps.db);
    });

    app.post('/products', { schema: { tags: ['products'], body: productSchema } }, async (req) => {
      const user = requireCan(req, 'products.manage');
      const now = new Date(deps.clock());
      return deps.db.transaction(async (tx) => {
        const p = await insertProduct(tx, req.body, now);
        await writeAudit(tx, [{ actorId: user.id, action: 'product.created', entityType: 'product', entityId: p.id, data: { ...p } }], now);
        return p;
      });
    });

    app.put('/products/:id', { schema: { tags: ['products'], params, body: productSchema } }, async (req) => {
      const user = requireCan(req, 'products.manage');
      const now = new Date(deps.clock());
      return deps.db.transaction(async (tx) => {
        const p = await updateProduct(tx, req.params.id, req.body, now);
        if (!p) throw notFound('Product not found');
        await writeAudit(tx, [{ actorId: user.id, action: 'product.updated', entityType: 'product', entityId: p.id, data: { ...p } }], now);
        return p;
      });
    });

    app.get(
      '/clients',
      {
        schema: {
          tags: ['clients'],
          querystring: z.object({ q: z.string().max(100).default(''), limit: z.coerce.number().int().min(1).max(100).default(50) }),
        },
      },
      async (req) => searchClients(deps.db, requireUser(req), req.query.q, req.query.limit),
    );

    app.post('/clients', { schema: { tags: ['clients'], body: clientSchema } }, async (req) => {
      const user = requireCan(req, 'clients.manage');
      return createClient(deps, user, req.body);
    });

    app.get('/clients/:id', { schema: { tags: ['clients'], params } }, async (req) => getClient(deps, requireUser(req), req.params.id));

    app.put('/clients/:id', { schema: { tags: ['clients'], params, body: clientSchema } }, async (req) => {
      const user = requireCan(req, 'clients.manage');
      return updateClient(deps, user, req.params.id, req.body);
    });

    app.get('/clients/:id/loans', { schema: { tags: ['clients'], params } }, async (req) => {
      const user = requireUser(req);
      await getClient(deps, user, req.params.id);
      const page = await listLoans(deps.db, { clientId: req.params.id }, { limit: 200 });
      return toSummaries(deps.db, page.items);
    });
  };
