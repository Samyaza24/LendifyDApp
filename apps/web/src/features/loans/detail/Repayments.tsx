import type { LoanDto, RepaymentDto } from '@lendify/api/dto';
import type { Viewer } from '@lendify/domain';
import { Fingerprint, Gavel, Paperclip, ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '../../../api/hooks';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader } from '../../../components/ui/Card';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { EmptyState, Mono } from '../../../components/ui/misc';
import { api } from '../../../lib/api';
import { formatDateTime, peso } from '../../../lib/format';
import { REPAYMENT_STATUS } from '../../../lib/labels';

type Pending = { kind: 'confirm' | 'reject' | 'question' | 'contest'; r: RepaymentDto } | null;

function ContestNote({ r }: { r: RepaymentDto }) {
  const c = r.contest;
  if (!c) return null;
  if (c.resolvedAt === null) {
    return (
      <p className="flex gap-2 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
        <Gavel className="mt-0.5 size-4 shrink-0" />
        <span>Contested by the borrower: “{c.reason}”. An administrator will decide.</span>
      </p>
    );
  }
  return (
    <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm text-muted">
      Administrator sided with the {c.outcome}: {c.resolutionNote}
    </p>
  );
}

export function Repayments({ loan, viewer, open }: { loan: LoanDto; viewer: Viewer; open: boolean }) {
  const [pending, setPending] = useState<Pending>(null);
  const close = () => setPending(null);
  const url = (r: RepaymentDto, action: string) => `/loans/${loan.id}/repayments/${r.index}/${action}`;

  const confirm = useAction(({ r, note }: { r: RepaymentDto; note: string }) => api.post(url(r, 'confirm'), { note }), {
    success: 'Payment confirmed.',
    onSuccess: close,
  });
  const reject = useAction(({ r, note }: { r: RepaymentDto; note: string }) => api.post(url(r, 'reject'), { reason: note }), {
    success: 'Payment rejected.',
    onSuccess: close,
  });
  const question = useAction(({ r, note }: { r: RepaymentDto; note: string }) => api.post(url(r, 'question'), { reason: note }), {
    success: 'Your question was sent to the borrower.',
    onSuccess: close,
  });
  const contest = useAction(({ r, note }: { r: RepaymentDto; note: string }) => api.post(url(r, 'contest'), { reason: note }), {
    success: 'Contest sent. An administrator will review it.',
    onSuccess: close,
  });

  const items = [...loan.repayments].reverse();
  const canRespond = viewer === 'lender' && open;

  return (
    <Card>
      <CardHeader
        title="Payments"
        description={viewer === 'lender' ? 'Confirm each payment once it has reached you.' : 'Your lender confirms each payment you log.'}
      />
      {items.length === 0 ? (
        <EmptyState icon={<ReceiptText className="size-5" />} title="No payments logged yet" />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((r) => {
            const s = REPAYMENT_STATUS[r.status];
            const unsettled = r.status === 'pending' || r.status === 'questioned';
            return (
              <li key={r.index} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold tabular-nums">{peso(r.amount)}</p>
                    <p className="text-xs text-muted">
                      {r.method} · {formatDateTime(r.submittedAt)}
                    </p>
                  </div>
                  <Badge tone={s.tone}>{s.label}</Badge>
                </div>
                {r.note && <p className="text-sm">{r.note}</p>}
                {r.hasReceipt && (
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <a
                      href={`/api/loans/${loan.id}/repayments/${r.index}/receipt`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-info hover:underline"
                    >
                      <Paperclip className="size-3.5" /> View receipt
                    </a>
                    {r.receiptSha256 && (
                      <span className="inline-flex items-center gap-1 text-muted" title="SHA-256 of the uploaded file, computed by Lendify">
                        <Fingerprint className="size-3.5" /> <Mono>{r.receiptSha256.slice(0, 12)}…</Mono>
                      </span>
                    )}
                  </div>
                )}
                {r.responseNote && r.status !== 'confirmed' && (
                  <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm text-muted">Lender: {r.responseNote}</p>
                )}
                {r.responseNote && r.status === 'confirmed' && <p className="text-sm text-muted">Lender: {r.responseNote}</p>}
                <ContestNote r={r} />
                {canRespond && unsettled && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button size="sm" onClick={() => setPending({ kind: 'confirm', r })}>
                      Confirm received
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setPending({ kind: 'reject', r })}>
                      Reject
                    </Button>
                    {r.status === 'pending' && (
                      <Button size="sm" variant="ghost" onClick={() => setPending({ kind: 'question', r })}>
                        Ask about it
                      </Button>
                    )}
                  </div>
                )}
                {viewer === 'borrower' && r.status === 'rejected' && !r.contest && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setPending({ kind: 'contest', r })}
                    icon={<Gavel className="size-4" />}
                  >
                    I did pay: contest this
                  </Button>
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
        onConfirm={(note) => pending && confirm.mutate({ r: pending.r, note })}
      />
      <ConfirmDialog
        open={pending?.kind === 'reject'}
        onClose={close}
        title="Reject this payment?"
        body="It will not count toward the balance. The borrower is told why, and can contest it if they did pay."
        reason={{ label: 'Reason', placeholder: 'e.g. Nothing arrived in my account', required: true }}
        confirmLabel="Reject payment"
        danger
        loading={reject.isPending}
        onConfirm={(note) => pending && reject.mutate({ r: pending.r, note })}
      />
      <ConfirmDialog
        open={pending?.kind === 'question'}
        onClose={close}
        title="Ask the borrower about this payment?"
        body="Use this while you check. You can still confirm or reject it later."
        reason={{ label: 'What needs checking?', placeholder: 'e.g. The amount on the receipt does not match', required: true }}
        confirmLabel="Send question"
        loading={question.isPending}
        onConfirm={(note) => pending && question.mutate({ r: pending.r, note })}
      />
      <ConfirmDialog
        open={pending?.kind === 'contest'}
        onClose={close}
        title="Contest this rejected payment?"
        body="An administrator reviews what both of you say and decides whether it counts. Until then, the lender cannot mark the loan as defaulted or claim collateral."
        reason={{
          label: 'Why should it count?',
          placeholder: 'e.g. Sent via BPI on Jan 5, reference 998877. Receipt attached above.',
          required: true,
        }}
        confirmLabel="Send to an administrator"
        loading={contest.isPending}
        onConfirm={(note) => pending && contest.mutate({ r: pending.r, note })}
      />
    </Card>
  );
}
