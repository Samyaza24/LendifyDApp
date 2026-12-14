import { Fingerprint, Paperclip } from 'lucide-react';
import { useState } from 'react';
import type { Amounts } from '../../../bindings/lendify_backend';
import { useAction } from '../../../api/hooks';
import { Button } from '../../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { Field, Input, Select, Textarea } from '../../../components/ui/Field';
import { Mono } from '../../../components/ui/misc';
import { peso } from '../../../lib/format';
import { PAYMENT_METHODS } from '../../../lib/labels';
import { call } from '../../../lib/result';

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function LogPayment({ loanId, amounts }: { loanId: bigint; amounts: Amounts }) {
  // What can still be logged: unconfirmed payments already count against the balance
  const room = amounts.remaining > amounts.awaiting_confirmation ? amounts.remaining - amounts.awaiting_confirmation : 0n;
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState(PAYMENT_METHODS[0]);
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<{ name: string; hash: string } | null>(null);
  const [touched, setTouched] = useState(false);

  const value = /^\d+$/.test(amount) ? BigInt(amount) : null;
  const amountError = value === null || value === 0n ? 'Enter the amount you paid' : value > room ? `At most ${peso(room)} can be logged right now` : null;
  const urlError = url && !/^https:\/\/\S+$/.test(url.trim()) ? 'Use an https:// link' : null;

  const log = useAction(
    (b, _: void) =>
      call(
        b.log_repayment(loanId, {
          amount: value!,
          method,
          evidence_url: url.trim() || undefined,
          evidence_fingerprint: file?.hash,
          note: note.trim(),
        }),
      ),
    {
      success: 'Payment logged. Your lender has been asked to confirm it.',
      onSuccess: () => {
        setAmount('');
        setUrl('');
        setNote('');
        setFile(null);
        setTouched(false);
      },
    },
  );

  if (room === 0n) {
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
            if (!amountError && !urlError) log.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount paid" error={touched ? amountError : null}>
              {(p) => <Input {...p} prefix="₱" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} />}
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
            <button type="button" onClick={() => setAmount(room.toString())} className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:text-fg">
              Pay remaining {peso(room)}
            </button>
          </div>

          <Field label="Receipt link" optional error={urlError} hint="A link your lender can open, e.g. a shared photo of the transfer.">
            {(p) => <Input {...p} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />}
          </Field>

          <div className="space-y-1.5">
            <p className="text-sm font-medium">Receipt file</p>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2.5 text-sm text-muted hover:border-accent hover:text-fg">
              <Paperclip className="size-4" />
              {file ? file.name : 'Attach a fingerprint of a receipt file'}
              <input
                type="file"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  setFile(f ? { name: f.name, hash: await sha256Hex(f) } : null);
                }}
              />
            </label>
            {file ? (
              <p className="flex items-center gap-1 text-xs text-muted">
                <Fingerprint className="size-3.5" /> <Mono>{file.hash.slice(0, 24)}…</Mono>
              </p>
            ) : (
              <p className="text-xs text-muted">The file is not uploaded. Only its fingerprint is saved, so your lender can check the copy you send them matches.</p>
            )}
          </div>

          <Field label="Note" optional>
            {(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="e.g. Reference no. 1234 5678" />}
          </Field>

          <div className="flex justify-end">
            <Button type="submit" loading={log.isPending}>
              Log payment
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
