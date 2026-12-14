import type { MeDto, PrivateProfileDto } from '@lendify/api/dto';
import { HANDLE_PATTERN, type ProfileBody } from '@lendify/domain';
import { BadgeCheck, Download, ShieldAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAction, useMe, usePrivateProfile } from '../../api/hooks';
import { InviteCard } from '../../components/InviteCard';
import { Badge } from '../../components/ui/Badge';
import { Button, buttonClass } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { Field, Input, Select } from '../../components/ui/Field';
import { ErrorState, PageHeader, Progress, Skeleton, Stat } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDate, parsePeso, peso } from '../../lib/format';

const EMPLOYMENT = ['', 'Employed', 'Self-employed', 'Business owner', 'Freelancer', 'Student', 'Unemployed', 'Retired'];

const TIERS = [
  ['Unverified', '₱5,000 · collateral required'],
  ['Verified', '₱15,000'],
  ['Repaid 1–2 lenders', '₱50,000'],
  ['Repaid 3–4 lenders', '₱100,000'],
  ['Repaid 5–9 lenders', '₱250,000'],
  ['Repaid 10+ lenders', '₱500,000'],
];

type FormState = Record<'displayName' | 'handle' | 'legalName' | 'employment' | 'monthlyIncome' | 'bankAccount', string>;

function fromData(me: MeDto, priv: PrivateProfileDto): FormState {
  return {
    displayName: me.displayName,
    handle: me.handle ?? '',
    legalName: me.legalName ?? '',
    employment: priv.employment ?? '',
    monthlyIncome: priv.monthlyIncome ? (priv.monthlyIncome / 100).toString() : '',
    bankAccount: priv.bankAccount ?? '',
  };
}

/** Mounted once both parts of the profile have loaded, so it starts from saved values */
function DetailsForm({ me, priv }: { me: MeDto; priv: PrivateProfileDto }) {
  const [f, setF] = useState<FormState>(() => fromData(me, priv));
  const [touched, setTouched] = useState(false);
  const save = useAction((body: ProfileBody) => api.put<MeDto>('/me/profile', body), { success: 'Profile saved.' });
  const set = (k: keyof FormState, v: string) => setF((prev) => ({ ...prev, [k]: v }));

  const handle = f.handle.trim().toLowerCase().replace(/^@/, '');
  const errors = {
    displayName: !f.displayName.trim() ? 'Enter the name people know you by' : null,
    handle: !HANDLE_PATTERN.test(handle) ? 'Use 3 to 30 lowercase letters, numbers or underscores' : null,
    monthlyIncome: f.monthlyIncome && parsePeso(f.monthlyIncome) === null ? 'Enter an amount like 25,000' : null,
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (Object.values(errors).some(Boolean)) return;
        const opt = (s: string) => s.trim() || undefined;
        save.mutate({
          displayName: f.displayName.trim(),
          handle,
          legalName: opt(f.legalName),
          employment: opt(f.employment),
          monthlyIncome: f.monthlyIncome ? (parsePeso(f.monthlyIncome) ?? undefined) : undefined,
          bankAccount: opt(f.bankAccount),
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Display name" error={touched ? errors.displayName : null} hint="Shown to the people you deal with">
          {(p) => (
            <Input
              {...p}
              value={f.displayName}
              onChange={(e) => set('displayName', e.target.value)}
              maxLength={100}
              autoComplete="nickname"
            />
          )}
        </Field>
        <Field label="Handle" error={touched ? errors.handle : null} hint="Your invite link uses it">
          {(p) => (
            <Input
              {...p}
              prefix="@"
              value={f.handle}
              onChange={(e) => set('handle', e.target.value.toLowerCase())}
              maxLength={30}
              spellCheck={false}
            />
          )}
        </Field>
        <Field label="Full legal name" optional hint="Shown on agreements">
          {(p) => (
            <Input {...p} value={f.legalName} onChange={(e) => set('legalName', e.target.value)} maxLength={100} autoComplete="name" />
          )}
        </Field>
        <Field label="Employment" optional>
          {(p) => (
            <Select {...p} value={f.employment} onChange={(e) => set('employment', e.target.value)}>
              {EMPLOYMENT.map((o) => (
                <option key={o} value={o}>
                  {o || 'Prefer not to say'}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Monthly income" optional error={touched ? errors.monthlyIncome : null}>
          {(p) => (
            <Input
              {...p}
              prefix="₱"
              inputMode="decimal"
              value={f.monthlyIncome}
              onChange={(e) => set('monthlyIncome', e.target.value.replace(/[^\d.,]/g, ''))}
            />
          )}
        </Field>
        <Field label="Bank or e-wallet account" optional hint="Private: only you see it">
          {(p) => (
            <Input
              {...p}
              value={f.bankAccount}
              onChange={(e) => set('bankAccount', e.target.value)}
              maxLength={200}
              placeholder="GCash 0917 123 4567"
            />
          )}
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" loading={save.isPending}>
          Save profile
        </Button>
      </div>
    </form>
  );
}

export function Profile() {
  const me = useMe();
  const priv = usePrivateProfile();
  const { signOut } = useAuth();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const remove = useAction(() => api.del('/me'), { onSuccess: () => void signOut('Your account and personal details were deleted.') });

  if (me.error) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  if (priv.error) return <ErrorState error={priv.error} onRetry={() => priv.refetch()} />;
  const m = me.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile"
        description="What you share here helps lenders decide. Only your name and track record are shown to them."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Your details" />
            <CardBody>{m && priv.data ? <DetailsForm key={m.id} me={m} priv={priv.data} /> : <Skeleton className="h-64" />}</CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Your data"
              description="Under the Data Privacy Act you can take a copy of your data or delete your account."
            />
            <CardBody className="flex flex-wrap gap-2">
              <a href="/api/me/export" download className={buttonClass('secondary', 'md')}>
                <Download className="size-4" /> Download my data
              </a>
              <Button
                variant="ghost"
                className="text-bad hover:text-bad"
                onClick={() => setConfirmDelete(true)}
                icon={<Trash2 className="size-4" />}
              >
                Delete my account
              </Button>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Account" />
            <CardBody className="space-y-4">
              {!m ? (
                <Skeleton className="h-28" />
              ) : (
                <>
                  <div className="text-sm">
                    <p className="text-xs font-medium text-muted">Signs in with</p>
                    <p className="mt-0.5">{m.contact.masked}</p>
                  </div>
                  {m.verified ? (
                    <Badge tone="ok">
                      <BadgeCheck className="size-3.5" /> Verified until {m.verifiedUntil ? formatDate(m.verifiedUntil) : '—'}
                    </Badge>
                  ) : (
                    <p className="flex gap-2 rounded-lg bg-info-soft p-3 text-xs text-info">
                      <ShieldAlert className="size-4 shrink-0" />
                      Not verified yet. A Lendify staff member checks your ID; until then loans need collateral and are capped at ₱5,000.
                    </p>
                  )}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted">Credit score</span>
                      <span className="font-semibold tabular-nums">{m.creditScore} / 1000</span>
                    </div>
                    <Progress value={m.creditScore / 10} label="Credit score" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <Stat label="Loans repaid" value={m.record.completedAsBorrower} />
                    <Stat label="Borrowing limit" value={peso(m.limit.max)} />
                  </div>
                  {m.handle && <InviteCard handle={m.handle} />}
                </>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="How limits grow" />
            <CardBody className="py-2">
              <dl className="divide-y divide-line text-sm">
                {TIERS.map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-2">
                    <dt className="text-muted">{k}</dt>
                    <dd className="text-right">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="py-2 text-xs text-muted">
                Counts verified lenders you fully repaid a loan of ₱1,000 or more. The limit covers everything you have open.
              </p>
            </CardBody>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete your account?"
        body={
          <p>
            Your contact details, private details and notifications are erased and you are signed out. Loans you took part in stay on record
            under the name “Deleted user”, because the other person relies on them. You cannot delete your account while a loan is still
            open.
          </p>
        }
        confirmLabel="Delete my account"
        danger
        loading={remove.isPending}
        onConfirm={() => remove.mutate(undefined)}
      />
    </div>
  );
}
