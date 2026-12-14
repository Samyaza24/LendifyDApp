import type { PublicProfileDto } from '@lendify/api/dto';
import { COLLATERAL_KINDS, MAX_LOAN, MIN_LOAN, type CollateralKind, type LoanRequestBody } from '@lendify/domain';
import { AlertTriangle, ArrowLeft, ArrowRight, BadgeCheck, Check, Loader2, Send } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAction, useMe, usePublicProfile } from '../../api/hooks';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody } from '../../components/ui/Card';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { Avatar, PageHeader } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import { interest } from '../../lib/finance';
import { formatDate, parsePeso, percent, peso } from '../../lib/format';
import { COLLATERAL_KIND } from '../../lib/labels';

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

const toInt = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
const cleanHandle = (s: string) =>
  s
    .trim()
    .replace(/^@/, '')
    .replace(/^.*\/u\//, '')
    .toLowerCase();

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
  const [params] = useSearchParams();
  const me = useMe().data;
  const invited = params.get('lender');
  const [step, setStep] = useState(invited ? 1 : 0);
  const [f, setF] = useState<Form>({
    lender: invited ?? '',
    amount: '',
    rate: '10',
    days: '30',
    purpose: '',
    secured: true,
    kind: 'vehicle',
    description: '',
    value: '',
  });
  const [touched, setTouched] = useState(false);
  // "If accepted today" previews count from when the page opened
  const [openedAt] = useState(() => Date.now());
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((prev) => ({ ...prev, [k]: v }));

  const handle = cleanHandle(f.lender);
  const profile = usePublicProfile(handle.length >= 3 ? handle : null);
  const lenderError = !handle
    ? 'Enter the lender’s handle or paste their invite link'
    : handle === me?.handle
      ? 'You cannot borrow from yourself'
      : profile.isError
        ? 'Nobody on Lendify uses that handle'
        : null;

  const limit = me?.limit;
  const mustSecure = limit?.requiresCollateral ?? true;
  const secured = mustSecure || f.secured;
  const amount = parsePeso(f.amount);
  const days = toInt(f.days);
  const rateBp = Math.round(Number(f.rate) * 100);
  const collateralValue = parsePeso(f.value);

  const errors = {
    amount:
      amount === null || amount < MIN_LOAN || amount > MAX_LOAN
        ? `Enter an amount from ${peso(MIN_LOAN)} to ${peso(MAX_LOAN)}`
        : limit && amount > limit.available
          ? `Your available limit is ${peso(limit.available)}`
          : null,
    rate: f.rate.trim() === '' || Number.isNaN(rateBp) || rateBp < 0 || rateBp > 10_000 ? 'Enter a rate from 0% to 100%' : null,
    days: Number.isNaN(days) || days < 1 || days > 3650 ? 'Enter 1 to 3,650 days' : null,
    description: secured && !f.description.trim() ? 'Describe the collateral, e.g. “2019 Honda Click 125”' : null,
    value: secured && (collateralValue === null || collateralValue <= 0) ? 'Enter its estimated value' : null,
  };
  const termsValid = Object.values(errors).every((e) => e === null) && !limit?.blocked;
  const interestDue = amount !== null && !errors.amount && !errors.rate && !errors.days ? interest(amount, rateBp, days) : null;
  const dueIfAcceptedToday = !errors.days ? openedAt + days * 86_400_000 : null;

  const send = useAction((body: LoanRequestBody) => api.post<{ id: string }>('/loans', body), {
    success: 'Request sent. The lender has been notified.',
    onSuccess: ({ id }) => navigate(`/loans/${id}`),
  });

  const submit = () =>
    send.mutate({
      lenderHandle: handle,
      amount: amount!,
      rateBp,
      durationDays: days,
      purpose: f.purpose.trim(),
      collateral: secured ? { kind: f.kind, description: f.description.trim(), value: collateralValue! } : null,
    });

  const show = (e: string | null) => (touched ? e : null);
  const lenderName = profile.data ? (profile.data.legalName ?? profile.data.displayName) : `@${handle}`;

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
            <Field label="Lender" hint="Their @handle, or the invite link they shared with you." error={show(lenderError)}>
              {(p) => (
                <Input
                  {...p}
                  value={f.lender}
                  onChange={(e) => set('lender', e.target.value)}
                  placeholder="@maria_santos"
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </Field>
            {profile.isFetching && (
              <p className="flex items-center gap-2 text-sm text-muted">
                <Loader2 className="size-4 animate-spin" /> Looking up this lender…
              </p>
            )}
            {profile.data && <LenderCard p={profile.data} />}
            <div className="flex justify-end">
              <Button
                onClick={() => {
                  setTouched(true);
                  if (!lenderError && profile.data) {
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
              {profile.data && <LenderCard p={profile.data} compact onChange={() => setStep(0)} />}
              <Field label="Amount" error={show(errors.amount)} hint={limit && `Up to ${peso(limit.available)} available`}>
                {(p) => (
                  <Input
                    {...p}
                    prefix="₱"
                    inputMode="decimal"
                    value={f.amount}
                    onChange={(e) => set('amount', e.target.value.replace(/[^\d.,]/g, ''))}
                    placeholder="5,000"
                  />
                )}
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Interest per year" error={show(errors.rate)}>
                  {(p) => (
                    <div className="relative">
                      <Input
                        {...p}
                        inputMode="decimal"
                        value={f.rate}
                        onChange={(e) => set('rate', e.target.value.replace(/[^\d.]/g, ''))}
                        className="pr-8"
                      />
                      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">%</span>
                    </div>
                  )}
                </Field>
                <Field label="Term in days" error={show(errors.days)}>
                  {(p) => (
                    <Input {...p} inputMode="numeric" value={f.days} onChange={(e) => set('days', e.target.value.replace(/[^\d]/g, ''))} />
                  )}
                </Field>
              </div>
              <div className="-mt-3 flex flex-wrap gap-2">
                {DURATIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => set('days', String(d))}
                    className={cx(
                      'rounded-full border px-3 py-1 text-xs',
                      f.days === String(d) ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg',
                    )}
                  >
                    {d} days
                  </button>
                ))}
              </div>
              <Field label="What is it for?" optional>
                {(p) => (
                  <Textarea
                    {...p}
                    value={f.purpose}
                    onChange={(e) => set('purpose', e.target.value)}
                    maxLength={500}
                    placeholder="e.g. Store inventory for the holidays"
                  />
                )}
              </Field>
              <fieldset className="space-y-4 rounded-lg border border-line p-4">
                <legend className="px-1 text-sm font-medium">Collateral</legend>
                {mustSecure ? (
                  <p className="text-xs text-muted">Required until an administrator verifies your identity.</p>
                ) : (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={f.secured}
                      onChange={(e) => set('secured', e.target.checked)}
                      className="size-4 accent-[var(--accent)]"
                    />
                    Offer collateral
                  </label>
                )}
                {secured && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <Field label="Type">
                        {(p) => (
                          <Select {...p} value={f.kind} onChange={(e) => set('kind', e.target.value as CollateralKind)}>
                            {COLLATERAL_KINDS.map((k) => (
                              <option key={k} value={k}>
                                {COLLATERAL_KIND[k]}
                              </option>
                            ))}
                          </Select>
                        )}
                      </Field>
                      <Field label="Estimated value" error={show(errors.value)}>
                        {(p) => (
                          <Input
                            {...p}
                            prefix="₱"
                            inputMode="decimal"
                            value={f.value}
                            onChange={(e) => set('value', e.target.value.replace(/[^\d.,]/g, ''))}
                          />
                        )}
                      </Field>
                    </div>
                    <Field label="Description" error={show(errors.description)}>
                      {(p) => (
                        <Input
                          {...p}
                          value={f.description}
                          onChange={(e) => set('description', e.target.value)}
                          maxLength={200}
                          placeholder="2019 Honda Click 125, OR/CR available"
                        />
                      )}
                    </Field>
                    <p className="text-xs text-muted">
                      Lendify records the collateral; it does not hold it. The lender may claim it 7 days after a missed due date.
                    </p>
                  </>
                )}
              </fieldset>
            </CardBody>
          </Card>

          <Card className="h-fit md:sticky md:top-20">
            <CardBody>
              <p className="mb-2 text-sm font-medium">Cost if accepted today</p>
              <Row label="Principal" value={errors.amount || amount === null ? '—' : peso(amount)} />
              <Row label={`Interest (${errors.rate ? '—' : percent(rateBp)})`} value={interestDue === null ? '—' : peso(interestDue)} />
              <Row label="You repay" value={interestDue === null ? '—' : peso(amount! + interestDue)} strong />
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

      {step === 2 && interestDue !== null && amount !== null && (
        <Card>
          <CardBody className="space-y-1 py-6">
            <Row label="Lender" value={lenderName} />
            <Row label="Amount" value={peso(amount)} />
            <Row label="Interest" value={`${percent(rateBp)} a year · ${peso(interestDue)}`} />
            <Row label="Term" value={`${days} days`} />
            {f.purpose.trim() && <Row label="Purpose" value={f.purpose.trim()} />}
            <Row
              label="Collateral"
              value={secured && collateralValue !== null ? `${COLLATERAL_KIND[f.kind]} · ${peso(collateralValue)}` : 'None'}
            />
            <Row label="Total to repay" value={peso(amount + interestDue)} strong />
            <p className="pt-3 text-xs text-muted">
              The term starts when the lender accepts. You will both review and sign the final agreement before the loan is active. You can
              withdraw the request until then.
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

function LenderCard({ p, compact, onChange }: { p: PublicProfileDto; compact?: boolean; onChange?: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line p-3">
      <Avatar name={p.displayName} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate font-medium">
          {p.legalName ?? p.displayName}
          {p.verified && <BadgeCheck className="size-4 text-accent" aria-label="Verified" />}
        </p>
        <p className="text-xs text-muted">
          @{p.handle} · member since {formatDate(p.memberSince)}
        </p>
      </div>
      {compact ? (
        <Button size="sm" variant="ghost" onClick={onChange}>
          Change
        </Button>
      ) : (
        p.record.activeAsLender > 0 && <Badge tone="info">{p.record.activeAsLender} loans funding</Badge>
      )}
    </div>
  );
}
