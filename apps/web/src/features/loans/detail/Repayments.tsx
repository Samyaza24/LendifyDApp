import { ExternalLink, Fingerprint, ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { RepaymentStatus, Viewer, type Loan, type Repayment } from '../../../bindings/lendify_backend';
import { useAction } from '../../../api/hooks';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader } from '../../../components/ui/Card';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { EmptyState, Mono } from '../../../components/ui/misc';
import { formatDateTime, peso } from '../../../lib/format';
import { REPAYMENT_STATUS } from '../../../lib/labels';
import { call } from '../../../lib/result';

type Pending = { kind: 'confirm' | 'reject' | 'dispute'; r: Repayment } | null;

/** Only plain https links are shown as links */
function safeUrl(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export function Repayments({ loan, viewer, open }: { loan: Loan; viewer: Viewer; open: boolean }) {
  const [pending, setPending] = useState<Pending>(null);
  const close = () => setPending(null);
  const id = loan.id;

  const confirm = useAction((b, a: { index: number; note: string }) => call(b.confirm_repayment(id, a.index, a.note)), {
    success: 'Payment confirmed.',
    onSuccess: close,
  });
  const reject = useAction((b, a: { index: number; note: string }) => call(b.reject_repayment(id, a.index, a.note)), { success: 'Payment rejected.', onSuccess: close });
  const dispute = useAction((b, a: { index: number; note: string }) => call(b.dispute_repayment(id, a.index, a.note)), {
    success: 'Payment marked as questioned.',
    onSuccess: close,
  });

  const items = [...loan.repayments].reverse();
  const canRespond = viewer === Viewer.Lender && open;

  return (
    <Card>
      <CardHeader title="Payments" description={viewer === Viewer.Lender ? 'Confirm each payment once it has reached you.' : 'Your lender confirms each payment you log.'} />
      {items.length === 0 ? (
        <EmptyState icon={<ReceiptText className="size-5" />} title="No payments logged yet" />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((r) => {
            const s = REPAYMENT_STATUS[r.status];
            const unsettled = r.status === RepaymentStatus.Pending || r.status === RepaymentStatus.Disputed;
            const link = safeUrl(r.evidence_url);
            return (
              <li key={r.index} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold tabular-nums">{peso(r.amount)}</p>
                    <p className="text-xs text-muted">
                      {r.method} · {formatDateTime(r.submitted_at)}
                    </p>
                  </div>
                  <Badge tone={s.tone}>{s.label}</Badge>
                </div>
                {r.note && <p className="text-sm">{r.note}</p>}
                {(link || r.evidence_fingerprint) && (
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {link && (
                      <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-info hover:underline">
                        <ExternalLink className="size-3.5" /> Receipt link
                      </a>
                    )}
                    {r.evidence_fingerprint && (
                      <span className="inline-flex items-center gap-1 text-muted" title="SHA-256 of the receipt file. Ask the borrower for the file and compare.">
                        <Fingerprint className="size-3.5" /> <Mono>{r.evidence_fingerprint.slice(0, 12)}…</Mono>
                      </span>
                    )}
                  </div>
                )}
                {r.response_note && <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm text-muted">Lender: {r.response_note}</p>}
                {canRespond && unsettled && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button size="sm" onClick={() => setPending({ kind: 'confirm', r })}>
                      Confirm received
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setPending({ kind: 'reject', r })}>
                      Reject
                    </Button>
                    {r.status === RepaymentStatus.Pending && (
                      <Button size="sm" variant="ghost" onClick={() => setPending({ kind: 'dispute', r })}>
                        Question it
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={pending?.kind === 'confirm'}
        onClose={close}
        title={`Confirm ${pending ? peso(pending.r.amount) : ''}?`}
        body="Only confirm once the money has reached you. This cannot be undone."
        reason={{ label: 'Note', placeholder: 'e.g. Received in BPI, thanks' }}
        confirmLabel="Confirm payment"
        loading={confirm.isPending}
        onConfirm={(note) => pending && confirm.mutate({ index: pending.r.index, note })}
      />
      <ConfirmDialog
        open={pending?.kind === 'reject'}
        onClose={close}
        title="Reject this payment?"
        body="It will not count toward the balance. The borrower is told why."
        reason={{ label: 'Reason', placeholder: 'e.g. Nothing arrived in my account', required: true }}
        confirmLabel="Reject payment"
        danger
        loading={reject.isPending}
        onConfirm={(note) => pending && reject.mutate({ index: pending.r.index, note })}
      />
      <ConfirmDialog
        open={pending?.kind === 'dispute'}
        onClose={close}
        title="Question this payment?"
        body="Use this while you check with the borrower. You can still confirm or reject it later."
        reason={{ label: 'What needs checking?', placeholder: 'e.g. The amount on the receipt does not match', required: true }}
        confirmLabel="Question payment"
        loading={dispute.isPending}
        onConfirm={(note) => pending && dispute.mutate({ index: pending.r.index, note })}
      />
    </Card>
  );
}
