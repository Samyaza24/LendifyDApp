import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Field, Textarea } from './Field';

/** A modal built on <dialog>: focus trapping, Escape and the backdrop come from the browser */
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-surface p-0 text-fg shadow-2xl"
    >
      {open && (
        <div className="p-5">
          <div className="mb-3 flex items-start justify-between gap-4">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button onClick={onClose} className="text-muted hover:text-fg" aria-label="Close">
              <X className="size-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

type ConfirmProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  loading?: boolean;
  /** Ask for a short reason or note before confirming */
  reason?: { label: string; placeholder?: string; required?: boolean };
  onConfirm: (reason: string) => void;
};

export function ConfirmDialog({ open, onClose, title, ...rest }: ConfirmProps) {
  // The dialog only renders its content while open, so the form starts empty each time
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <ConfirmForm onClose={onClose} {...rest} />
    </Dialog>
  );
}

function ConfirmForm({ onClose, body, confirmLabel, danger, loading, reason, onConfirm }: Omit<ConfirmProps, 'open' | 'title'>) {
  const [text, setText] = useState('');
  const missing = reason?.required && !text.trim();

  return (
    <>
      <div className="space-y-4 text-sm text-muted">{body}</div>
      <form
        className="mt-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!missing) onConfirm(text.trim());
        }}
      >
        {reason && (
          <Field label={reason.label} optional={!reason.required}>
            {(p) => (
              <Textarea
                {...p}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={reason.placeholder}
                maxLength={2000}
                autoFocus
              />
            )}
          </Field>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={loading} disabled={!!missing}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </>
  );
}
