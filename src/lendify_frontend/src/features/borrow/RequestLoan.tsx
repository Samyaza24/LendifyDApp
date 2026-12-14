import { Principal } from '@icp-sdk/core/principal';
import { AlertTriangle, ArrowLeft, ArrowRight, BadgeCheck, Check, Loader2, Send } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { CollateralKind, type LoanRequestInput } from '../../bindings/lendify_backend';
import { useAction, useMe, usePublicProfile } from '../../api/hooks';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody } from '../../components/ui/Card';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { Avatar, PageHeader } from '../../components/ui/misc';
import { useSession } from '../../lib/auth';
import { cx } from '../../lib/cx';
import { interest } from '../../lib/finance';
import { formatDate, percent, peso, shortPrincipal } from '../../lib/format';
import { COLLATERAL_KIND } from '../../lib/labels';
import { call } from '../../lib/result';

const MIN = 100;
const MAX = 10_000_000;
const DURATIONS = [15, 30, 60, 90, 180];

type Form = {
  lender: string;
  amount: string;
  rate: string;
  days: string;
  purpose: string;
  secured: boolean;
  kind: CollateralKind;
  description: string;
  value: string;
};

const initial: Form = { lender: '', amount: '', rate: '10', days: '30', purpose: '', secured: true, kind: CollateralKind.Vehicle, description: '', value: '' };

function parsePrincipal(text: string): Principal | null {
  try {
    return text.trim() ? Principal.fromText(text.trim()) : null;
  } catch {
    return null;
  }
}

const toInt = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);

function Steps({ step }: { step: number }) {
  const labels = ['Lender', 'Terms', 'Review'];
  return (
    <ol className="mb-6 flex items-center gap-2 text-sm">
      {labels.map((label, i) => (
        <li key={label} className="flex flex-1 items-center gap-2">
          <span
            className={cx(
              'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
              i < step ? 'bg-accent text-accent-fg' : i === step ? 'border-2 border-accent text-accent' : 'border border-line text-muted',
            )}
          >
            {i < step ? <Check className="size-4" /> : i + 1}
          </span>
          <span className={cx('hidden sm:inline', i === step ? 'font-medium' : 'text-muted')}>{label}</span>
          {i < labels.length - 1 && <span className={cx('h-px flex-1', i < step ? 'bg-accent' : 'bg-line')} />}
        </li>
      ))}
    </ol>
  );
}

function Row({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-4 py-1.5 text-sm', strong && 'border-t border-line pt-3 font-semibold')}>
      <span className={strong ? '' : 'text-muted'}>{label}</span>
      <span className="text-right tabular-nums">{value}</span>
    </div>
  );
}

export function RequestLoan() {
  const navigate = useNavigate();
  const { principal } = useSession();
  const me = useMe().data;
  const [step, setStep] = useState(0);
  const [f, setF] = useState<Form>(initial);
  const [touched, setTouched] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((prev) => ({ ...prev, [k]: v }));

  const lender = parsePrincipal(f.lender);
  const lenderError = !f.lender.trim()
    ? 'Enter the lender’s ID'
    : !lender
      ? 'That is not a valid principal ID'
      : lender.toText() === principal.toText()
        ? 'You cannot borrow from yourself'
        : null;
  const profile = usePublicProfile(lender && !lenderError ? lender.toText() : null);

  const limit = me?.limit;
  const mustSecure = limit?.requires_collateral ?? true;
  const secured = mustSecure || f.secured;
  const amount = toInt(f.amount);
  const days = toInt(f.days);
  const rateBp = Math.round(Number(f.rate) * 100);
  const collateralValue = toInt(f.value);

  const errors = {
    amount: Number.isNaN(amount) || amount < MIN || amount > MAX
      ? `Enter a whole amount from ${peso(MIN)} to ${peso(MAX)}`
      : limit && BigInt(amount) > limit.available
        ? `Your available limit is ${peso(limit.available)}`
        : null,
    rate: f.rate.trim() === '' || Number.isNaN(rateBp) || rateBp < 0 || rateBp > 10_000 ? 'Enter a rate from 0% to 100%' : null,
    days: Number.isNaN(days) || days < 1 || days > 3650 ? 'Enter 1 to 3,650 days' : null,
    description: secured && !f.description.trim() ? 'Describe the collateral, e.g. “2019 Honda Click 125”' : null,
    value: secured && (Number.isNaN(collateralValue) || collateralValue <= 0) ? 'Enter its estimated value' : null,
  };
  const termsValid = Object.values(errors).every((e) => e === null) && !limit?.blocked;

  const interestDue = !errors.amount && !errors.rate && !errors.days ? interest(BigInt(amount), rateBp, days) : null;
  const dueIfAcceptedToday = !errors.days ? BigInt(Date.now() + days * 86_400_000) * 1_000_000n : null;

  const send = useAction(
    async (backend, input: LoanRequestInput) => call(backend.request_loan(input)),
    { success: 'Request sent. The lender has been notified.', onSuccess: (id) => navigate(`/loans/${id}`) },
  );

  const submit = () =>
    send.mutate({
      lender: lender!,
      amount: BigInt(amount),
      rate_bp: rateBp,
      duration_days: days,
      purpose: f.purpose.trim(),
      collateral: secured ? { kind: f.kind, description: f.description.trim(), value: BigInt(collateralValue) } : undefined,
    });

  const show = (e: string | null) => (touched ? e : null);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Request a loan" description="Your request goes privately to one lender. Nothing is binding until you both sign." />
      <Steps step={step} />

      {limit?.blocked && (
        <div role="alert" className="mb-4 flex gap-3 rounded-xl bg-bad-soft p-4 text-sm text-bad">
          <AlertTriangle className="size-4 shrink-0" /> You have a defaulted loan, so you cannot request new loans.
        </div>
      )}

      {step === 0 && (
        <Card>
          <CardBody className="space-y-5 py-6">
            <Field label="Lender’s ID" hint="Ask your lender to copy it from their Lendify home or profile page." error={show(lenderError)}>
              {(p) => (
                <Input {...p} value={f.lender} onChange={(e) => set('lender', e.target.value)} placeholder="xxxxx-xxxxx-xxxxx-…-cai" className="font-mono" autoComplete="off" spellCheck={false} />
              )}
            </Field>

            {profile.isFetching && (
              <p className="flex items-center gap-2 text-sm text-muted">
                <Loader2 className="size-4 animate-spin" /> Looking up this lender…
              </p>
            )}
            {profile.data && (
              <div className="flex items-center gap-3 rounded-lg border border-line p-3">
                <Avatar name={profile.data.display_name} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate font-medium">
                    {profile.data.full_name ?? profile.data.display_name}
                    {profile.data.verified && <BadgeCheck className="size-4 text-accent" aria-label="Verified" />}
                  </p>
                  <p className="text-xs text-muted">
                    {profile.data.member_since ? `Member since ${formatDate(profile.data.member_since)}` : 'Not on Lendify yet: they will see your request when they sign in.'}
                  </p>
                </div>
                {profile.data.stats.active_as_lender > 0 && <Badge tone="info">{profile.data.stats.active_as_lender} active loans</Badge>}
              </div>
            )}

            <div className="flex justify-end">
              <Button
                onClick={() => {
                  setTouched(true);
                  if (!lenderError) {
                    setTouched(false);
                    setStep(1);
                  }
                }}
              >
                Continue <ArrowRight className="size-4" />
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {step === 1 && (
        <div className="grid gap-6 md:grid-cols-[1fr_16rem]">
          <Card>
            <CardBody className="space-y-5 py-6">
              <Field label="Amount" error={show(errors.amount)} hint={limit && `Up to ${peso(limit.available)} available`}>
                {(p) => <Input {...p} prefix="₱" inputMode="numeric" value={f.amount} onChange={(e) => set('amount', e.target.value.replace(/[^\d]/g, ''))} placeholder="5,000" />}
              </Field>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Interest per year" error={show(errors.rate)}>
                  {(p) => (
                    <div className="relative">
                      <Input {...p} inputMode="decimal" value={f.rate} onChange={(e) => set('rate', e.target.value.replace(/[^\d.]/g, ''))} className="pr-8" />
                      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">%</span>
                    </div>
                  )}
                </Field>
                <Field label="Term in days" error={show(errors.days)}>
                  {(p) => <Input {...p} inputMode="numeric" value={f.days} onChange={(e) => set('days', e.target.value.replace(/[^\d]/g, ''))} />}
                </Field>
              </div>
              <div className="-mt-3 flex flex-wrap gap-2">
                {DURATIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => set('days', String(d))}
                    className={cx('rounded-full border px-3 py-1 text-xs', f.days === String(d) ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg')}
                  >
                    {d} days
                  </button>
                ))}
              </div>

              <Field label="What is it for?" optional>
                {(p) => <Textarea {...p} value={f.purpose} onChange={(e) => set('purpose', e.target.value)} maxLength={500} placeholder="e.g. Store inventory for the holidays" />}
              </Field>

              <fieldset className="space-y-4 rounded-lg border border-line p-4">
                <legend className="px-1 text-sm font-medium">Collateral</legend>
                {mustSecure ? (
                  <p className="text-xs text-muted">Required until the administrator verifies your identity.</p>
                ) : (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={f.secured} onChange={(e) => set('secured', e.target.checked)} className="size-4 accent-[var(--accent)]" />
                    Offer collateral
                  </label>
                )}
                {secured && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <Field label="Type">
                        {(p) => (
                          <Select {...p} value={f.kind} onChange={(e) => set('kind', e.target.value as CollateralKind)}>
                            {Object.values(CollateralKind).map((k) => (
                              <option key={k} value={k}>
                                {COLLATERAL_KIND[k]}
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                      <Field label="Estimated value" error={show(errors.value)}>
                        {(p) => <Input {...p} prefix="₱" inputMode="numeric" value={f.value} onChange={(e) => set('value', e.target.value.replace(/[^\d]/g, ''))} />}
                      </Field>
                    </div>
                    <Field label="Description" error={show(errors.description)}>
                      {(p) => <Input {...p} value={f.description} onChange={(e) => set('description', e.target.value)} maxLength={200} placeholder="2019 Honda Click 125, OR/CR available" />}
                    </Field>
                    <p className="text-xs text-muted">Lendify records the collateral; it does not hold it. The lender may claim it 7 days after a missed due date.</p>
                  </>
                )}
              </fieldset>
            </CardBody>
          </Card>

          <Card className="h-fit md:sticky md:top-20">
            <CardBody>
              <p className="mb-2 text-sm font-medium">Cost if accepted today</p>
              <Row label="Principal" value={errors.amount ? '—' : peso(amount)} />
              <Row label={`Interest (${errors.rate ? '—' : percent(rateBp)})`} value={interestDue === null ? '—' : peso(interestDue)} />
              <Row label="You repay" value={interestDue === null ? '—' : peso(BigInt(amount) + interestDue)} strong />
              <Row label="Due" value={dueIfAcceptedToday ? formatDate(dueIfAcceptedToday) : '—'} />
              <p className="mt-3 text-xs text-muted">Late payments add the loan rate + 5% a year, per day overdue.</p>
            </CardBody>
          </Card>

          <div className="flex justify-between md:col-span-2">
            <Button variant="ghost" onClick={() => setStep(0)}>
              <ArrowLeft className="size-4" /> Back
            </Button>
            <Button
              onClick={() => {
                setTouched(true);
                if (termsValid) setStep(2);
              }}
            >
              Review <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {step === 2 && interestDue !== null && (
        <Card>
          <CardBody className="space-y-1 py-6">
            <Row label="Lender" value={profile.data?.full_name ?? profile.data?.display_name ?? shortPrincipal(f.lender)} />
            <Row label="Amount" value={peso(amount)} />
            <Row label="Interest" value={`${percent(rateBp)} a year · ${peso(interestDue)}`} />
            <Row label="Term" value={`${days} days`} />
            {f.purpose.trim() && <Row label="Purpose" value={f.purpose.trim()} />}
            <Row label="Collateral" value={secured ? `${COLLATERAL_KIND[f.kind]} · ${peso(collateralValue)}` : 'None'} />
            <Row label="Total to repay" value={peso(BigInt(amount) + interestDue)} strong />
            <p className="pt-3 text-xs text-muted">
              The term starts when the lender accepts. You will both review and sign the final agreement before the loan is active. You can withdraw the request until then.
            </p>
            <div className="flex justify-between pt-4">
              <Button variant="ghost" onClick={() => setStep(1)}>
                <ArrowLeft className="size-4" /> Edit
              </Button>
              <Button onClick={submit} loading={send.isPending} icon={<Send className="size-4" />}>
                Send request
              </Button>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
