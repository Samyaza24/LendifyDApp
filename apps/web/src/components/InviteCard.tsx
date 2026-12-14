import { QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { inviteLink } from '../lib/format';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { CopyButton } from './ui/misc';

/** Your invite link, to copy or show as a QR code */
export function InviteCard({ handle }: { handle: string }) {
  const link = inviteLink(handle);
  const [qr, setQr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open || qr) return;
    // Colours fixed to black on white so every phone camera can read it
    QRCode.toDataURL(link, { margin: 1, width: 280, color: { dark: '#000000', light: '#ffffff' } }).then(setQr, () => setQr(null));
  }, [open, qr, link]);

  return (
    <div className="space-y-2 rounded-lg bg-surface-muted p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">Your invite link</p>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setOpen(true)} icon={<QrCode className="size-3.5" />}>
            QR
          </Button>
          <CopyButton text={link} label="Copy link" />
        </div>
      </div>
      <p className="truncate font-mono text-xs">{link.replace(/^https?:\/\//, '')}</p>
      <p className="text-xs text-muted">Share it with someone who wants to borrow from you. It opens a request addressed to you.</p>
      <Dialog open={open} onClose={() => setOpen(false)} title="Scan to request a loan from you">
        <div className="flex flex-col items-center gap-3">
          {qr ? (
            <img src={qr} alt={`QR code for ${link}`} width={280} height={280} className="rounded-lg" />
          ) : (
            <div className="size-[280px] animate-pulse rounded-lg bg-surface-muted" />
          )}
          <p className="text-center text-sm text-muted">@{handle}</p>
        </div>
      </Dialog>
    </div>
  );
}
