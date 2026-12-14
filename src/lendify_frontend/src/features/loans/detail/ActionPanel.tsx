// The one thing the viewer can do next on this loan, shown at the top of the page.

import { Check, Clock, FileSignature, Info, X } from 'lucide-react';
import { useState } from 'react';
import { LoanStatus, Viewer, type LoanDetail } from '../../../bindings/lendify_backend';
import { useAction } from '../../../api/hooks';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { Mono } from '../../../components/ui/misc';
import { cx } from '../../../lib/cx';
import { formatDate, formatDateTime, percent, peso } from '../../../lib/format';
import { COLLATERAL_KIND } from '../../../lib/labels';
import { call } from '../../../lib/result';

type Dialog = 'accept' | 'decline' | 'cancel' | null;

function Panel({ tone, icon, title, children }: { tone: 'accent' | 'warn' | 'info'; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  const tones = {
    accent: 'border-accent/40 bg-accent-soft',
    warn: 'border-warn/40 bg-warn-soft',
    info: 'border-info/30 bg-info-soft',
  };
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

function SignatureLine({ label, at }: { label: string; at?: bigint }) {
  return (
    <div className="flex items-center gap-2">
      {at ? <Check className="size-4 text-ok" /> : <Clock className="size-4 text-muted" />}
      <span className={at ? '' : 'text-muted'}>
        {label} {at ? `signed ${formatDateTime(at)}` : 'has not signed yet'}
      </span>
    </div>
  );
}

export function ActionPanel({ detail }: { detail: LoanDetail }) {
  const { loan, viewer, amounts } = detail;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [agreed, setAgreed] = useState(false);
  const close = () => setDialog(null);
  const id = loan.id;

  const accept = useAction((b) => call(b.accept_loan(id)), { success: 'Accepted. Both of you now sign the agreement.', onSuccess: close });
  const decline = useAction((b, reason: string) => call(b.decline_loan(id, reason)), { success: 'Request declined.', onSuccess: close });
  const cancel = useAction((b) => call(b.cancel_loan(id)), { success: 'Request withdrawn.', onSuccess: close });
  const sign = useAction((b) => call(b.sign_loan(id, loan.terms_hash ?? '')), {
    success: (s) => (s === LoanStatus.Active ? 'Signed. The loan is now active.' : 'Signed. Waiting for the other party.'),
  });

  const isLender = viewer === Viewer.Lender;
  const isBorrower = viewer === Viewer.Borrower;
  const mySignature = isBorrower ? loan.borrower_signed_at : isLender ? loan.lender_signed_at : undefined;
  const dueIfAccepted = BigInt(Date.now() + loan.duration_days * 86_400_000) * 1_000_000n;

  let panel: React.ReactNode = null;

  if (loan.status === LoanStatus.Pending && isLender) {
    panel = (
      <Panel tone="accent" icon={<Info className="size-5 text-accent" />} title={`${detail.borrower.display_name} is asking you for ${peso(loan.amount)}`}>
        <p>Check their record below. If you accept, the {loan.duration_days}-day term starts today and you both sign the agreement next.</p>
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
  } else if (loan.status === LoanStatus.Pending && isBorrower) {
    panel = (
      <Panel tone="info" icon={<Clock className="size-5 text-info" />} title={`Waiting for ${detail.lender.display_name} to respond`}>
        <p>Requests expire after 30 days without an answer.</p>
        <Button variant="secondary" size="sm" onClick={() => setDialog('cancel')}>
          Withdraw request
        </Button>
      </Panel>
    );
  } else if (loan.status === LoanStatus.Funded && (isBorrower || isLender)) {
    panel = (
      <Panel tone="warn" icon={<FileSignature className="size-5 text-warn" />} title={mySignature ? 'Waiting for the other signature' : 'Review and sign the agreement'}>
        <div className="rounded-lg border border-line bg-surface p-4">
          <p className="font-medium text-fg">
            {detail.borrower.full_name ?? detail.borrower.display_name} borrows {peso(loan.amount)} from {detail.lender.full_name ?? detail.lender.display_name}.
          </p>
          <ul className="mt-2 space-y-1 text-muted">
            <li>
              Interest {percent(loan.rate_bp)} a year: {peso(amounts.interest)} over {loan.duration_days} days
            </li>
            <li>
              Total of {peso(amounts.principal + amounts.interest)} due by {loan.due_date ? formatDate(loan.due_date) : '—'}
            </li>
            <li>Late payments add the loan rate + 5% a year, per full day overdue</li>
            {loan.collateral && (
              <li>
                Collateral: {COLLATERAL_KIND[loan.collateral.kind]}, {loan.collateral.description} ({peso(loan.collateral.value)}), claimable 7 days after the due date
              </li>
            )}
          </ul>
          <p className="mt-3 text-xs text-muted">
            Terms fingerprint <Mono>{loan.terms_hash?.slice(0, 16)}…</Mono>
          </p>
        </div>
        <div className="space-y-1">
          <SignatureLine label="Borrower" at={loan.borrower_signed_at} />
          <SignatureLine label="Lender" at={loan.lender_signed_at} />
        </div>
        {!mySignature && (
          <>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
              <span>I have read these terms and agree to them.</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => sign.mutate(undefined)} disabled={!agreed} loading={sign.isPending} icon={<FileSignature className="size-4" />}>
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
            The term starts now, so {peso(amounts.principal + amounts.interest)} will be due on {formatDate(dueIfAccepted)}. Send the money to the borrower outside the app once you have both signed.
          </p>
        }
        confirmLabel="Accept"
        loading={accept.isPending}
        onConfirm={() => accept.mutate(undefined)}
      />
      <ConfirmDialog
        open={dialog === 'decline'}
        onClose={close}
        title={loan.status === LoanStatus.Funded ? 'Back out of this agreement?' : 'Decline this request?'}
        body="The borrower is notified, and any collateral is released."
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
        body="The lender is notified. You can send a new request later."
        confirmLabel="Withdraw"
        danger
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate(undefined)}
      />
    </>
  );
}
