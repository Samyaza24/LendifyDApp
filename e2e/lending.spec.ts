// A full lending day through the UI: setup, application, approval, signing, release, payment,
// nightly jobs and public blockchain verification. Each staff member has their own browser session.

import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ADMIN_PHONE, MESSAGE_LOG } from './playwright.config.ts';

const STAFF = {
  officer: { name: 'Olive Officer', phone: '09170000002', role: 'Loan officer' },
  manager: { name: 'Manny Manager', phone: '09170000003', role: 'Manager' },
  cashier: { name: 'Cora Cashier', phone: '09170000004', role: 'Cashier' },
};

function latestCode(phone: string): string {
  const e164 = phone.startsWith('+') ? phone : `+63${phone.slice(1)}`;
  const lines = readFileSync(MESSAGE_LOG, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { to: string; text: string });
  const msg = lines.reverse().find((m) => m.to === e164 && /^\d{6} is your Lendify sign-in code/.test(m.text));
  if (!msg) throw new Error(`No sign-in code for ${e164}`);
  return msg.text.slice(0, 6);
}

async function signIn(browser: Browser, phone: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page.getByText('Enter your code')).toBeVisible();
  await page.getByLabel('6-digit code').fill(latestCode(phone));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: /Good day/ })).toBeVisible();
  return page;
}

const dialog = (page: Page) => page.getByRole('dialog');

test('a lending day, end to end', async ({ browser }) => {
  // ---- Administrator sets up the company ----
  const admin = await signIn(browser, ADMIN_PHONE);
  await admin.getByRole('link', { name: 'Admin' }).first().click();
  await admin.getByLabel('Company name').fill('Bayanihan Lending Corp.');
  await admin.getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByText('Company settings saved')).toBeVisible();

  await admin.getByRole('tab', { name: 'Branches' }).click();
  await admin.getByRole('button', { name: 'Add branch' }).click();
  await dialog(admin).getByLabel('Code').fill('QC');
  await dialog(admin).getByLabel('Name').fill('Quezon City');
  await dialog(admin).getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByRole('cell', { name: 'Quezon City' })).toBeVisible();

  await admin.getByRole('tab', { name: 'Staff' }).click();
  for (const s of Object.values(STAFF)) {
    await admin.getByRole('button', { name: 'Add staff' }).click();
    await dialog(admin).getByLabel('Name').fill(s.name);
    await dialog(admin).getByLabel('Role').selectOption({ label: s.role });
    await dialog(admin).getByLabel('Branch').selectOption({ label: 'QC · Quezon City' });
    await dialog(admin).getByLabel('Sign-in mobile or email').fill(s.phone);
    await dialog(admin).getByRole('button', { name: 'Save' }).click();
    await expect(admin.getByRole('cell', { name: s.name })).toBeVisible();
  }

  await admin.getByRole('tab', { name: 'Products' }).click();
  await admin.getByRole('button', { name: 'Add product' }).click();
  await dialog(admin).getByLabel('Name', { exact: true }).fill('Salary Loan');
  await dialog(admin).getByRole('button', { name: 'Add fee' }).click();
  await dialog(admin).getByRole('button', { name: 'Save product' }).click();
  await expect(admin.getByRole('cell', { name: 'Salary Loan' })).toBeVisible();

  // ---- Loan officer: client and application ----
  const officer = await signIn(browser, STAFF.officer.phone);
  await officer.getByRole('link', { name: 'Clients' }).first().click();
  await officer.getByRole('link', { name: 'New client' }).click();
  await officer.getByLabel('First name').fill('Juan');
  await officer.getByLabel('Last name').fill('Dela Cruz');
  await officer.getByLabel('Mobile number').fill('09171234567');
  await officer.getByLabel('Employer or business').fill('Jollibee Foods');
  await officer.getByRole('button', { name: 'Save client' }).click();
  await expect(officer.getByRole('heading', { name: 'Juan Dela Cruz' })).toBeVisible();

  await officer.getByRole('link', { name: 'New loan' }).click();
  await officer.getByLabel('Amount').fill('10000');
  await officer.getByLabel('Number of installments').fill('6');
  await expect(officer.getByText('₱9,700')).toBeVisible(); // net proceeds after the 3% fee
  await officer.getByRole('button', { name: 'Create application' }).click();
  await expect(officer.getByRole('heading', { name: /^QC-\d{4}-000001$/ })).toBeVisible();
  const loanUrl = officer.url();

  await officer.getByRole('button', { name: 'Submit for approval' }).click();
  await dialog(officer).getByLabel('Credit investigation notes').fill('Payslips and employment verified');
  await dialog(officer).getByRole('button', { name: 'Submit' }).click();
  await expect(officer.getByText('For approval').first()).toBeVisible();

  // ---- Manager approves from the home queue ----
  const manager = await signIn(browser, STAFF.manager.phone);
  await expect(manager.getByText('Waiting for your approval (1)')).toBeVisible();
  await manager.getByRole('cell', { name: 'Juan Dela Cruz' }).click();
  await manager.getByRole('button', { name: 'Approve' }).click();
  await dialog(manager).getByRole('button', { name: 'Approve' }).click();
  await expect(manager.getByText('Approved').first()).toBeVisible();

  // ---- Officer prepares and records signing ----
  await officer.goto(loanUrl);
  await officer.getByRole('button', { name: 'Prepare documents' }).click();
  await dialog(officer).getByRole('button', { name: 'Prepare' }).click();
  const printHref = await officer.getByRole('link', { name: 'Print documents' }).getAttribute('href');
  const pdf = await officer.request.get(printHref!);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  await officer.getByRole('button', { name: 'Mark signed' }).click();
  await dialog(officer).getByRole('button', { name: 'Mark signed' }).click();
  await expect(officer.getByText('For release').first()).toBeVisible();

  // ---- Cashier releases and posts the first payment ----
  const cashier = await signIn(browser, STAFF.cashier.phone);
  await expect(cashier.getByText('Ready for release (1)')).toBeVisible();
  await cashier.getByRole('cell', { name: 'Juan Dela Cruz' }).click();
  await cashier.getByRole('button', { name: 'Release' }).click();
  await dialog(cashier)
    .getByRole('button', { name: /Release ₱9,700/ })
    .click();
  await expect(cashier.getByText('Active').first()).toBeVisible();
  await cashier.getByRole('button', { name: 'Post payment' }).click();
  await dialog(cashier).getByLabel('Amount').fill('1966.67');
  await dialog(cashier).getByRole('button', { name: 'Post payment' }).click();
  await cashier.getByRole('tab', { name: /Payments/ }).click();
  await expect(cashier.getByRole('link', { name: 'AR-QC-000001' })).toBeVisible();

  // ---- Administrator runs the nightly jobs and checks the records ----
  await admin.getByRole('tab', { name: 'Audit & blockchain' }).click();
  await admin.getByRole('button', { name: 'Run now' }).click();
  await expect(admin.getByText(/anchor #1 published/)).toBeVisible();
  await admin.getByRole('button', { name: 'Verify chain' }).click();
  await expect(admin.getByText(/entries intact/)).toBeVisible();

  // ---- Anyone can verify a record, without signing in ----
  const verifyHref = await admin
    .getByRole('row', { name: /loan\.payment_posted/ })
    .getByRole('link')
    .getAttribute('href');
  const publicPage = await (await browser.newContext()).newPage();
  await publicPage.goto(verifyHref!);
  await expect(publicPage.getByText('Verified on the blockchain')).toBeVisible();
  await expect(publicPage.getByText('₱1,966.67')).toBeVisible();

  // ---- The client checks their loan in the portal ----
  const client = await (await browser.newContext()).newPage();
  await client.goto('/portal');
  await client.getByLabel('Mobile number').fill('09171234567');
  await client.getByRole('button', { name: 'Send me a code' }).click();
  await client.getByLabel('6-digit code').fill(latestCode('09171234567'));
  await client.getByRole('button', { name: 'Sign in' }).click();
  await expect(client.getByText('Juan Dela Cruz')).toBeVisible();
  await client.getByText('Salary Loan').click();
  await expect(client.getByRole('heading', { name: /Salary Loan/ })).toBeVisible();
  await expect(client.getByText('Payment schedule')).toBeVisible();
  await expect(client.getByRole('link', { name: 'AR-QC-000001' })).toBeVisible();
  await client.getByRole('link', { name: 'Verify', exact: true }).click();
  await expect(client.getByText('Verified on the blockchain')).toBeVisible();

  // A staff member opening the portal stays signed in to the back office
  await cashier.goto('/portal');
  await expect(cashier.getByRole('heading', { name: 'My loans' })).toBeVisible();
  await cashier.goto('/');
  await expect(cashier.getByRole('heading', { name: /Good day/ })).toBeVisible();
});
