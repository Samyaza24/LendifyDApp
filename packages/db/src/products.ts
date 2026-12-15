// Product rows ↔ domain products.

import type { Product } from '@lendify/domain';
import { asc, eq } from 'drizzle-orm';
import type { Db } from './client.ts';
import { products } from './schema.ts';

type ProductRow = typeof products.$inferSelect;
export type ProductInput = Omit<Product, 'id'>;

export function toProduct(r: ProductRow): Product {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    method: r.method,
    frequency: r.frequency,
    ratePerMonthBp: r.ratePerMonthBp,
    minPrincipal: r.minPrincipal,
    maxPrincipal: r.maxPrincipal,
    minInstallments: r.minInstallments,
    maxInstallments: r.maxInstallments,
    fees: r.fees,
    penalty: { rateBp: r.penaltyRateBp, graceDays: r.penaltyGraceDays, capBp: r.penaltyCapBp },
    payoffRule: r.payoffRule,
    requiresCollateral: r.requiresCollateral,
    maxLtvBp: r.maxLtvBp,
    coMakersRequired: r.coMakersRequired,
    active: r.active,
  };
}

function productColumns(p: ProductInput) {
  const { penalty, ...rest } = p;
  return { ...rest, penaltyRateBp: penalty.rateBp, penaltyGraceDays: penalty.graceDays, penaltyCapBp: penalty.capBp };
}

export async function findProduct(db: Db, id: string): Promise<Product | null> {
  const [row] = await db.select().from(products).where(eq(products.id, id)).limit(1);
  return row ? toProduct(row) : null;
}

export async function listProducts(db: Db): Promise<Product[]> {
  return (await db.select().from(products).orderBy(asc(products.name))).map(toProduct);
}

export async function insertProduct(tx: Db, p: ProductInput, now: Date): Promise<Product> {
  const [row] = await tx
    .insert(products)
    .values({ ...productColumns(p), createdAt: now, updatedAt: now })
    .returning();
  return toProduct(row!);
}

export async function updateProduct(tx: Db, id: string, p: ProductInput, now: Date): Promise<Product | null> {
  const [row] = await tx
    .update(products)
    .set({ ...productColumns(p), updatedAt: now })
    .where(eq(products.id, id))
    .returning();
  return row ? toProduct(row) : null;
}
