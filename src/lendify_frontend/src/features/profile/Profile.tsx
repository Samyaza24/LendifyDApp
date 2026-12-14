import { BadgeCheck, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ProfileInput, User } from '../../bindings/lendify_backend';
import { useAction, useMe } from '../../api/hooks';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Field, Input, Select } from '../../components/ui/Field';
import { CopyButton, ErrorState, Mono, PageHeader, Progress, Skeleton, Stat } from '../../components/ui/misc';
import { useSession } from '../../lib/auth';
import { peso } from '../../lib/format';
import { call } from '../../lib/result';

const EMPLOYMENT = ['', 'Employed', 'Self-employed', 'Business owner', 'Freelancer', 'Student', 'Unemployed', 'Retired'];

const TIERS = [
  ['Unverified', '₱5,000 · collateral required'],
  ['Verified', '₱15,000'],
  ['1–2 loans repaid', '₱50,000'],
  ['3–4 loans repaid', '₱100,000'],
  ['5–9 loans repaid', '₱250,000'],
  ['10+ loans repaid', '₱500,000'],
];

type FormState = Record<'display_name' | 'full_name' | 'email' | 'phone' | 'employment' | 'monthly_income' | 'bank_account', string>;

function fromUser(u?: User): FormState {
  return {
    display_name: u && !u.display_name.startsWith('User ') ? u.display_name : '',
    full_name: u?.full_name ?? '',
    email: u?.email ?? '',
    phone: u?.phone ?? '',
    employment: u?.employment ?? '',
    monthly_income: u?.monthly_income?.toString() ?? '',
    bank_account: u?.bank_account ?? '',
  };
}

export function Profile() {
  const me = useMe();
  const { principal } = useSession();
  const [f, setF] = useState<FormState>(fromUser());
  const [touched, setTouched] = useState(false);
  const user = me.data?.user;

  // Fill the form once the account loads (and after each save)
  useEffect(() => setF(fromUser(user)), [user]);

  const save = useAction((b, input: ProfileInput) => call(b.update_profile(input)), { success: 'Profile saved.' });
  const set = (k: keyof FormState, v: string) => setF((prev) => ({ ...prev, [k]: v }));
  const nameError = !f.display_name.trim() ? 'Enter the name people know you by' : null;
  const emailError = f.email && !/^[^\s@]+@[^\s@]+$/.test(f.email.trim()) ? 'Enter a valid email' : null;
  const phoneError = f.phone && (f.phone.trim().length < 10 || f.phone.trim().length > 20) ? 'Use 10 to 20 characters, e.g. 09171234567' : null;

  if (me.error) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  const d = me.data;

  return (
    <div className="space-y-6">
      <PageHeader title="Profile" description="What you share here helps lenders decide. Only your name and track record are shown to them." />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardHeader title="Your details" />
          <CardBody>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setTouched(true);
                if (nameError || emailError || phoneError) return;
                const opt = (s: string) => s.trim() || undefined;
                save.mutate({
                  display_name: f.display_name.trim(),
                  full_name: opt(f.full_name),
                  email: opt(f.email),
                  phone: opt(f.phone),
                  employment: opt(f.employment),
                  monthly_income: /^\d+$/.test(f.monthly_income) ? BigInt(f.monthly_income) : undefined,
                  bank_account: opt(f.bank_account),
                });
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Display name" error={touched ? nameError : null} hint="Shown to the people you deal with">
                  {(p) => <Input {...p} value={f.display_name} onChange={(e) => set('display_name', e.target.value)} maxLength={100} autoComplete="nickname" />}
                </Field>
                <Field label="Full legal name" optional hint="Shown on agreements">
                  {(p) => <Input {...p} value={f.full_name} onChange={(e) => set('full_name', e.target.value)} maxLength={100} autoComplete="name" />}
                </Field>
                <Field label="Email" optional error={touched ? emailError : null}>
                  {(p) => <Input {...p} type="email" value={f.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" />}
                </Field>
                <Field label="Mobile number" optional error={touched ? phoneError : null}>
                  {(p) => <Input {...p} type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" placeholder="09171234567" />}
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
                <Field label="Monthly income" optional>
                  {(p) => <Input {...p} prefix="₱" inputMode="numeric" value={f.monthly_income} onChange={(e) => set('monthly_income', e.target.value.replace(/[^\d]/g, ''))} />}
                </Field>
              </div>
              <Field label="Bank or e-wallet account" optional hint="Where lenders can send money. Kept private: only you can see it here.">
                {(p) => <Input {...p} value={f.bank_account} onChange={(e) => set('bank_account', e.target.value)} maxLength={200} placeholder="e.g. GCash 0917 123 4567" />}
              </Field>
              <div className="flex justify-end">
                <Button type="submit" loading={save.isPending}>
                  Save profile
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Account" />
            <CardBody className="space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-muted">Your ID</p>
                  <CopyButton text={principal.toText()} />
                </div>
                <Mono className="mt-1 block bg-transparent px-0">{principal.toText()}</Mono>
              </div>
              {!d ? (
                <Skeleton className="h-20" />
              ) : (
                <>
                  {user?.verified ? (
                    <Badge tone="ok">
                      <BadgeCheck className="size-3.5" /> Identity verified
                    </Badge>
                  ) : (
                    <p className="flex gap-2 rounded-lg bg-info-soft p-3 text-xs text-info">
                      <ShieldAlert className="size-4 shrink-0" />
                      Not verified yet. The administrator verifies identities outside the app; until then loans need collateral and are capped at ₱5,000.
                    </p>
                  )}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted">Credit score</span>
                      <span className="font-semibold tabular-nums">{user?.credit_score ?? 500} / 1000</span>
                    </div>
                    <Progress value={(user?.credit_score ?? 500) / 10} label="Credit score" />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <Stat label="Loans repaid" value={d.stats.completed_as_borrower} />
                    <Stat label="Borrowing limit" value={peso(d.limit.max)} />
                  </div>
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
              <p className="py-2 text-xs text-muted">The limit counts everything you have open: pending requests and unpaid loans.</p>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
