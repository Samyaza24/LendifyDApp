// Test builders (not exported from the package).

import { createHash } from 'node:crypto';
import { DomainError } from './errors.ts';
import {
  apply,
  appraiseCollateral,
  approve,
  markSigned,
  newApplication,
  prepareDocuments,
  release,
  submit,
  type NewApplication,
} from './lifecycle.ts';
import type { Actor, CivilDate, Loan, Product } from './types.ts';

export const OFFICER: Actor = { id: 'staff-officer', role: 'officer', approvalLimit: null };
export const MANAGER: Actor = { id: 'staff-manager', role: 'manager', approvalLimit: 50_000_00 };
export const ADMIN: Actor = { id: 'staff-admin', role: 'admin', approvalLimit: null };
export const CASHIER: Actor = { id: 'staff-cashier', role: 'cashier', approvalLimit: null };
export const COLLECTOR: Actor = { id: 'staff-collector', role: 'collector', approvalLimit: null };

export const RELEASE: CivilDate = '2026-01-05';
export const NOW = Date.UTC(2026, 0, 5, 2);

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export const SALARY: Product = {
  id: 'prod-salary',
  name: 'Salary Loan',
  kind: 'personal',
  method: 'flat',
  frequency: 'monthly',
  ratePerMonthBp: 300,
  minPrincipal: 5_000_00,
  maxPrincipal: 100_000_00,
  minInstallments: 3,
  maxInstallments: 12,
  fees: [{ name: 'Processing fee', kind: 'percent', bp: 300 }],
  penalty: { rateBp: 500, graceDays: 3, capBp: 3_000 },
  payoffRule: 'full_interest',
  requiresCollateral: false,
  maxLtvBp: null,
  coMakersRequired: 0,
  active: true,
};

export const WEEKLY: Product = {
  ...SALARY,
  id: 'prod-weekly',
  name: 'Negosyo Weekly',
  kind: 'microfinance',
  frequency: 'weekly',
  ratePerMonthBp: 250,
  minPrincipal: 3_000_00,
  maxPrincipal: 50_000_00,
  minInstallments: 12,
  maxInstallments: 52,
  coMakersRequired: 1,
};

export const SECURED: Product = {
  ...SALARY,
  id: 'prod-secured',
  name: 'Vehicle Loan',
  kind: 'secured',
  method: 'diminishing',
  ratePerMonthBp: 200,
  maxPrincipal: 1_000_000_00,
  maxInstallments: 36,
  payoffRule: 'waive_future_interest',
  requiresCollateral: true,
  maxLtvBp: 7_000,
};

export function application(overrides: Partial<NewApplication> = {}): NewApplication {
  return {
    clientId: 'client-1',
    branchId: 'branch-1',
    principal: 10_000_00,
    installments: 6,
    purpose: 'Tuition',
    collateral: null,
    coMakerIds: [],
    restructureOf: null,
    ...overrides,
  };
}

/** Run a rule in place */
export function run<T>(loan: Loan, rule: (l: Loan) => T): T {
  const out = apply(loan, rule);
  Object.assign(loan, out.loan);
  return out.result;
}

/** The DomainError kind a call throws, or undefined */
export function kindOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.kind;
    throw e;
  }
  return undefined;
}

export function approved(product: Product = SALARY, input: Partial<NewApplication> = {}): Loan {
  const loan = newApplication('loan-1', application(input), product, OFFICER, NOW);
  if (loan.collateral) run(loan, (l) => appraiseCollateral(l, OFFICER, l.terms.principal * 2, NOW));
  run(loan, (l) => submit(l, OFFICER, 'Payslips checked', NOW));
  run(loan, (l) => approve(l, MANAGER, NOW));
  return loan;
}

/** Approved, signed and released on RELEASE */
export function released(product: Product = SALARY, input: Partial<NewApplication> = {}): Loan {
  const loan = approved(product, input);
  run(loan, (l) => prepareDocuments(l, OFFICER, RELEASE, RELEASE, sha256, NOW));
  run(loan, (l) => markSigned(l, OFFICER, l.termsHash!, NOW));
  run(loan, (l) => release(l, CASHIER, { method: 'cash', reference: '' }, RELEASE, NOW));
  return loan;
}
