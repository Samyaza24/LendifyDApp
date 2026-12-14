// The signed agreement as a PDF, rendered on demand from the stored terms. The
// terms cannot change after acceptance (their hash is fixed), so the document is
// the same every time it is generated.

import { conflict, formatPeso, interest, termTotal, type Loan } from '@lendify/domain';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PublicProfileDto } from '../dto.ts';

// The standard PDF fonts cannot draw the peso sign
const money = (c: number) => formatPeso(c).replace('₱', 'PHP ');
const day = (ms: number | null) =>
  ms === null ? '-' : new Date(ms).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' });
const stamp = (ms: number | null) => (ms === null ? 'not signed' : new Date(ms).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }));

export async function renderAgreement(loan: Loan, borrower: PublicProfileDto, lender: PublicProfileDto): Promise<Uint8Array> {
  if (!loan.termsHash) throw conflict('The agreement exists once the lender has accepted');
  const doc = await PDFDocument.create();
  doc.setTitle(`Loan agreement ${loan.id}`);
  const page = doc.addPage([595, 842]); // A4
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.12, 0.11);
  const muted = rgb(0.4, 0.43, 0.41);
  let y = 790;

  const line = (text: string, opts: { size?: number; f?: typeof font; color?: typeof ink; gap?: number } = {}) => {
    page.drawText(text, { x: 56, y, size: opts.size ?? 11, font: opts.f ?? font, color: opts.color ?? ink, maxWidth: 483 });
    y -= opts.gap ?? 18;
  };
  const row = (label: string, value: string) => {
    page.drawText(label, { x: 56, y, size: 10, font, color: muted });
    page.drawText(value, { x: 220, y, size: 11, font, color: ink, maxWidth: 319 });
    y -= 20;
  };

  line('Loan Agreement', { size: 20, f: bold, gap: 26 });
  line(`Agreement ID ${loan.id}`, { size: 9, color: muted, gap: 30 });

  const name = (p: PublicProfileDto) => p.legalName ?? p.displayName;
  line('Parties', { f: bold, gap: 20 });
  row('Borrower', name(borrower));
  row('Lender', name(lender));
  y -= 10;

  line('Terms', { f: bold, gap: 20 });
  row('Principal', money(loan.amount));
  row('Interest', `${loan.rateBp / 100}% a year, simple: ${money(interest(loan.amount, loan.rateBp, loan.durationDays))}`);
  row('Total to repay', money(termTotal(loan)));
  row('Term', `${loan.durationDays} days`);
  row('Accepted', day(loan.acceptedAt));
  row('Due date', day(loan.dueAt));
  row('Late payments', 'Loan rate + 5% a year on the principal, per full day overdue');
  row(
    'Collateral',
    loan.collateral
      ? `${loan.collateral.kind.replace('_', ' ')}: ${loan.collateral.description} (${money(loan.collateral.value)})`
      : 'None',
  );
  if (loan.collateral) row('', 'The lender may claim it 7 days after a missed due date.');
  if (loan.purpose) row('Purpose', loan.purpose);
  y -= 10;

  line('Signatures', { f: bold, gap: 20 });
  row('Borrower signed', stamp(loan.borrowerSignedAt));
  row('Lender signed', stamp(loan.lenderSignedAt));
  y -= 10;

  line('Both parties signed by confirming this exact terms fingerprint (SHA-256):', { size: 9, color: muted, gap: 14 });
  line(loan.termsHash, { size: 9, gap: 30 });
  line('Lendify records this agreement and its repayments. It does not hold or move money.', { size: 9, color: muted });

  return doc.save();
}
