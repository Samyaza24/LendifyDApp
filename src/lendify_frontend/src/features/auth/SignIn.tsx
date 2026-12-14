import { FileSignature, Fingerprint, ReceiptText, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Logo } from '../../components/layout/Logo';
import { Button } from '../../components/ui/Button';
import { useAuth } from '../../lib/auth';
import { DEV_LOGIN_ENABLED, DEV_USERS } from '../../lib/devIdentity';

const points = [
  { icon: FileSignature, title: 'Clear agreements', body: 'Amount, interest and due date are fixed when the lender accepts, and both of you sign the same terms.' },
  { icon: ReceiptText, title: 'A shared repayment record', body: 'Log each payment you make; your lender confirms it. Both of you see the same balance.' },
  { icon: ShieldCheck, title: 'Private by default', body: 'Only you and the person you are dealing with can see a loan.' },
];

export function SignIn({ notice }: { notice?: string }) {
  const { signIn, signInAsDevUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Logo />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-3xl font-semibold tracking-tight">Lend and borrow with people you know</h1>
          <p className="mt-3 text-muted">Lendify keeps the agreement and the repayment record. The money moves however you like: bank transfer, GCash or cash.</p>

          {notice && <p className="mt-6 rounded-lg bg-info-soft px-4 py-3 text-sm text-info">{notice}</p>}
          {error && (
            <p role="alert" className="mt-6 rounded-lg bg-bad-soft px-4 py-3 text-sm text-bad">
              {error}
            </p>
          )}

          <Button
            size="lg"
            className="mt-8 w-full"
            loading={busy}
            icon={<Fingerprint className="size-5" />}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await signIn();
              } catch {
                setError('Sign-in did not complete. Close any Internet Identity window and try again.');
              } finally {
                setBusy(false);
              }
            }}
          >
            Sign in with Internet Identity
          </Button>
          <p className="mt-3 text-center text-xs text-muted">No password. Your passkey stays on your device.</p>

          {import.meta.env.DEV && DEV_LOGIN_ENABLED && (
            <div className="mt-8 rounded-xl border border-dashed border-warn/50 bg-warn-soft p-4">
              <p className="text-sm font-medium text-warn">Local development</p>
              <p className="mt-1 text-xs text-muted">Sign in as a test user. Each tab can be a different person. Not available in production builds.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {DEV_USERS.map((name) => (
                  <Button key={name} size="sm" variant="secondary" onClick={() => void signInAsDevUser(name)}>
                    {name}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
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
