#!/usr/bin/env bash
# End-to-end smoke test of the backend against a local replica, using four
# identities: owner (installs the canister), borrower, lender and stranger.
#
#   dfx start --background --clean      # in another shell, or first
#   bash scripts/smoke.sh
#
# It deploys loan_dapp_backend as `owner`, walks the full loan lifecycle and the
# authorization rules, and exits non-zero if any expectation fails.
set -uo pipefail
cd "$(dirname "$0")/.."

CANISTER=loan_dapp_backend
PASS=0
FAIL=0

for who in owner borrower lender stranger; do
  dfx identity new "$who" --storage-mode plaintext >/dev/null 2>&1 || true
done
principal_of() { dfx --identity "$1" identity get-principal; }
OWNER=$(principal_of owner)
BORROWER=$(principal_of borrower)
LENDER=$(principal_of lender)
STRANGER=$(principal_of stranger)

# call <identity> <method> '<candid args>'
call() { dfx --identity "$1" canister call "$CANISTER" "$2" "${3:-()}" 2>&1; }
# query_of <identity> <method> '<candid args>'  (same, for readability)
expect() { # expect "<description>" "<grep -E pattern>" "<output>"
  if echo "$3" | grep -Eq "$2"; then
    PASS=$((PASS + 1)); echo "  ok   $1"
  else
    FAIL=$((FAIL + 1)); echo "  FAIL $1"; echo "       wanted /$2/ got: $(echo "$3" | tr '\n' ' ' | cut -c1-300)"
  fi
}

echo "== deploy as owner =="
dfx --identity owner deploy "$CANISTER" --mode reinstall --yes >/dev/null 2>&1 \
  || dfx --identity owner deploy "$CANISTER" --yes
expect "owner is the installer" "$OWNER" "$(call stranger getOwner)"

echo "== request creation rules =="
out=$(call borrower createLoanRequest "(4000 : nat, 1200 : nat, 30 : nat, \"fix roof\", \"NONE\", 0 : nat, principal \"$LENDER\")")
expect "unverified borrower cannot take an unsecured loan" "ERROR:Unverified" "$out"
out=$(call borrower createLoanRequest "(4000 : nat, 1200 : nat, 30 : nat, \"fix roof\", \"made-up\", 9000 : nat, principal \"$LENDER\")")
expect "unknown collateral type is rejected" "ERROR:Unknown collateral" "$out"
out=$(call borrower createLoanRequest "(4000 : nat, 1200 : nat, 30 : nat, \"fix roof\", \"VEHICLE\", 8000 : nat, principal \"$BORROWER\")")
expect "cannot target yourself" "ERROR:You cannot request" "$out"
out=$(call borrower createLoanRequest "(4000 : nat, 1200 : nat, 30 : nat, \"fix roof\", \"VEHICLE\", 8000 : nat, principal \"$LENDER\")")
expect "valid request returns a contract id" "CONTRACT_0_$BORROWER" "$out"
out=$(call borrower createLoanRequest "(2000 : nat, 1200 : nat, 30 : nat, \"more\", \"VEHICLE\", 8000 : nat, principal \"$LENDER\")")
expect "exposure limit counts the pending request" "ERROR:Your borrowing limit" "$out"

echo "== privacy =="
expect "stranger cannot read the loan" "null" "$(call stranger getLoan '(0 : nat)')"
expect "stranger sees no loans" "vec \{\}" "$(call stranger listAllLoans)"
expect "target lender can read the request" "PENDING" "$(call lender getLoan '(0 : nat)')"
expect "target lender was notified" "loan_requested" "$(call lender getNotifications)"
expect "contract id resolves for the borrower" "PENDING" "$(call borrower getContractDetails "(\"CONTRACT_0_$BORROWER\")")"

echo "== funding rules =="
expect "borrower cannot fund own loan" "own loan" "$(call borrower fundLoan '(0 : nat)')"
expect "other lenders cannot fund" "another lender" "$(call stranger fundLoan '(0 : nat)')"
expect "target lender funds" "variant \{ ok" "$(call lender fundLoan '(0 : nat)')"
expect "cannot fund twice" "no longer available" "$(call lender fundLoan '(0 : nat)')"
expect "loan is FUNDED, not yet ACTIVE" "FUNDED" "$(call lender getLoan '(0 : nat)')"

echo "== signing =="
expect "stranger cannot sign" "Only the borrower or lender" "$(call stranger signLoan '(0 : nat, "x", "h")')"
expect "lender signs, waits" "Waiting for the other party" "$(call lender signLoan '(0 : nat, "agree", "h1")')"
expect "no double signing" "already signed" "$(call lender signLoan '(0 : nat, "agree", "h1")')"
expect "borrower signs, loan activates" "now active" "$(call borrower signLoan '(0 : nat, "agree", "h2")')"
expect "loan is ACTIVE" "ACTIVE" "$(call borrower getLoan '(0 : nat)')"
expect "collateral is locked" "isLocked = true" "$(call borrower getCollateralStatus '(0 : nat)')"

echo "== repayments (owed = 4000 + 39 interest = 4039) =="
expect "cannot overpay" "more than is still owed" "$(call borrower logRepayment '(0 : nat, 5000 : nat, "GCash", null, null, "")')"
expect "lender cannot log repayments" "Only the borrower" "$(call lender logRepayment '(0 : nat, 100 : nat, "Cash", null, null, "")')"
out=$(call borrower logRepayment '(0 : nat, 1000 : nat, "GCash", opt "https://example.com/receipt", null, "first")')
expect "borrower logs a payment" "REPAY-0-" "$out"
REPAY1=$(echo "$out" | grep -o 'REPAY-[0-9]*-[0-9]*' | head -n 1)
expect "javascript: evidence url is rejected" "must start with http" "$(call borrower logRepayment '(0 : nat, 100 : nat, "GCash", opt "javascript:alert(1)", null, "")')"
expect "stranger cannot confirm" "Only the lender" "$(call stranger confirmRepayment "(\"$REPAY1\", \"\")")"
expect "lender disputes" "disputed" "$(call lender disputeRepayment "(\"$REPAY1\", \"unsure\")")"
expect "disputed payment can still be confirmed" "confirmed successfully" "$(call lender confirmRepayment "(\"$REPAY1\", \"checked\")")"
expect "cannot confirm twice" "already settled" "$(call lender confirmRepayment "(\"$REPAY1\", \"\")")"
expect "confirmed total is tracked" "1_000" "$(call lender getConfirmedRepaymentTotal '(0 : nat)')"
out=$(call borrower logRepayment '(0 : nat, 3039 : nat, "Cash", null, null, "rest")')
REPAY2=$(echo "$out" | grep -o 'REPAY-[0-9]*-[0-9]*' | head -n 1)
expect "remaining balance can be logged" "REPAY-0-" "$out"
expect "lender confirms the last payment" "confirmed successfully" "$(call lender confirmRepayment "(\"$REPAY2\", \"\")")"
expect "loan completes when fully repaid" "COMPLETED" "$(call borrower getLoan '(0 : nat)')"
expect "collateral is released" "isLocked = false" "$(call borrower getCollateralStatus '(0 : nat)')"
expect "no repayments on a completed loan" "not open for repayments" "$(call borrower logRepayment '(0 : nat, 1 : nat, "Cash", null, null, "")')"

echo "== cancel and reject =="
call borrower createLoanRequest "(1000 : nat, 1000 : nat, 10 : nat, \"a\", \"VEHICLE\", 2000 : nat, principal \"$LENDER\")" >/dev/null
call borrower createLoanRequest "(1000 : nat, 1000 : nat, 10 : nat, \"b\", \"VEHICLE\", 2000 : nat, principal \"$LENDER\")" >/dev/null
expect "lender cannot cancel the borrower's request" "Only the borrower" "$(call lender cancelLoanRequest '(1 : nat)')"
expect "borrower cancels" "cancelled" "$(call borrower cancelLoanRequest '(1 : nat)')"
expect "stranger cannot reject" "Only the addressed lender" "$(call stranger rejectLoanRequest '(2 : nat, "no")')"
expect "lender rejects" "declined" "$(call lender rejectLoanRequest '(2 : nat, "not now")')"
expect "cancelled request cannot be funded" "no longer available" "$(call lender fundLoan '(1 : nat)')"
expect "borrower is told why" "loan_rejected|Declined" "$(call borrower getNotifications)"

echo "== defaults need a past-due date =="
call borrower createLoanRequest "(1000 : nat, 1000 : nat, 10 : nat, \"c\", \"VEHICLE\", 2000 : nat, principal \"$LENDER\")" >/dev/null
call lender fundLoan '(3 : nat)' >/dev/null
call lender signLoan '(3 : nat, "a", "h")' >/dev/null
call borrower signLoan '(3 : nat, "a", "h")' >/dev/null
expect "cannot default a loan that is not due" "^\(false\)" "$(call lender markLoanAsDefault '(3 : nat)')"
expect "cannot liquidate before the grace period" "^\(false\)" "$(call lender liquidateCollateral '(3 : nat)')"
expect "overdue sweep is owner-only" "vec \{\}" "$(call stranger checkOverduePayments)"
expect "sweep finds nothing yet" "vec \{\}" "$(call owner checkOverduePayments)"

echo "== backing out of a funded but unsigned loan =="
call borrower createLoanRequest "(500 : nat, 1000 : nat, 10 : nat, \"d\", \"VEHICLE\", 1000 : nat, principal \"$LENDER\")" >/dev/null   # loan 4
call lender fundLoan '(4 : nat)' >/dev/null
expect "collateral is locked once funded" "isLocked = true" "$(call borrower getCollateralStatus '(4 : nat)')"
expect "borrower can cancel before the agreement is signed" "variant \{ ok" "$(call borrower cancelLoanRequest '(4 : nat)')"
expect "loan 4 is CANCELLED" 'status = "CANCELLED"' "$(call borrower getLoan '(4 : nat)')"
expect "its collateral is released" "isLocked = false" "$(call borrower getCollateralStatus '(4 : nat)')"
call borrower createLoanRequest "(500 : nat, 1000 : nat, 10 : nat, \"e\", \"VEHICLE\", 1000 : nat, principal \"$LENDER\")" >/dev/null   # loan 5
call lender fundLoan '(5 : nat)' >/dev/null
expect "stranger cannot withdraw it" "Only the addressed lender" "$(call stranger rejectLoanRequest '(5 : nat, "x")')"
expect "lender can withdraw before signing" "variant \{ ok" "$(call lender rejectLoanRequest '(5 : nat, "changed my mind")')"
expect "loan 5 is REJECTED" 'status = "REJECTED"' "$(call borrower getLoan '(5 : nat)')"
expect "an active loan cannot be cancelled" "not yet active" "$(call borrower cancelLoanRequest '(3 : nat)')"
expect "an active loan cannot be withdrawn by the lender" "not yet active" "$(call lender rejectLoanRequest '(3 : nat, "x")')"

echo "== admin =="expect "non-owner gets no user list" "vec \{\}" "$(call stranger listUsersForAdmin)"
expect "owner sees users" "identityVerified" "$(call owner listUsersForAdmin)"
expect "non-owner cannot verify" "^\(false\)" "$(call stranger setIdentityVerified "(principal \"$BORROWER\", true)")"
expect "owner verifies the borrower" "^\(true\)" "$(call owner setIdentityVerified "(principal \"$BORROWER\", true)")"
expect "limit reflects verification" "isVerified = true" "$(call borrower getMyLoanLimit)"
expect "counterparty can see the verification" "identityVerified = true" "$(call lender getAccount "(principal \"$BORROWER\")")"
expect "counterparty cannot see the email" 'email = ""' "$(call lender getAccount "(principal \"$BORROWER\")")"
expect "non-owner cannot transfer ownership" "^\(false\)" "$(call stranger transferOwnership "(principal \"$STRANGER\")")"

echo "== ownership handover (how a browser/Internet Identity user becomes the admin) =="
expect "owner transfers ownership to another principal" "^\(true\)" "$(call owner transferOwnership "(principal \"$BORROWER\")")"
expect "new owner is reported" "$BORROWER" "$(call stranger getOwner)"
expect "new owner can list users" "identityVerified" "$(call borrower listUsersForAdmin)"
expect "old owner lost admin rights" "^\(vec \{\}\)" "$(call owner listUsersForAdmin)"
expect "old owner can no longer verify" "^\(false\)" "$(call owner setIdentityVerified "(principal \"$LENDER\", true)")"

echo
echo "passed: $PASS  failed: $FAIL"
[ "$FAIL" -eq 0 ]
