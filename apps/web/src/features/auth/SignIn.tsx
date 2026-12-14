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
    title: 'Clear agreements',
    body: 'Amount, interest and due date are fixed when the lender accepts, and both of you sign the same terms.',
  },
  {
    icon: ReceiptText,
    title: 'A shared repayment record',
    body: 'Log each payment you make; your lender confirms it. Both of you see the same balance.',
  },
  {
    icon: ShieldCheck,
    title: 'Private by default',
    body: 'Only you and the person you are dealing with can see a loan. Your contact details are encrypted.',
  },
];

type Step = 'contact' | 'code' | 'signup';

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
  const [name, setName] = useState('');
  const [accepted, setAccepted] = useState(false);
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
      const outcome = await verify(contact(), code);
      if (outcome === 'signup_required') setStep('signup');
      else finish();
    });

  const createAccount = () =>
    run(async () => {
      await verify(contact(), code, { displayName: name.trim(), acceptTerms: true });
      finish();
    });

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Logo />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          {step === 'contact' && (
            <>
              <h1 className="text-3xl font-semibold tracking-tight">Lend and borrow with people you know</h1>
              <p className="mt-3 text-muted">
                Lendify keeps the agreement and the repayment record. The money moves however you like: bank transfer, GCash or cash.
              </p>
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
          {step === 'signup' && (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">Welcome to Lendify</h1>
              <p className="mt-2 text-muted">Tell us your name to finish creating your account.</p>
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
              <p className="text-center text-xs text-muted">No password. New here? The same code creates your account.</p>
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

          {step === 'signup' && (
            <form
              className="mt-8 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void createAccount();
              }}
            >
              <Field label="Your name" hint="Shown to the people you lend to or borrow from">
                {(p) => (
                  <Input
                    {...p}
                    autoComplete="name"
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoFocus
                    required
                  />
                )}
              </Field>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                  className="mt-0.5 size-4 accent-[var(--accent)]"
                />
                <span>
                  I agree to the{' '}
                  <Link to="/terms" target="_blank" className="text-accent underline">
                    terms
                  </Link>{' '}
                  and the{' '}
                  <Link to="/privacy" target="_blank" className="text-accent underline">
                    privacy notice
                  </Link>
                  , including how Lendify keeps my contact details.
                </span>
              </label>
              <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!name.trim() || !accepted}>
                Create my account
              </Button>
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
