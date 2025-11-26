// utils/hash.js
export function canonicalizeLoan(loanObj) {
  // deterministic string for hashing (fields in fixed order)
  return [
    loanObj.lender || "",
    loanObj.borrower || "",
    loanObj.amountText || "",
    loanObj.dueTimestamp || "",
    loanObj.terms || ""
  ].join("|");
}

export async function sha256Hex(message) {
  const enc = new TextEncoder();
  const data = enc.encode(message);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}
