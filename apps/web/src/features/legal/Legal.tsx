// Plain-language drafts. They must be reviewed by the company's lawyer before
// launch (Data Privacy Act of 2012, SEC rules on lending); see TODO.md.

import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo } from '../../components/layout/Logo';

function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <Link to="/" aria-label="Lendify home">
        <Logo />
      </Link>
      <p className="mt-10 rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">Draft for legal review. Not yet in force.</p>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-sm text-muted">Last updated {updated}</p>
      <div className="mt-8 space-y-6 text-[15px] leading-7 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc">
        {children}
      </div>
    </div>
  );
}

export function Privacy() {
  return (
    <LegalPage title="Privacy notice" updated="December 2026">
      <p>
        This notice explains what Lendify keeps about you, why, and what you can do about it, as required by the Data Privacy Act of 2012.
      </p>
      <h2>What we keep</h2>
      <ul>
        <li>Your mobile number or email, to sign you in and to tell you about your loans. It is stored encrypted.</li>
        <li>The name you choose, and your legal name if you add it. These are shown to the people you deal with.</li>
        <li>Employment, monthly income and bank account, only if you add them. They are stored encrypted and only you can see them.</li>
        <li>Your loans: amounts, terms, signatures, payments you log, receipts you upload, and the history of each loan.</li>
      </ul>
      <h2>Who can see it</h2>
      <p>
        A loan is visible only to its borrower and lender. Your name, verification status, credit score and repayment record are visible to
        people you deal with. Lendify staff can see loans and accounts to verify identities, settle contested payments and keep the service
        safe; every staff action is recorded.
      </p>
      <h2>Your rights</h2>
      <ul>
        <li>Download everything we hold about you from your profile page.</li>
        <li>Correct your details at any time.</li>
        <li>
          Delete your account. Your personal details are erased. Records of loans you took part in stay, under the name “Deleted user”,
          because the other person relies on them.
        </li>
      </ul>
      <h2>Contact</h2>
      <p>Questions or complaints go to our Data Protection Officer. You can also contact the National Privacy Commission.</p>
    </LegalPage>
  );
}

export function Terms() {
  return (
    <LegalPage title="Terms of use" updated="December 2026">
      <p>Lendify is a record-keeping service for loans between people. These terms explain what that means.</p>
      <h2>What Lendify does</h2>
      <p>
        Lendify records loan agreements, both parties’ signatures, the payments a borrower logs and the lender’s confirmations. It does not
        lend money, hold money, move money or guarantee repayment. Payments happen directly between you, outside the app.
      </p>
      <h2>Your agreement is with the other person</h2>
      <p>
        When both of you sign, you agree to the terms shown, including the interest, due date, late charges and any collateral. Lendify
        keeps the record of what you agreed; it is not a party to the loan.
      </p>
      <h2>Honest records</h2>
      <p>
        Log only payments you actually made, confirm only payments you actually received, and upload only genuine receipts. Accounts that
        falsify records may be closed.
      </p>
      <h2>Disputes</h2>
      <p>
        If a lender rejects a payment you made, you can contest it in the app. An administrator reviews the evidence both of you provide.
        While a contest is open, the loan cannot be defaulted.
      </p>
    </LegalPage>
  );
}
