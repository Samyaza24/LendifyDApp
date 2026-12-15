// Loan products, fees and application checks.

import { invalid } from './errors.ts';
import { formatPeso, mulDiv } from './money.ts';
import type { Centavos, Collateral, Fee, LoanTerms, Product } from './types.ts';

export function feeAmount(fee: Fee, principal: Centavos): Centavos {
  switch (fee.kind) {
    case 'percent':
      return mulDiv(principal, fee.bp, 10_000);
    case 'fixed':
      return fee.amount;
    case 'per_bracket':
      return Math.ceil(principal / fee.per) * fee.amount;
  }
}

export function fees(terms: Pick<LoanTerms, 'fees' | 'principal'>): { name: string; amount: Centavos }[] {
  return terms.fees.map((f) => ({ name: f.name, amount: feeAmount(f, terms.principal) }));
}

export function termsFrom(product: Product, principal: Centavos, installments: number): LoanTerms {
  return {
    productId: product.id,
    productName: product.name,
    kind: product.kind,
    method: product.method,
    frequency: product.frequency,
    ratePerMonthBp: product.ratePerMonthBp,
    principal,
    installments,
    fees: structuredClone(product.fees),
    penalty: { ...product.penalty },
    payoffRule: product.payoffRule,
    maxLtvBp: product.maxLtvBp,
  };
}

export interface ApplicationInput {
  principal: Centavos;
  installments: number;
  collateral: Pick<Collateral, 'kind' | 'description' | 'documentRef'> | null;
  coMakerIds: string[];
}

/** @throws DomainError `invalid` when the application doesn't fit the product */
export function checkAgainstProduct(product: Product, input: ApplicationInput): void {
  if (!product.active) throw invalid(`${product.name} is no longer offered`);
  if (input.principal < product.minPrincipal || input.principal > product.maxPrincipal) {
    throw invalid(`${product.name} lends ${formatPeso(product.minPrincipal)} to ${formatPeso(product.maxPrincipal)}`);
  }
  if (input.installments < product.minInstallments || input.installments > product.maxInstallments) {
    throw invalid(`${product.name} allows ${product.minInstallments} to ${product.maxInstallments} installments`);
  }
  if (product.requiresCollateral && !input.collateral) throw invalid(`${product.name} needs collateral`);
  if (input.coMakerIds.length < product.coMakersRequired) {
    throw invalid(`${product.name} needs ${product.coMakersRequired} co-maker${product.coMakersRequired === 1 ? '' : 's'}`);
  }
  if (new Set(input.coMakerIds).size !== input.coMakerIds.length) throw invalid('The same co-maker is listed twice');
  const totalFees = fees({ fees: product.fees, principal: input.principal }).reduce((a, f) => a + f.amount, 0);
  if (totalFees >= input.principal) throw invalid('Fees would take the whole loan amount');
}

/** Maximum principal for the collateral value; null when the product has no LTV limit */
export function maxForCollateral(maxLtvBp: number | null, appraisedValue: Centavos): Centavos | null {
  return maxLtvBp === null ? null : mulDiv(appraisedValue, maxLtvBp, 10_000);
}
