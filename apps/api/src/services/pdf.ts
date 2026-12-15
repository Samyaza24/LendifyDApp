// PDF documents: disclosure statement with loan agreement, acknowledgement receipt, statement of account.
// Agreement wording is a draft for the company's counsel to replace.

import { disclose, formatPeso, unpaid, type Disclosure, type Ledger, type Loan, type Payment } from '@lendify/domain';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { SettingsDto } from '../dto.ts';

const A4: [number, number] = [595, 842];
const MARGIN = 50;
const INK = rgb(0.1, 0.12, 0.11);
const MUTED = rgb(0.42, 0.45, 0.43);

/** Standard PDF fonts only encode WinAnsi */
const clean = (s: string) =>
  s
    .replace(/₱/g, 'PHP ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/•/g, '*')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '');

const money = (c: number) => clean(formatPeso(c));
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const FREQ = { weekly: 'weekly', semi_monthly: 'semi-monthly', monthly: 'monthly' } as const;

class Writer {
  private page!: PDFPage;
  private y = 0;
  private constructor(
    readonly doc: PDFDocument,
    private font: PDFFont,
    private bold: PDFFont,
  ) {
    this.newPage();
  }

  static async create(title: string) {
    const doc = await PDFDocument.create();
    doc.setTitle(title);
    doc.setProducer('Lendify');
    return new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  }

  newPage() {
    this.page = this.doc.addPage(A4);
    this.y = A4[1] - MARGIN;
  }

  private ensure(height: number) {
    if (this.y - height < MARGIN) this.newPage();
  }

  text(s: string, opts: { size?: number; bold?: boolean; muted?: boolean; gap?: number } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.bold : this.font;
    const width = A4[0] - 2 * MARGIN;
    // Wrap by words
    const lines: string[] = [];
    for (const para of clean(s).split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) > width && line) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    for (const line of lines) {
      this.ensure(size + 4);
      this.page.drawText(line, { x: MARGIN, y: this.y - size, size, font, color: opts.muted ? MUTED : INK });
      this.y -= size + 4;
    }
    this.y -= opts.gap ?? 4;
  }

  row(cells: string[], xs: number[], opts: { bold?: boolean; size?: number; align?: ('l' | 'r')[] } = {}) {
    const size = opts.size ?? 9;
    const font = opts.bold ? this.bold : this.font;
    this.ensure(size + 5);
    cells.forEach((cell, i) => {
      const text = clean(cell);
      const right = opts.align?.[i] === 'r';
      const x = right ? MARGIN + xs[i]! - font.widthOfTextAtSize(text, size) : MARGIN + xs[i]!;
      this.page.drawText(text, { x, y: this.y - size, size, font, color: INK });
    });
    this.y -= size + 5;
  }

  pair(label: string, value: string) {
    this.row([label, value], [0, 200]);
  }

  rule() {
    this.ensure(8);
    this.page.drawLine({ start: { x: MARGIN, y: this.y - 2 }, end: { x: A4[0] - MARGIN, y: this.y - 2 }, thickness: 0.5, color: MUTED });
    this.y -= 8;
  }

  space(h: number) {
    this.y -= h;
  }

  header(settings: SettingsDto, title: string) {
    this.text(settings.name, { size: 14, bold: true, gap: 0 });
    const sub = [
      settings.address,
      settings.secRegistration && `SEC Reg. ${settings.secRegistration}`,
      settings.tin && `TIN ${settings.tin}`,
    ]
      .filter(Boolean)
      .join(' | ');
    if (sub) this.text(sub, { size: 8, muted: true, gap: 0 });
    this.space(10);
    this.text(title, { size: 13, bold: true, gap: 8 });
  }

  save() {
    return this.doc.save();
  }
}

export interface PartyInfo {
  name: string;
  address: string;
}

export interface LoanDocInput {
  settings: SettingsDto;
  loan: Loan;
  loanNo: string;
  client: PartyInfo;
  coMakers: PartyInfo[];
  verifyUrl: string | null;
}

function schedule(w: Writer, loan: Loan) {
  const xs = [0, 40, 210, 300, 390, 495];
  const right: ('l' | 'r')[] = ['l', 'l', 'r', 'r', 'r', 'r'];
  w.row(['No.', 'Due date', 'Principal', 'Interest', 'Amount', 'Balance'], xs, { bold: true, align: right });
  let balance = loan.terms.principal;
  for (const i of loan.schedule) {
    balance -= i.principal;
    w.row([String(i.number), i.dueDate, money(i.principal), money(i.interest), money(i.amount), money(balance)], xs, { align: right });
  }
}

/** Disclosure statement, loan agreement and (if secured) collateral annex */
export async function renderLoanDocuments(input: LoanDocInput): Promise<Uint8Array> {
  const { settings, loan, loanNo, client } = input;
  const t = loan.terms;
  const d: Disclosure = disclose(t, loan.releaseDate!, loan.schedule);
  const w = await Writer.create(`Loan ${loanNo}`);

  w.header(settings, 'Disclosure Statement on Loan/Credit Transaction');
  w.text('As required under R.A. 3765 (Truth in Lending Act)', { size: 8, muted: true, gap: 8 });
  w.pair('Borrower', client.name);
  w.pair('Address', client.address || '-');
  w.pair('Loan number', loanNo);
  w.pair('Product', t.productName);
  w.pair('Release date', loan.releaseDate!);
  w.rule();
  w.pair('1. Amount of loan (principal)', money(d.principal));
  for (const f of d.fees) w.pair(`   Less: ${f.name}`, money(f.amount));
  w.pair('2. Net proceeds of loan', money(d.netProceeds));
  w.pair(
    '3. Interest',
    `${money(d.totalInterest)} (${(t.ratePerMonthBp / 100).toFixed(2)}% per month, ${t.method === 'flat' ? 'add-on' : 'diminishing balance'})`,
  );
  w.pair('4. Total finance charge (interest + fees)', money(d.financeCharge));
  w.pair('5. Effective interest rate', `${pct(d.eirMonthly)} per month / ${pct(d.eirAnnual)} per year`);
  w.pair('6. Total amount to be paid', money(d.totalPayments));
  w.pair('7. Payment terms', `${t.installments} ${FREQ[t.frequency]} installments`);
  w.pair(
    '8. Late payment penalty',
    `${(t.penalty.rateBp / 100).toFixed(2)}% per month on the overdue amount after ${t.penalty.graceDays} grace days, up to ${(t.penalty.capBp / 100).toFixed(0)}% of principal`,
  );
  w.pair(
    '9. Early full payment',
    t.payoffRule === 'full_interest' ? 'All scheduled interest is due' : 'Interest after the current period is waived',
  );
  w.space(8);
  w.text('Schedule of payments', { bold: true });
  schedule(w, loan);
  w.space(16);
  w.text('I acknowledge receipt of a copy of this disclosure statement before the consummation of this transaction.', { size: 9 });
  w.space(24);
  w.text('______________________________          ______________________________', { size: 9, gap: 0 });
  w.text(`${client.name} (Borrower)                         Authorized representative`, { size: 8, muted: true });

  w.newPage();
  w.header(settings, 'Loan Agreement and Promissory Note');
  w.text('DRAFT WORDING - to be replaced with the company counsel-approved text.', { size: 8, muted: true, gap: 8 });
  w.text(
    `For value received, I, ${client.name}, promise to pay ${settings.name} the sum of ${money(d.totalPayments)}, ` +
      `representing the principal of ${money(d.principal)} and interest of ${money(d.totalInterest)}, in ${t.installments} ` +
      `${FREQ[t.frequency]} installments as shown in the schedule of payments in the disclosure statement of loan ${loanNo}, ` +
      `the first due on ${loan.schedule[0]?.dueDate ?? '-'}.`,
  );
  w.text(
    `Payments are applied to penalties, then interest, then principal, oldest installment first. An installment unpaid ` +
      `${t.penalty.graceDays} days after its due date incurs a penalty of ${(t.penalty.rateBp / 100).toFixed(2)}% per month on the overdue amount.`,
  );
  if (input.coMakers.length) {
    w.text(`The co-maker(s) named below bind themselves jointly and severally with the borrower for the full payment of this obligation.`);
  }
  if (loan.collateral) {
    const c = loan.collateral;
    w.space(6);
    w.text('Collateral', { bold: true });
    w.pair('Kind', c.kind.replace('_', ' '));
    w.pair('Description', c.description);
    w.pair('Document reference', c.documentRef || '-');
    w.pair('Appraised value', c.appraisedValue === null ? '-' : money(c.appraisedValue));
    w.text('The collateral secures this loan under a separate chattel or real estate mortgage executed by the borrower.', { size: 9 });
  }
  w.space(28);
  w.text('______________________________', { size: 9, gap: 0 });
  w.text(`${client.name} (Borrower)`, { size: 8, muted: true, gap: 16 });
  for (const m of input.coMakers) {
    w.text('______________________________', { size: 9, gap: 0 });
    w.text(`${m.name} (Co-maker)`, { size: 8, muted: true, gap: 16 });
  }
  w.space(12);
  w.text('Terms fingerprint (SHA-256). Any change to the terms changes this value:', { size: 8, muted: true, gap: 0 });
  w.text(loan.termsHash ?? '-', { size: 8 });
  if (input.verifyUrl) w.text(`Verify these terms on the blockchain: ${input.verifyUrl}`, { size: 8, muted: true });
  return w.save();
}

export interface ReceiptInput {
  settings: SettingsDto;
  loanNo: string;
  clientName: string;
  payment: Payment;
  balanceAfter: number;
  postedByName: string;
  verifyUrl: string | null;
}

export async function renderReceipt(r: ReceiptInput): Promise<Uint8Array> {
  const w = await Writer.create(`Receipt ${r.payment.receiptNo}`);
  w.header(r.settings, 'Acknowledgement Receipt');
  w.text('This is an acknowledgement of payment, not a BIR-registered invoice or official receipt.', { size: 8, muted: true, gap: 8 });
  w.pair('Receipt number', r.payment.receiptNo);
  w.pair('Date paid', r.payment.date);
  w.pair('Received from', r.clientName);
  w.pair('Loan number', r.loanNo);
  w.pair('Amount', money(r.payment.amount));
  w.pair('Method', r.payment.method + (r.payment.reference ? ` (${r.payment.reference})` : ''));
  if (r.payment.rebate) w.pair('Interest waived (early payoff)', money(r.payment.rebate));
  w.pair('Balance after this payment', money(r.balanceAfter));
  w.pair('Received by', r.postedByName);
  if (r.payment.status === 'reversed') w.text(`REVERSED: ${r.payment.reverseReason ?? ''}`, { bold: true });
  if (r.verifyUrl) {
    w.space(8);
    w.text(`Verify this receipt: ${r.verifyUrl}`, { size: 8, muted: true });
  }
  return w.save();
}

export interface StatementInput {
  settings: SettingsDto;
  loanNo: string;
  clientName: string;
  loan: Loan;
  ledger: Ledger;
}

export async function renderStatement(s: StatementInput): Promise<Uint8Array> {
  const l = s.ledger;
  const w = await Writer.create(`Statement ${s.loanNo}`);
  w.header(s.settings, 'Statement of Account');
  w.pair('Client', s.clientName);
  w.pair('Loan number', s.loanNo);
  w.pair('As of', l.asOf);
  w.pair('Principal balance', money(l.principalBalance));
  w.pair('Interest balance', money(l.interestBalance));
  w.pair('Penalties unpaid', money(l.penaltyBalance));
  w.pair('Total outstanding', money(l.outstanding));
  w.pair('Due now', money(l.dueNow));
  w.pair('Days past due', String(l.dpd));
  w.space(8);
  w.text('Installments', { bold: true });
  const xs = [0, 40, 210, 300, 390, 495];
  const right: ('l' | 'r')[] = ['l', 'l', 'r', 'r', 'r', 'l'];
  w.row(['No.', 'Due date', 'Amount', 'Penalty', 'Unpaid', 'Status'], xs, { bold: true, align: right });
  for (const i of l.installments) {
    const open = unpaid(i);
    w.row(
      [
        String(i.number),
        i.dueDate,
        money(i.amount),
        money(i.penalty),
        money(open),
        i.paidOn ? `Paid ${i.paidOn}` : open < i.amount ? 'Partial' : '',
      ],
      xs,
      { align: right },
    );
  }
  w.space(8);
  w.text('Payments', { bold: true });
  const pxs = [0, 80, 230, 360];
  w.row(['Date', 'Receipt', 'Amount', 'Status'], pxs, { bold: true, align: ['l', 'l', 'r', 'l'] });
  for (const p of s.loan.payments)
    w.row([p.date, p.receiptNo, money(p.amount), p.status.replace('_', ' ')], pxs, { align: ['l', 'l', 'r', 'l'] });
  return w.save();
}
