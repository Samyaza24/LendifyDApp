import { conflict, notFound, type StaffBody } from '@lendify/domain';
import { notifications, staff, writeAudit, type Db } from '@lendify/db';
import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import { endSessionsOf } from '../auth.ts';
import type { Deps } from '../context.ts';
import type { ContactDto, MeDto, StaffDto } from '../dto.ts';

type StaffRow = typeof staff.$inferSelect;

export function mask(channel: 'sms' | 'email', value: string): string {
  if (channel === 'sms') return `${value.slice(0, 4)}•••••${value.slice(-3)}`;
  const [local = '', domain = ''] = value.split('@');
  return `${local.slice(0, 2)}•••@${domain}`;
}

function contactOf(deps: Deps, row: StaffRow, full: boolean): ContactDto {
  const value = deps.crypto.decrypt(row.contactEnc);
  return { channel: row.contactChannel, value: full ? value : mask(row.contactChannel, value) };
}

export function toStaffDto(deps: Deps, row: StaffRow, fullContact = false): StaffDto {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    branchId: row.branchId,
    approvalLimit: row.approvalLimit,
    contact: contactOf(deps, row, fullContact),
    active: row.active,
  };
}

export async function me(deps: Deps, staffId: string): Promise<MeDto> {
  const [row] = await deps.db.select().from(staff).where(eq(staff.id, staffId)).limit(1);
  if (!row) throw notFound();
  const [unread] = await deps.db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.staffId, staffId), isNull(notifications.readAt)));
  const { active: _active, ...dto } = toStaffDto(deps, row);
  return { ...dto, unreadNotifications: unread?.n ?? 0 };
}

/** Full contacts only for administrators; everyone else sees them masked */
export async function listStaff(deps: Deps, fullContacts: boolean): Promise<StaffDto[]> {
  const rows = await deps.db.select().from(staff).orderBy(asc(staff.name));
  return rows.map((r) => toStaffDto(deps, r, fullContacts));
}

export async function staffNames(db: Db, ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (unique.length === 0) return {};
  const rows = await db.select({ id: staff.id, name: staff.name }).from(staff).where(inArray(staff.id, unique));
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}

function staffColumns(deps: Deps, body: StaffBody) {
  return {
    name: body.name,
    role: body.role,
    branchId: body.branchId,
    approvalLimit: body.approvalLimit,
    contactChannel: body.contact.channel,
    contactEnc: deps.crypto.encrypt(body.contact.destination),
    contactLookup: deps.crypto.lookup(body.contact.destination),
    active: body.active,
  };
}

async function contactTaken(db: Db, lookup: string, exceptId?: string) {
  const [row] = await db.select({ id: staff.id }).from(staff).where(eq(staff.contactLookup, lookup)).limit(1);
  return !!row && row.id !== exceptId;
}

export async function createStaff(deps: Deps, actorId: string | null, body: StaffBody): Promise<StaffDto> {
  const values = staffColumns(deps, body);
  if (await contactTaken(deps.db, values.contactLookup)) throw conflict('Another staff member signs in with that contact');
  const now = new Date(deps.clock());
  return deps.db.transaction(async (tx) => {
    const [row] = await tx
      .insert(staff)
      .values({ ...values, createdAt: now })
      .returning();
    await writeAudit(
      tx,
      [{ actorId, action: 'staff.created', entityType: 'staff', entityId: row!.id, data: { role: body.role, branchId: body.branchId } }],
      now,
    );
    return toStaffDto(deps, row!, true);
  });
}

/** Role, branch, limit or deactivation changes end the person's sessions */
export async function updateStaff(deps: Deps, actorId: string, id: string, body: StaffBody): Promise<StaffDto> {
  const values = staffColumns(deps, body);
  if (await contactTaken(deps.db, values.contactLookup, id)) throw conflict('Another staff member signs in with that contact');
  const now = new Date(deps.clock());
  const row = await deps.db.transaction(async (tx) => {
    const [updated] = await tx.update(staff).set(values).where(eq(staff.id, id)).returning();
    if (!updated) throw notFound('Staff member not found');
    await writeAudit(
      tx,
      [
        {
          actorId,
          action: 'staff.updated',
          entityType: 'staff',
          entityId: id,
          data: { role: body.role, branchId: body.branchId, approvalLimit: body.approvalLimit, active: body.active },
        },
      ],
      now,
    );
    return updated;
  });
  await endSessionsOf(deps, id);
  return toStaffDto(deps, row, true);
}
