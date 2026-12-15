import { DEFAULT_WRITE_OFF_DPD, type SettingsBody } from '@lendify/domain';
import { companySettings, writeAudit, type Db } from '@lendify/db';
import { eq } from 'drizzle-orm';
import type { SettingsDto } from '../dto.ts';

const DEFAULTS: SettingsDto = {
  name: 'Lendify',
  address: '',
  secRegistration: '',
  tin: '',
  writeOffDpd: DEFAULT_WRITE_OFF_DPD,
  reminderDaysBefore: 3,
};

export async function getSettings(db: Db): Promise<SettingsDto> {
  const [row] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (!row) return DEFAULTS;
  const { id: _id, updatedAt: _updatedAt, ...dto } = row;
  return dto;
}

export async function putSettings(db: Db, actorId: string, body: SettingsBody, now: Date): Promise<SettingsDto> {
  await db.transaction(async (tx) => {
    await tx
      .insert(companySettings)
      .values({ id: 1, ...body, updatedAt: now })
      .onConflictDoUpdate({ target: companySettings.id, set: { ...body, updatedAt: now } });
    await writeAudit(tx, [{ actorId, action: 'settings.updated', entityType: 'settings', entityId: '1', data: { ...body } }], now);
  });
  return getSettings(db);
}
