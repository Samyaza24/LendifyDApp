// Staff permissions.

import { forbidden } from './errors.ts';
import type { Actor, StaffRole } from './types.ts';

export const PERMISSIONS = {
  'clients.manage': ['admin', 'manager', 'officer'],
  'loan.prepare': ['admin', 'manager', 'officer'],
  'loan.approve': ['admin', 'manager'],
  'loan.cancel': ['admin', 'manager', 'officer'],
  'loan.documents': ['admin', 'manager', 'officer', 'cashier'],
  'loan.sign': ['admin', 'manager', 'officer'],
  'loan.release': ['admin', 'manager', 'cashier'],
  'loan.restructure': ['admin', 'manager'],
  'loan.write_off': ['admin', 'manager'],
  'collateral.appraise': ['admin', 'manager', 'officer'],
  'collateral.foreclose': ['admin', 'manager'],
  'payment.post': ['admin', 'manager', 'cashier', 'collector'],
  'payment.remit': ['admin', 'manager', 'cashier'],
  'payment.reverse': ['admin', 'manager'],
  'collections.work': ['admin', 'manager', 'officer', 'collector'],
  'collections.assign': ['admin', 'manager'],
  'reports.view': ['admin', 'manager'],
  'products.manage': ['admin'],
  'staff.manage': ['admin'],
  'audit.view': ['admin'],
} as const satisfies Record<string, readonly StaffRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: StaffRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly StaffRole[]).includes(role);
}

/** @throws DomainError `forbidden` */
export function requirePermission(actor: Pick<Actor, 'role'>, permission: Permission): void {
  if (!can(actor.role, permission)) throw forbidden('Your role does not allow this');
}
