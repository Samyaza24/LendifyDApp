import type { ContactBody } from '@lendify/domain';
import { ArrowLeft, FileSignature, Mail, MessageSquareText, ReceiptText, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Logo } from '../../components/layout/Logo';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Field';
import { errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { cx } from '../../lib/cx';

const points = [
  {
    icon: FileSignature,
    title: 'From application to release',
    body: 'Loan products, credit review, approval limits, Truth in Lending disclosure and signing in one workflow.',
  },
  {
    icon: ReceiptText,
    title: 'Payments and collections',
    body: 'Receipts, field remittances, days past due, reminders and the collections queue, always up to date.',
  },
  {
    icon: ShieldCheck,
    title: 'Tamper-evident records',
    body: 'Every change is chained in the audit log and anchored on a public blockchain. Client data is encrypted.',
  },
];

type Step = 'contact' | 'code';

/** "09171234567" or "+63 917 123 4567" -> "+639171234567" */
function normalisePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('63')) return `+${digits}`;
  if (digits.startsWith('0')) return `+63${digits.slice(1)}`;
  return `+63${digits}`;
}

export function SignIn({ notice, returnTo }: { notice?: string; returnTo: string }) {
  const { requestCode, verify } = useAuth();
  const navigate = useNavigate();
  const [channel, setChannel] = useState<ContactBody['channel']>('sms');
  const [destination, setDestination] = useState('');
  const [code, setCode] = useState('');

  const [step, setStep] = useState<Step>('contact');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const contact = (): ContactBody =>
    channel === 'sms' ? { channel, destination: normalisePhone(destination) } : { channel, destination: destination.trim().toLowerCase() };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const finish = () => navigate(returnTo === '/' ? '/' : returnTo, { replace: true });

  const sendCode = () =>
    run(async () => {
      await requestCode(contact());
      setCode('');
      setStep('code');
    });

  const checkCode = () =>
    run(async () => {
      await verify(contact(), code);
      finish();
    });

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Logo />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          {step === 'contact' && (
            <>
              <h1 className="text-3xl font-semibold tracking-tight">Staff sign-in</h1>
              <p className="mt-3 text-muted">Use the mobile number or email your administrator registered for you.</p>
            </>
          )}
          {step === 'code' && (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Enter your code</h1>
              <p className="mt-2 text-muted">
                We sent a 6-digit code to <span className="font-medium text-fg">{contact().destination}</span>. It expires in 10 minutes.
              </p>
            </>
          )}

          {notice && step === 'contact' && <p className="mt-6 rounded-lg bg-info-soft px-4 py-3 text-sm text-info">{notice}</p>}
          {error && (
            <p role="alert" className="mt-6 rounded-lg bg-bad-soft px-4 py-3 text-sm text-bad">
              {error}
            </p>
          )}

          {step === 'contact' && (
            <form
              className="mt-8 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void sendCode();
              }}
            >
              <div role="tablist" aria-label="Sign in with" className="grid grid-cols-2 rounded-lg border border-line bg-surface p-1">
                {(
                  [
                    ['sms', 'Mobile number', MessageSquareText],
                    ['email', 'Email', Mail],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={channel === value}
                    onClick={() => {
                      setChannel(value);
                      setDestination('');
                    }}
                    className={cx(
                      'flex items-center justify-center gap-2 rounded-md py-2 text-sm font-medium',
                      channel === value ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
                    )}
                  >
                    <Icon className="size-4" /> {label}
                  </button>
                ))}
              </div>
              <Field label={channel === 'sms' ? 'Mobile number' : 'Email address'}>
                {(p) =>
                  channel === 'sms' ? (
                    <Input
                      {...p}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={destination}
                      onChange={(e) => setDestination(e.target.value)}
                      placeholder="0917 123 4567"
                      required
                    />
                  ) : (
                    <Input
                      {...p}
                      type="email"
                      autoComplete="email"
                      value={destination}
                      onChange={(e) => setDestination(e.target.value)}
                      placeholder="you@example.com"
                      required
                    />
                  )
                }
              </Field>
              <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!destination.trim()}>
                Send me a code
              </Button>
              <p className="text-center text-xs text-muted">No password. Codes are sent only to registered staff.</p>
            </form>
          )}

          {step === 'code' && (
            <form
              className="mt-8 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void checkCode();
              }}
            >
              <Field label="6-digit code">
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    className="text-center font-mono text-lg tracking-[0.5em]"
                    autoFocus
                  />
                )}
              </Field>
              <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.length !== 6}>
                Continue
              </Button>
              <div className="flex justify-between text-sm">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-muted hover:text-fg"
                  onClick={() => setStep('contact')}
                >
                  <ArrowLeft className="size-4" /> Change {channel === 'sms' ? 'number' : 'email'}
                </button>
                <button
                  type="button"
                  className="text-accent hover:underline disabled:opacity-50"
                  disabled={busy}
                  onClick={() => void sendCode()}
                >
                  Send a new code
                </button>
              </div>
            </form>
          )}
        </div>
        <p className="text-xs text-muted">
          <Link to="/privacy" className="hover:text-fg">
            Privacy
          </Link>{' '}
          ·{' '}
          <Link to="/terms" className="hover:text-fg">
            Terms
          </Link>
        </p>
      </div>

      <div className="hidden flex-col justify-center gap-8 border-l border-line bg-surface px-12 lg:flex">
        {points.map((p) => (
          <div key={p.title} className="flex max-w-md gap-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <p.icon className="size-5" />
            </div>
            <div>
              <p className="font-medium">{p.title}</p>
              <p className="mt-1 text-sm text-muted">{p.body}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
