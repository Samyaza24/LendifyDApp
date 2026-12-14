import type { UploadDto } from '@lendify/api/dto';
import type { Amounts } from '@lendify/domain';
import { Fingerprint, Loader2, Paperclip, X } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '../../../api/hooks';
import { Button } from '../../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { Field, Input, Select, Textarea } from '../../../components/ui/Field';
import { Mono } from '../../../components/ui/misc';
import { useToast } from '../../../components/ui/Toast';
import { api, errorMessage } from '../../../lib/api';
import { parsePeso, peso } from '../../../lib/format';
import { PAYMENT_METHODS } from '../../../lib/labels';

const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

export function LogPayment({ loanId, amounts }: { loanId: string; amounts: Amounts }) {
  // Unconfirmed payments already count against the balance
  const room = Math.max(0, amounts.remaining - amounts.awaitingConfirmation);
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState(PAYMENT_METHODS[0]!);
  const [note, setNote] = useState('');
  const [receipt, setReceipt] = useState<(UploadDto & { name: string }) | null>(null);
  const [uploading, setUploading] = useState(false);
  const [touched, setTouched] = useState(false);

  const value = parsePeso(amount);
  const amountError =
    value === null || value === 0 ? 'Enter the amount you paid' : value > room ? `At most ${peso(room)} can be logged right now` : null;

  const log = useAction(
    () => api.post(`/loans/${loanId}/repayments`, { amount: value, method, note: note.trim(), receiptKey: receipt?.key ?? null }),
    {
      success: 'Payment logged. Your lender has been asked to confirm it.',
      onSuccess: () => {
        setAmount('');
        setNote('');
        setReceipt(null);
        setTouched(false);
      },
    },
  );

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.show({ tone: 'bad', message: 'Receipts must be 5 MB or smaller.' });
      return;
    }
    setUploading(true);
    try {
      const up = await api.upload<UploadDto>(`/loans/${loanId}/receipts`, file);
      setReceipt({ ...up, name: file.name });
    } catch (e) {
      toast.show({ tone: 'bad', message: errorMessage(e) });
    } finally {
      setUploading(false);
    }
  };

  if (room === 0) {
    return (
      <Card>
        <CardHeader title="Log a payment" />
        <CardBody>
          <p className="text-sm text-muted">Everything owed has been logged. Waiting for the lender to confirm the remaining payments.</p>
        </CardBody>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader title="Log a payment" description="Pay your lender the usual way, then record it here." />
      <CardBody>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            if (!amountError && !uploading) log.mutate(undefined);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount paid" error={touched ? amountError : null}>
              {(p) => (
                <Input
                  {...p}
                  prefix="₱"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))}
                />
              )}
            </Field>
            <Field label="How you paid">
              {(p) => (
                <Select {...p} value={method} onChange={(e) => setMethod(e.target.value)}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <div className="-mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setAmount((room / 100).toFixed(2))}
              className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:text-fg"
            >
              Pay remaining {peso(room)}
            </button>
          </div>

          <div className="space-y-1.5">
            <p className="flex items-baseline justify-between text-sm font-medium">
              Receipt <span className="text-xs font-normal text-muted">Optional</span>
            </p>
            {receipt ? (
              <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-2.5 text-sm">
                <Paperclip className="size-4 text-muted" />
                <span className="flex-1 truncate">{receipt.name}</span>
                <button type="button" onClick={() => setReceipt(null)} aria-label="Remove receipt" className="text-muted hover:text-fg">
                  <X className="size-4" />
                </button>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2.5 text-sm text-muted hover:border-accent hover:text-fg">
                {uploading ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />}
                {uploading ? 'Uploading…' : 'Attach a photo or PDF of the receipt'}
                <input
                  type="file"
                  accept={ACCEPT}
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => void upload(e.target.files?.[0])}
                />
              </label>
            )}
            {receipt ? (
              <p className="flex items-center gap-1 text-xs text-muted">
                <Fingerprint className="size-3.5" /> <Mono>{receipt.sha256.slice(0, 24)}…</Mono>
              </p>
            ) : (
              <p className="text-xs text-muted">JPEG, PNG, WebP or PDF up to 5 MB. Only you and your lender can open it.</p>
            )}
          </div>

          <Field label="Note" optional>
            {(p) => (
              <Textarea
                {...p}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={2000}
                placeholder="e.g. Reference no. 1234 5678"
              />
            )}
          </Field>

          <div className="flex justify-end">
            <Button type="submit" loading={log.isPending} disabled={uploading}>
              Log payment
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
