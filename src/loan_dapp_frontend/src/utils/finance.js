// utils/finance.js
// Display-side mirror of lib/Finance.mo, so the numbers a user is asked to sign
// match what the canister will enforce: simple interest on the principal,
// rounded to the nearest peso, over the whole term.
//
//   term interest = amount * rateBP * days / (365 * 10000)

const DENOMINATOR = 3_650_000n; // 365 days * 10,000 basis points

// amount, rateBp and days may be BigInt (from the canister) or Number
export function termInterest(amount, rateBp, days) {
  const a = BigInt(amount);
  const r = BigInt(rateBp);
  const d = BigInt(days);
  return Number((a * r * d + DENOMINATOR / 2n) / DENOMINATOR);
}

export function totalOwed(loan) {
  return Number(loan.amount) + termInterest(loan.amount, loan.interestRate, loan.duration);
}

const NANOS_PER_DAY = 86_400_000_000_000n;
const LATE_PENALTY_BP = 500n; // +5% a year once the due date has passed

// Late charge accrued at `nowNs` (nanoseconds). Zero until a full day past due.
// `loan.dueDate` is a Candid optional: [] or [timestamp].
export function lateInterest(loan, nowNs = BigInt(Date.now()) * 1_000_000n) {
  const due = loan.dueDate && loan.dueDate.length > 0 ? BigInt(loan.dueDate[0]) : null;
  if (due === null || nowNs <= due) return 0;
  const daysLate = (nowNs - due) / NANOS_PER_DAY;
  const rate = BigInt(loan.interestRate) + LATE_PENALTY_BP;
  return Number((BigInt(loan.amount) * rate * daysLate + DENOMINATOR / 2n) / DENOMINATOR);
}