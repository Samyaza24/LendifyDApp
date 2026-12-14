// The one thing the viewer can do next on this loan, shown at the top of the page.

import type { LoanDetailDto } from '@lendify/api/dto';
import type { LoanStatus } from '@lendify/domain';
import { Check, Clock, FileSignature, Info, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAction } from '../../../api/hooks';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { Mono } from '../../../components/ui/misc';
import { api } from '../../../lib/api';
import { cx } from '../../../lib/cx';
import { formatDate, formatDateTime, percent, peso } from '../../../lib/format';
import { COLLATERAL_KIND } from '../../../lib/labels';

type Dialog = 'accept' | 'decline' | 'cancel' | null;

function Panel({ tone, icon, title, children }: { tone: 'accent' | 'warn' | 'info'; icon: ReactNode; title: string; children: ReactNode }) {
  const tones = { accent: 'border-accent/40 bg-accent-soft', warn: 'border-warn/40 bg-warn-soft', info: 'border-info/30 bg-info-soft' };
  return (
    <section className={cx('rounded-xl border p-5', tones[tone])}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{title}</h2>
          <div className="mt-1 space-y-3 text-sm">{children}</div>
        </div>
      </div>
    </section>
  );
}

function SignatureLine({ label, at }: { label: string; at: number | null }) {
  return (
    <div className="flex items-center gap-2">
      {at ? <Check className="size-4 text-ok" /> : <Clock className="size-4 text-muted" />}
      <span className={at ? '' : 'text-muted'}>
        {label} {at ? `signed ${formatDateTime(at)}` : 'has not signed yet'}
      </span>
    </div>
  );
}

export function ActionPanel({ detail }: { detail: LoanDetailDto }) {
  const { loan, viewer, amounts } = detail;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [agreed, setAgreed] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const close = () => setDialog(null);
  const url = `/loans/${loan.id}`;

  const accept = useAction(() => api.post(`${url}/accept`), { success: 'Accepted. Both of you now sign the agreement.', onSuccess: close });
  const decline = useAction((reason: string) => api.post(`${url}/decline`, { reason }), { success: 'Request declined.', onSuccess: close });
  const cancel = useAction(() => api.post(`${url}/cancel`), { success: 'Request withdrawn.', onSuccess: close });
  const sign = useAction(() => api.post<{ status: LoanStatus }>(`${url}/sign`, { termsHash: loan.termsHash }), {
    success: (r) => (r.status === 'active' ? 'Signed. The loan is now active.' : 'Signed. Waiting for the other party.'),
  });

  const isLender = viewer === 'lender';
  const isBorrower = viewer === 'borrower';
  const mySignature = isBorrower ? loan.borrowerSignedAt : isLender ? loan.lenderSignedAt : null;
  const dueIfAccepted = openedAt + loan.durationDays * 86_400_000;
  const name = (p: LoanDetailDto['borrower']) => p.legalName ?? p.displayName;

  let panel: ReactNode = null;
  if (loan.status === 'pending' && isLender) {
    panel = (
      <Panel
        tone="accent"
        icon={<Info className="size-5 text-accent" />}
        title={`${detail.borrower.displayName} is asking you for ${peso(loan.amount)}`}
      >
        <p>Check their record below. If you accept, the {loan.durationDays}-day term starts today and you both sign the agreement next.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setDialog('accept')} icon={<Check className="size-4" />}>
            Accept request
          </Button>
          <Button variant="secondary" onClick={() => setDialog('decline')} icon={<X className="size-4" />}>
            Decline
          </Button>
        </div>
      </Panel>
    );
  } else if (loan.status === 'pending' && isBorrower) {
    panel = (
      <Panel tone="info" icon={<Clock className="size-5 text-info" />} title={`Waiting for ${detail.lender.displayName} to respond`}>
        <p>Requests expire after 30 days without an answer.</p>
        <Button variant="secondary" size="sm" onClick={() => setDialog('cancel')}>
          Withdraw request
        </Button>
      </Panel>
    );
  } else if (loan.status === 'funded' && (isBorrower || isLender)) {
    panel = (
      <Panel
        tone="warn"
        icon={<FileSignature className="size-5 text-warn" />}
        title={mySignature ? 'Waiting for the other signature' : 'Review and sign the agreement'}
      >
        <div className="rounded-lg border border-line bg-surface p-4">
          <p className="font-medium text-fg">
            {name(detail.borrower)} borrows {peso(loan.amount)} from {name(detail.lender)}.
          </p>
          <ul className="mt-2 space-y-1 text-muted">
            <li>
              Interest {percent(loan.rateBp)} a year: {peso(amounts.interest)} over {loan.durationDays} days
            </li>
            <li>
              Total of {peso(amounts.principal + amounts.interest)} due by {loan.dueAt ? formatDate(loan.dueAt) : '—'}
            </li>
            <li>Late payments add the loan rate + 5% a year, per full day overdue</li>
            {loan.collateral && (
              <li>
                Collateral: {COLLATERAL_KIND[loan.collateral.kind]}, {loan.collateral.description} ({peso(loan.collateral.value)}),
                claimable 7 days after the due date
              </li>
            )}
          </ul>
          <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
            Terms fingerprint <Mono>{loan.termsHash?.slice(0, 16)}…</Mono>
            <a href={`/api${url}/agreement.pdf`} target="_blank" rel="noreferrer" className="text-info hover:underline">
              Read the full agreement (PDF)
            </a>
          </p>
        </div>
        <div className="space-y-1">
          <SignatureLine label="Borrower" at={loan.borrowerSignedAt} />
          <SignatureLine label="Lender" at={loan.lenderSignedAt} />
        </div>
        {!mySignature && (
          <>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-0.5 size-4 accent-[var(--accent)]"
              />
              <span>I have read these terms and agree to them.</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => sign.mutate(undefined)}
                disabled={!agreed}
                loading={sign.isPending}
                icon={<FileSignature className="size-4" />}
              >
                Sign agreement
              </Button>
              <Button variant="ghost" onClick={() => setDialog(isBorrower ? 'cancel' : 'decline')}>
                {isBorrower ? 'Withdraw' : 'Back out'}
              </Button>
            </div>
          </>
        )}
      </Panel>
    );
  }

  return (
    <>
      {panel}
      <ConfirmDialog
        open={dialog === 'accept'}
        onClose={close}
        title="Accept this request?"
        body={
          <p>
            The term starts now, so {peso(amounts.principal + amounts.interest)} will be due on {formatDate(dueIfAccepted)}. Send the money
            to the borrower outside the app once you have both signed.
          </p>
        }
        confirmLabel="Accept"
        loading={accept.isPending}
        onConfirm={() => accept.mutate(undefined)}
      />
      <ConfirmDialog
        open={dialog === 'decline'}
        onClose={close}
        title={loan.status === 'funded' ? 'Back out of this agreement?' : 'Decline this request?'}
        body="The borrower is told, and any collateral is released."
        reason={{ label: 'Reason for the borrower', placeholder: 'e.g. I cannot lend this amount right now' }}
        confirmLabel="Decline"
        danger
        loading={decline.isPending}
        onConfirm={(r) => decline.mutate(r)}
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onClose={close}
        title="Withdraw this request?"
        body="The lender is told. You can send a new request later."
        confirmLabel="Withdraw"
        danger
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate(undefined)}
      />
    </>
  );
}
