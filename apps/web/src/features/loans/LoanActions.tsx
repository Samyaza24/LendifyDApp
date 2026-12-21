// Workflow actions for one loan, shown by status and the signed-in role.

import type { LoanDetailDto, ProductDto, SettingsDto, StaffDto } from '@lendify/api/dto';
import { PAYMENT_METHODS, can, type PaymentMethod } from '@lendify/domain';
import { FileText, Printer } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useAction, useApi, useMe } from '../../api/hooks';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { Mono } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { formatCivil, parsePeso, peso, todayManila } from '../../lib/format';
import { PAYMENT_METHOD } from '../../lib/labels';

type Open =
  | null
  | 'submit'
  | 'appraise'
  | 'approve'
  | 'reject'
  | 'cancel'
  | 'documents'
  | 'sign'
  | 'release'
  | 'pay'
  | 'collector'
  | 'writeoff'
  | 'restructure'
  | 'foreclose'
  | 'note';

function FormDialog({
  open,
  onClose,
  title,
  submitLabel,
  loading,
  disabled,
  onSubmit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  submitLabel: string;
  loading?: boolean;
  disabled?: boolean;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={loading} disabled={disabled}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function LoanActions({ d }: { d: LoanDetailDto }) {
  const me = useMe().data;
  const navigate = useNavigate();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const { loan } = d;
  const path = `/loans/${loan.id}`;
  const act = useAction((a: { url: string; body?: unknown }) => api.post<LoanDetailDto>(a.url, a.body ?? {}), {
    success: (out) => `Saved · ${out.loanNo}`,
    onSuccess: close,
  });
  const run = (url: string, body?: unknown) => act.mutate({ url: `${path}${url}`, body });
  const assign = useAction((body: { collectorId: string | null }) => api.put<LoanDetailDto>(`${path}/collector`, body), {
    success: 'Collector assigned',
    onSuccess: close,
  });

  // Local form state
  const [text, setText] = useState('');
  const [value, setValue] = useState('');
  const [date, setDate] = useState(todayManila());
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [payoff, setPayoff] = useState(false);
  const [collectorId, setCollectorId] = useState(d.collectorId ?? '');
  const [productId, setProductId] = useState(loan.terms.productId);
  const [installments, setInstallments] = useState('');
  const staff = useApi<StaffDto[]>(open === 'collector' ? '/staff' : null);
  const products = useApi<ProductDto[]>(open === 'restructure' ? '/products' : null);
  const settings = useApi<SettingsDto>(loan.status === 'active' ? '/settings' : null);
  const restructure = useAction((body: unknown) => api.post<LoanDetailDto>(`${path}/restructure`, body), {
    success: (out) => `Restructure application ${out.loanNo} created`,
    onSuccess: (out) => navigate(`/loans/${out.loan.id}`),
  });

  if (!me) return null;
  const role = me.role;
  const show = (o: Open) => {
    setText('');
    setValue('');
    setReference('');
    setPayoff(false);
    setDate(o === 'documents' ? todayManila() : (d.today ?? todayManila()));
    setOpen(o);
  };
  const btn = (o: Open, label: string, variant: 'primary' | 'secondary' | 'danger' = 'secondary') => (
    <Button key={o} size="sm" variant={variant} onClick={() => show(o)}>
      {label}
    </Button>
  );

  const s = loan.status;
  const buttons: ReactNode[] = [];
  if (s === 'draft' && can(role, 'loan.prepare')) buttons.push(btn('submit', 'Submit for approval', 'primary'));
  if ((s === 'draft' || s === 'submitted') && loan.collateral && can(role, 'collateral.appraise'))
    buttons.push(btn('appraise', 'Appraise collateral'));
  if (s === 'submitted' && can(role, 'loan.approve') && me.id !== loan.preparedBy) {
    buttons.push(btn('approve', 'Approve', 'primary'), btn('reject', 'Reject', 'danger'));
  }
  if ((s === 'approved' || s === 'for_release') && can(role, 'loan.documents'))
    buttons.push(
      btn(
        'documents',
        s === 'approved' && !loan.termsHash ? 'Prepare documents' : 'Re-date documents',
        s === 'approved' && !loan.termsHash ? 'primary' : 'secondary',
      ),
    );
  if (loan.termsHash && (s === 'approved' || s === 'for_release')) {
    buttons.push(
      <a
        key="print"
        href={`/api${path}/documents.pdf`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-surface-muted"
      >
        <Printer className="size-4" /> Print documents
      </a>,
    );
  }
  if (s === 'approved' && loan.termsHash && can(role, 'loan.sign')) buttons.push(btn('sign', 'Mark signed', 'primary'));
  if (s === 'for_release' && can(role, 'loan.release')) buttons.push(btn('release', 'Release', 'primary'));
  if (['draft', 'submitted', 'approved', 'for_release'].includes(s) && can(role, 'loan.cancel'))
    buttons.push(btn('cancel', 'Cancel', 'danger'));
  if ((s === 'active' || s === 'written_off') && can(role, 'payment.post'))
    buttons.push(btn('pay', s === 'active' ? 'Post payment' : 'Post recovery', 'primary'));
  if (loan.release) {
    buttons.push(
      <a
        key="soa"
        href={`/api${path}/statement.pdf`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-surface-muted"
      >
        <FileText className="size-4" /> Statement
      </a>,
    );
  }
  if (s === 'active' && can(role, 'collections.assign')) buttons.push(btn('collector', 'Assign collector'));
  if (s === 'active' && can(role, 'loan.restructure')) buttons.push(btn('restructure', 'Restructure'));
  // Write-off is offered only once the loan reaches the company's threshold; the API enforces it too
  const writeOffDue = settings.data !== undefined && (d.ledger?.dpd ?? 0) >= settings.data.writeOffDpd;
  if (s === 'active' && writeOffDue && can(role, 'loan.write_off')) buttons.push(btn('writeoff', 'Write off', 'danger'));
  if (s === 'written_off' && loan.collateral?.status === 'held' && can(role, 'collateral.foreclose'))
    buttons.push(btn('foreclose', 'Foreclose collateral', 'danger'));
  buttons.push(btn('note', 'Add note'));

  const amount = parsePeso(value);

  return (
    <>
      <div className="flex flex-wrap gap-2">{buttons}</div>

      <FormDialog
        open={open === 'submit'}
        onClose={close}
        title="Submit for approval"
        submitLabel="Submit"
        loading={act.isPending}
        disabled={!text.trim()}
        onSubmit={() => run('/submit', { creditNotes: text })}
      >
        <Field label="Credit investigation notes" hint="Payslips, CI visit, existing loans, character references">
          {(p) => <Textarea {...p} value={text} onChange={(e) => setText(e.target.value)} autoFocus />}
        </Field>
      </FormDialog>

      <FormDialog
        open={open === 'appraise'}
        onClose={close}
        title="Appraise collateral"
        submitLabel="Save appraisal"
        loading={act.isPending}
        disabled={!amount}
        onSubmit={() => run('/appraise', { value: amount })}
      >
        <p className="text-sm text-muted">{loan.collateral?.description}</p>
        <Field label="Appraised value">
          {(p) => <Input {...p} prefix="₱" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />}
        </Field>
      </FormDialog>

      <ConfirmDialog
        open={open === 'approve'}
        onClose={close}
        title="Approve this loan?"
        body={`${peso(loan.terms.principal)} · ${loan.terms.installments} installments · ${loan.terms.productName}`}
        confirmLabel="Approve"
        loading={act.isPending}
        onConfirm={() => run('/approve')}
      />
      <ConfirmDialog
        open={open === 'reject'}
        onClose={close}
        title="Reject this application?"
        body="The loan officer will be notified."
        confirmLabel="Reject"
        danger
        loading={act.isPending}
        reason={{ label: 'Reason', required: true }}
        onConfirm={(reason) => run('/reject', { reason })}
      />
      <ConfirmDialog
        open={open === 'cancel'}
        onClose={close}
        title="Cancel this loan?"
        body="It cannot be released after cancelling."
        confirmLabel="Cancel loan"
        danger
        loading={act.isPending}
        reason={{ label: 'Reason', required: true }}
        onConfirm={(reason) => run('/cancel', { reason })}
      />

      <FormDialog
        open={open === 'documents'}
        onClose={close}
        title="Prepare documents"
        submitLabel="Prepare"
        loading={act.isPending}
        onSubmit={() => run('/documents/prepare', { releaseDate: date })}
      >
        <p className="text-sm text-muted">
          The schedule starts on the release date. Release must happen on this date, or the documents are prepared again and re-signed.
        </p>
        <Field label="Release date">{(p) => <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
      </FormDialog>

      <ConfirmDialog
        open={open === 'sign'}
        onClose={close}
        title="Client signed the documents?"
        body={
          <>
            <p>
              Confirm the printed documents carry this terms fingerprint and are signed by the client
              {loan.coMakerIds.length ? ' and co-makers' : ''}.
            </p>
            <Mono>{loan.termsHash}</Mono>
          </>
        }
        confirmLabel="Mark signed"
        loading={act.isPending}
        onConfirm={() => run('/sign', { termsHash: loan.termsHash })}
      />

      <FormDialog
        open={open === 'release'}
        onClose={close}
        title="Release the loan"
        submitLabel={`Release ${d.disclosure ? peso(d.disclosure.netProceeds) : ''}`}
        loading={act.isPending}
        onSubmit={() => run('/release', { method: loan.restructureOf ? 'restructure' : method, reference })}
      >
        <p className="text-sm text-muted">Release date {formatCivil(loan.releaseDate)}. The client receives the net proceeds after fees.</p>
        {!loan.restructureOf && (
          <Field label="Method">
            {(p) => (
              <Select {...p} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {PAYMENT_METHODS.filter((m) => m !== 'restructure' && m !== 'payroll').map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD[m]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Reference" optional>
          {(p) => <Input {...p} value={reference} onChange={(e) => setReference(e.target.value)} />}
        </Field>
      </FormDialog>

      <FormDialog
        open={open === 'pay'}
        onClose={close}
        title="Post payment"
        submitLabel="Post payment"
        loading={act.isPending}
        disabled={!payoff && !amount}
        onSubmit={() => run('/payments', { date, amount: payoff ? d.payoff!.amount : amount, method, reference, payoff })}
      >
        {d.ledger && (
          <p className="text-sm text-muted">
            Due now {peso(d.ledger.dueNow)} · outstanding {peso(d.ledger.outstanding)}
          </p>
        )}
        <Field label="Date paid">
          {(p) => <Input {...p} type="date" value={date} max={d.today} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        {d.payoff && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={payoff}
              onChange={(e) => setPayoff(e.target.checked)}
              className="size-4 accent-[var(--accent)]"
            />
            Full payoff today: {peso(d.payoff.amount)}
            {d.payoff.rebate > 0 && <span className="text-muted">(waives {peso(d.payoff.rebate)} interest)</span>}
          </label>
        )}
        {!payoff && (
          <Field label="Amount">
            {(p) => <Input {...p} prefix="₱" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />}
          </Field>
        )}
        <Field label="Method">
          {(p) => (
            <Select {...p} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.filter((m) => m !== 'restructure').map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD[m]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Reference" optional>
          {(p) => <Input {...p} value={reference} onChange={(e) => setReference(e.target.value)} />}
        </Field>
        {role === 'collector' && (
          <p className="text-xs text-warn">Field collections stay “for remittance” until a cashier receives the cash.</p>
        )}
      </FormDialog>

      <FormDialog
        open={open === 'collector'}
        onClose={close}
        title="Assign collector"
        submitLabel="Save"
        loading={assign.isPending}
        onSubmit={() => assign.mutate({ collectorId: collectorId || null })}
      >
        <Field label="Collector">
          {(p) => (
            <Select {...p} value={collectorId} onChange={(e) => setCollectorId(e.target.value)}>
              <option value="">None</option>
              {staff.data
                ?.filter((x) => x.role === 'collector' && x.active && (x.branchId === null || x.branchId === loan.branchId))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      </FormDialog>

      <ConfirmDialog
        open={open === 'writeoff'}
        onClose={close}
        title="Write off this loan?"
        body={`${d.ledger?.dpd ?? 0} days past due. Later payments still count as recoveries.`}
        confirmLabel="Write off"
        danger
        loading={act.isPending}
        onConfirm={() => run('/write-off')}
      />
      <ConfirmDialog
        open={open === 'foreclose'}
        onClose={close}
        title="Record foreclosure?"
        body={loan.collateral?.description}
        confirmLabel="Foreclose"
        danger
        loading={act.isPending}
        onConfirm={() => run('/foreclose')}
      />

      <FormDialog
        open={open === 'restructure'}
        onClose={close}
        title="Restructure"
        submitLabel="Create restructure application"
        loading={restructure.isPending}
        disabled={!Number(installments)}
        onSubmit={() => restructure.mutate({ productId, installments: Number(installments), purpose: text })}
      >
        <p className="text-sm text-muted">
          A new application for the outstanding balance of {d.ledger ? peso(d.ledger.outstanding) : '—'}. It goes through approval and is
          released by restructure, which closes this loan.
        </p>
        <Field label="Product">
          {(p) => (
            <Select {...p} value={productId} onChange={(e) => setProductId(e.target.value)}>
              {products.data?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Installments">
          {(p) => (
            <Input {...p} inputMode="numeric" value={installments} onChange={(e) => setInstallments(e.target.value.replace(/\D/g, ''))} />
          )}
        </Field>
        <Field label="Reason" optional>
          {(p) => <Textarea {...p} value={text} onChange={(e) => setText(e.target.value)} />}
        </Field>
      </FormDialog>

      <FormDialog
        open={open === 'note'}
        onClose={close}
        title="Add note"
        submitLabel="Add note"
        loading={act.isPending}
        disabled={!text.trim()}
        onSubmit={() => run('/notes', { text })}
      >
        <Field label="Note">{(p) => <Textarea {...p} value={text} onChange={(e) => setText(e.target.value)} autoFocus />}</Field>
      </FormDialog>
    </>
  );
}
