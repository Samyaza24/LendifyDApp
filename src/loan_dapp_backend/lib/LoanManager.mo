// lib/LoanManager.mo - Loan management module
import Principal "mo:base/Principal";
import Buffer "mo:base/Buffer";
import Array "mo:base/Array";
import Nat "mo:base/Nat";
import Text "mo:base/Text";
import Iter "mo:base/Iter";
import Types "./Types";
import Finance "./Finance";

module {
  public type LoanRequest = Types.LoanRequest;
  public type Loan = Types.Loan;
  public type LoanId = Types.LoanId;
  public type Event = Types.Event;
  public type Signature = Types.Signature;
  public type Timestamp = Types.Timestamp;

  // The one place a contract id is built or read: CONTRACT_<loanId>_<borrower>
  public func contractIdOf(loan : LoanRequest) : Text {
    "CONTRACT_" # Nat.toText(loan.id) # "_" # Principal.toText(loan.borrower)
  };

  public func parseContractId(contractId : Text) : ?LoanId {
    let parts = Iter.toArray(Text.split(contractId, #char '_'));
    if (parts.size() == 3 and parts[0] == "CONTRACT") { Nat.fromText(parts[1]) } else { null }
  };

  public class LoanManager() {
    let loans = Buffer.Buffer<LoanRequest>(0);

    func appendEvent(loan : LoanRequest, kind : Text, caller : Principal, payload : Text, eventHash : Text, now : Timestamp) : [Event] {
      Array.append<Event>(loan.events, [{
        id = loan.events.size();
        kind = kind;
        caller = caller;
        payload = payload;
        timestamp = now;
        eventHash = eventHash;
      }])
    };

    // Create loan request; returns its id and contract id
    public func createLoan(
      borrower : Principal,
      targetLender : Principal,
      amount : Nat,
      interestRate : Nat,
      duration : Nat,
      purpose : Text,
      collateralType : Text,
      collateralAmount : Nat,
      now : Timestamp
    ) : (LoanId, Text) {
      let id : LoanId = loans.size();

      let loan : LoanRequest = {
        id = id;
        borrower = borrower;
        targetLender = targetLender;
        amount = amount;
        interestRate = interestRate;
        duration = duration;
        purpose = purpose;
        collateralType = collateralType;
        collateralAmount = collateralAmount;
        riskLevel = calculateRiskLevel(amount, collateralAmount, collateralType);
        status = Types.STATUS_PENDING;
        createdAt = now;
        fundedAt = null;
        dueDate = null; // Set when funded
        lender = null;
        agreement = null;
        borrowerProfile = null;
        creditCheckRequired = false;
        minimumLenderRating = null;
        events = [{
          id = 0;
          kind = Types.EVENT_CREATED;
          caller = borrower;
          payload = "amount:" # Nat.toText(amount) # ",rate:" # Nat.toText(interestRate);
          timestamp = now;
          eventHash = "create-" # Nat.toText(id);
        }];
        signatures = [];
        repayments = [];
        repaymentLogs = [];
        totalRepaid = 0;
        isOverdue = false;
        isDefaulted = false;
      };

      loans.add(loan);
      (id, contractIdOf(loan))
    };

    func calculateRiskLevel(amount : Nat, collateralAmount : Nat, collateralType : Text) : Text {
      if (collateralType == Types.COLLATERAL_NONE) { return Types.RISK_HIGH };
      if (collateralAmount >= amount) { Types.RISK_LOW }
      else if (collateralAmount >= amount / 2) { Types.RISK_MEDIUM }
      else { Types.RISK_HIGH }
    };

    // Lender accepts a pending request. The loan is FUNDED (term starts, due date
    // is set) and becomes ACTIVE once both parties have signed.
    public func fundLoan(loanId : LoanId, lender : Principal, now : Timestamp) : Bool {
      switch (getLoan(loanId)) {
        case null { false };
        case (?loan) {
          if (loan.status != Types.STATUS_PENDING) { return false };
          let durationInt : Int = loan.duration;
          loans.put(loanId, {
            loan with
            status = Types.STATUS_FUNDED;
            fundedAt = ?now;
            dueDate = ?(now + durationInt * Finance.NANOS_PER_DAY);
            lender = ?lender;
            events = appendEvent(loan, Types.EVENT_FUNDED, lender, "funded by lender", "fund-" # Nat.toText(loanId), now);
          });
          true
        };
      }
    };

    // Record a signature. Only a FUNDED loan can be signed, once per party. When
    // both parties have signed the loan becomes ACTIVE.
    public func signLoan(loanId : LoanId, signer : Principal, sigText : Text, sigHash : Text, now : Timestamp) : Bool {
      switch (getLoan(loanId)) {
        case null { false };
        case (?loan) {
          if (loan.status != Types.STATUS_FUNDED) { return false };
          for (existing in loan.signatures.vals()) {
            if (Principal.equal(existing.signer, signer)) { return false };
          };

          let signatures = Array.append<Signature>(loan.signatures, [{
            signer = signer;
            sigText = sigText;
            timestamp = now;
            sigHash = sigHash;
          }]);
          let events = appendEvent(loan, Types.EVENT_SIGNED, signer, sigText, sigHash, now);

          var seenBorrower = false;
          var seenLender = false;
          for (sig in signatures.vals()) {
            if (Principal.equal(sig.signer, loan.borrower)) { seenBorrower := true };
            switch (loan.lender) {
              case (?l) { if (Principal.equal(sig.signer, l)) { seenLender := true } };
              case null {};
            };
          };
          let activate = seenBorrower and seenLender;
          let updated : LoanRequest = { loan with signatures = signatures; events = events };
          loans.put(loanId, if (activate) {
            { updated with
              status = Types.STATUS_ACTIVE;
              events = appendEvent(updated, Types.EVENT_ACTIVATED, signer, "activated", sigHash, now) }
          } else { updated });
          true
        };
      }
    };

    // Append an event (history only; never changes the loan's status)
    public func addEvent(loanId : LoanId, caller : Principal, kind : Text, payload : Text, eventHash : Text, now : Timestamp) : Bool {
      switch (getLoan(loanId)) {
        case null { false };
        case (?loan) {
          loans.put(loanId, { loan with events = appendEvent(loan, kind, caller, payload, eventHash, now) });
          true
        };
      }
    };

    public func updateLoanStatus(loanId : LoanId, newStatus : Text) : Bool {
      switch (getLoan(loanId)) {
        case null { false };
        case (?loan) {
          loans.put(loanId, {
            loan with
            status = newStatus;
            isDefaulted = (newStatus == Types.STATUS_DEFAULTED);
            isOverdue = (newStatus == Types.STATUS_INCOMPLETE);
          });
          true
        };
      }
    };

    // Total of repayments the lender has confirmed so far
    public func updateTotalRepaid(loanId : LoanId, additionalAmount : Nat) : Bool {
      switch (getLoan(loanId)) {
        case null { false };
        case (?loan) {
          loans.put(loanId, { loan with totalRepaid = loan.totalRepaid + additionalAmount });
          true
        };
      }
    };

    public func getLoan(loanId : LoanId) : ?LoanRequest {
      if (loanId >= loans.size()) { null } else { ?loans.get(loanId) }
    };

    // Loans where the principal is the borrower or the lender
    public func listLoansFor(principal : Principal) : [LoanId] {
      let result = Buffer.Buffer<LoanId>(0);
      for (loan in loans.vals()) {
        let asLender = switch (loan.lender) {
          case (?l) { Principal.equal(l, principal) };
          case null { false };
        };
        if (asLender or Principal.equal(loan.borrower, principal)) { result.add(loan.id) };
      };
      Buffer.toArray(result)
    };

    public func verifyEventHash(loanId : LoanId, eventId : Nat, expectedHash : Text) : Bool {
      switch (getLoan(loanId)) {
        case null { false };
        case (?loan) {
          if (eventId >= loan.events.size()) { false } else { loan.events[eventId].eventHash == expectedHash }
        };
      }
    };

    // All loans (read paths and stable storage)
    public func getLoans() : [LoanRequest] { Buffer.toArray(loans) };

    public func loadLoans(stableLoans : [LoanRequest]) : () {
      for (loan in stableLoans.vals()) { loans.add(loan) };
    };

    public func size() : Nat { loans.size() };
  }
}
