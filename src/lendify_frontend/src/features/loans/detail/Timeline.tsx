import { useState } from 'react';
import type { Loan } from '../../../bindings/lendify_backend';
import { useAction } from '../../../api/hooks';
import { toneText } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { Input } from '../../../components/ui/Field';
import { cx } from '../../../lib/cx';
import { formatDateTime } from '../../../lib/format';
import { describeEvent, eventTone } from '../../../lib/labels';
import { call } from '../../../lib/result';

export function Timeline({ loan, canNote, names }: { loan: Loan; canNote: boolean; names: Record<string, string> }) {
  const [text, setText] = useState('');
  const note = useAction((b, t: string) => call(b.add_note(loan.id, t)), { onSuccess: () => setText('') });
  const events = [...loan.timeline].reverse();

  return (
    <Card>
      <CardHeader title="History" description="Written by the canister as things happen. It cannot be edited." />
      <CardBody>
        {canNote && (
          <form
            className="mb-5 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) note.mutate(text.trim());
            }}
          >
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note for both of you" maxLength={2000} aria-label="Add a note to the history" />
            <Button type="submit" variant="secondary" loading={note.isPending} disabled={!text.trim()}>
              Add
            </Button>
          </form>
        )}
        <ol className="relative space-y-4 border-l border-line pl-5">
          {events.map((e, i) => {
            const tone = eventTone(e.kind);
            const isNote = e.kind.__kind__ === 'Note';
            return (
              <li key={i} className="relative">
                <span className={cx('absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-surface', tone === 'neutral' ? 'bg-line' : 'bg-current', toneText[tone])} aria-hidden />
                <p className={cx('text-sm', isNote && 'rounded-lg bg-surface-muted px-3 py-2')}>
                  {isNote && <span className="font-medium">{names[e.by.toText()] ?? 'Someone'}: </span>}
                  {describeEvent(e.kind)}
                </p>
                <p className="mt-0.5 text-xs text-muted">{formatDateTime(e.at)}</p>
              </li>
            );
          })}
        </ol>
      </CardBody>
    </Card>
  );
}
