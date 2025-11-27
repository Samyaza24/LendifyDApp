// lib/LoanManager.mo - Loan management module
import Time "mo:base/Time";
import Principal "mo:base/Principal";
import Buffer "mo:base/Buffer";
import Array "mo:base/Array";
import Nat "mo:base/Nat";
import Int "mo:base/Int";
import Types "./Types";

module {
  public type LoanRequest = Types.LoanRequest;
  public type Loan = Types.Loan;
  public type LoanId = Types.LoanId;
  public type Event = Types.Event;
  public type Signature = Types.Signature;
  public type Repayment = Types.Repayment;
  public type Timestamp = Types.Timestamp;

  public class LoanManager() {
    let loans = Buffer.Buffer<LoanRequest>(0);

    // Create loan request
    public func createLoan(
      borrower: Principal,
      targetLender: Principal,
      amount: Nat,
      interestRate: Nat,
      duration: Nat,
      purpose: Text,
      collateralType: Text,
      collateralAmount: Nat,
      now: Timestamp
    ) : (LoanId, Text) {
      let id : LoanId = loans.size();
      
      let riskLevel = calculateRiskLevel(amount, collateralAmount, collateralType);
      
      let ev : Event = {
        id = 0;
        kind = Types.EVENT_CREATED;
        caller = borrower;
        payload = "amount:" # Nat.toText(amount) # ",rate:" # Nat.toText(interestRate);
        timestamp = now;
        eventHash = "create-" # Nat.toText(id);
      };
      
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
        riskLevel = riskLevel;
        status = Types.STATUS_PENDING;
        createdAt = now;
        fundedAt = null;
        dueDate = null; // Set when funded
        lender = null;
        agreement = null;
        borrowerProfile = null;
        creditCheckRequired = false;
        minimumLenderRating = null;
        events = [ev];
        signatures = [];
        repayments = [];
        repaymentLogs = [];
        totalRepaid = 0;
        isOverdue = false;
        isDefaulted = false;
      };
      
      loans.add(loan);
      
      let contractId = "CONTRACT_" # Nat.toText(id) # "_" # Principal.toText(borrower);
      (id, contractId)
    };

    // Calculate risk level
    private func calculateRiskLevel(amount: Nat, collateralAmount: Nat, collateralType: Text) : Text {
      if (collateralType == Types.COLLATERAL_NONE) {
        return Types.RISK_HIGH;
      };
      
      if (collateralAmount >= amount) {
        return Types.RISK_LOW;
      } else if (collateralAmount >= amount / 2) {
        return Types.RISK_MEDIUM;
      } else {
        return Types.RISK_HIGH;
      };
    };

    // Fund a loan
    public func fundLoan(loanId: LoanId, lender: Principal, now: Timestamp) : Bool {
      if (loanId >= loans.size()) { return false };
      let currentLoan = loans.get(loanId);
      
      if (currentLoan.status != Types.STATUS_PENDING) { return false };
      
      // Calculate due date: current time + duration in days
      let nanosPerDay : Int = 86_400_000_000_000; // 24 hours in nanoseconds
      let durationInt : Int = currentLoan.duration; // Nat to Int conversion
      let dueTimestamp = now + (durationInt * nanosPerDay);
      
      let fundedLoan : LoanRequest = {
        id = currentLoan.id;
        borrower = currentLoan.borrower;
        targetLender = currentLoan.targetLender;
        amount = currentLoan.amount;
        interestRate = currentLoan.interestRate;
        duration = currentLoan.duration;
        purpose = currentLoan.purpose;
        collateralType = currentLoan.collateralType;
        collateralAmount = currentLoan.collateralAmount;
        riskLevel = currentLoan.riskLevel;
        status = Types.STATUS_FUNDED;
        createdAt = currentLoan.createdAt;
        fundedAt = ?now;
        dueDate = ?dueTimestamp;
        lender = ?lender;
        agreement = currentLoan.agreement;
        borrowerProfile = currentLoan.borrowerProfile;
        creditCheckRequired = currentLoan.creditCheckRequired;
        minimumLenderRating = currentLoan.minimumLenderRating;
        events = Array.append(currentLoan.events, [{
          id = currentLoan.events.size();
          kind = Types.EVENT_FUNDED;
          caller = lender;
          payload = "funded by lender";
          timestamp = now;
          eventHash = "fund-" # Nat.toText(loanId);
        }]);
        signatures = currentLoan.signatures;
        repayments = currentLoan.repayments;
        repaymentLogs = [];
        totalRepaid = 0;
        isOverdue = false;
        isDefaulted = false;
      };
      
      loans.put(loanId, fundedLoan);
      true
    };

    // Activate loan (change status to ACTIVE)
    public func activateLoan(loanId: LoanId) : Bool {
      if (loanId >= loans.size()) { return false };
      let currentLoan = loans.get(loanId);
      
      let activeLoan : LoanRequest = {
        id = currentLoan.id;
        borrower = currentLoan.borrower;
        targetLender = currentLoan.targetLender;
        amount = currentLoan.amount;
        interestRate = currentLoan.interestRate;
        duration = currentLoan.duration;
        purpose = currentLoan.purpose;
        collateralType = currentLoan.collateralType;
        collateralAmount = currentLoan.collateralAmount;
        riskLevel = currentLoan.riskLevel;
        status = Types.STATUS_ACTIVE;
        createdAt = currentLoan.createdAt;
        fundedAt = currentLoan.fundedAt;
        dueDate = currentLoan.dueDate;
        lender = currentLoan.lender;
        agreement = currentLoan.agreement;
        borrowerProfile = currentLoan.borrowerProfile;
        creditCheckRequired = currentLoan.creditCheckRequired;
        minimumLenderRating = currentLoan.minimumLenderRating;
        events = currentLoan.events;
        signatures = currentLoan.signatures;
        repayments = currentLoan.repayments;
        repaymentLogs = currentLoan.repaymentLogs;
        totalRepaid = currentLoan.totalRepaid;
        isOverdue = currentLoan.isOverdue;
        isDefaulted = currentLoan.isDefaulted;
      };
      
      loans.put(loanId, activeLoan);
      true
    };

    // Sign loan
    public func signLoan(loanId: LoanId, signer: Principal, sigText: Text, sigHash: Text, now: Timestamp) : Bool {
      if (loanId >= loans.size()) { return false };
      let currentLoan = loans.get(loanId);
      
      let s : Signature = { 
        signer = signer; 
        sigText = sigText; 
        timestamp = now; 
        sigHash = sigHash 
      };
      
      let newSignatures = Array.append<Signature>(currentLoan.signatures, [s]);

      let ev : Event = {
        id = currentLoan.events.size();
        kind = Types.EVENT_SIGNED;
        caller = signer;
        payload = sigText;
        timestamp = now;
        eventHash = sigHash;
      };
      
      let newEvents = Array.append<Event>(currentLoan.events, [ev]);

      // Check if both parties signed
      var seenBorrower = false;
      var seenLender = false;
      for (sig in newSignatures.vals()) {
        if (Principal.equal(sig.signer, currentLoan.borrower)) { seenBorrower := true };
        switch (currentLoan.lender) {
          case (?lenderPrincipal) {
            if (Principal.equal(sig.signer, lenderPrincipal)) { seenLender := true };
          };
          case null { };
        };
      };
      
      let finalEvents = if (seenBorrower and seenLender and currentLoan.status != Types.STATUS_ACTIVE) {
        let actEv : Event = { 
          id = newEvents.size(); 
          kind = Types.EVENT_ACTIVATED; 
          caller = signer; 
          payload = "activated"; 
          timestamp = now; 
          eventHash = sigHash 
        };
        Array.append<Event>(newEvents, [actEv])
      } else {
        newEvents
      };
      
      let finalStatus = if (seenBorrower and seenLender and currentLoan.status != Types.STATUS_ACTIVE) {
        Types.STATUS_ACTIVE
      } else {
        currentLoan.status
      };

      let updatedLoan : LoanRequest = {
        id = currentLoan.id;
        borrower = currentLoan.borrower;
        targetLender = currentLoan.targetLender;
        amount = currentLoan.amount;
        interestRate = currentLoan.interestRate;
        duration = currentLoan.duration;
        purpose = currentLoan.purpose;
        collateralType = currentLoan.collateralType;
        collateralAmount = currentLoan.collateralAmount;
        riskLevel = currentLoan.riskLevel;
        status = finalStatus;
        createdAt = currentLoan.createdAt;
        fundedAt = currentLoan.fundedAt;
        dueDate = currentLoan.dueDate;
        lender = currentLoan.lender;
        agreement = currentLoan.agreement;
        borrowerProfile = currentLoan.borrowerProfile;
        creditCheckRequired = currentLoan.creditCheckRequired;
        minimumLenderRating = currentLoan.minimumLenderRating;
        events = finalEvents;
        signatures = newSignatures;
        repayments = currentLoan.repayments;
        repaymentLogs = currentLoan.repaymentLogs;
        totalRepaid = currentLoan.totalRepaid;
        isOverdue = currentLoan.isOverdue;
        isDefaulted = currentLoan.isDefaulted;
      };
      
      loans.put(loanId, updatedLoan);
      true
    };

    // Add repayment
    public func addRepayment(loanId: LoanId, caller: Principal, amount: Nat, note: Text, eventHash: Text, now: Timestamp) : Bool {
      if (loanId >= loans.size()) { return false };
      let currentLoan = loans.get(loanId);
      
      let rep : Repayment = { 
        amount = amount; 
        note = note; 
        timestamp = now; 
        eventHash = eventHash 
      };
      
      let newRepayments = Array.append<Repayment>(currentLoan.repayments, [rep]);

      let ev : Event = {
        id = currentLoan.events.size();
        kind = Types.EVENT_REPAYMENT;
        caller = caller;
        payload = "amount:" # Nat.toText(amount);
        timestamp = now;
        eventHash = eventHash;
      };
      
      let newEvents = Array.append<Event>(currentLoan.events, [ev]);

      let updatedLoan : LoanRequest = {
        id = currentLoan.id;
        borrower = currentLoan.borrower;
        targetLender = currentLoan.targetLender;
        amount = currentLoan.amount;
        interestRate = currentLoan.interestRate;
        duration = currentLoan.duration;
        purpose = currentLoan.purpose;
        collateralType = currentLoan.collateralType;
        collateralAmount = currentLoan.collateralAmount;
        riskLevel = currentLoan.riskLevel;
        status = currentLoan.status;
        createdAt = currentLoan.createdAt;
        fundedAt = currentLoan.fundedAt;
        dueDate = currentLoan.dueDate;
        lender = currentLoan.lender;
        agreement = currentLoan.agreement;
        borrowerProfile = currentLoan.borrowerProfile;
        creditCheckRequired = currentLoan.creditCheckRequired;
        minimumLenderRating = currentLoan.minimumLenderRating;
        events = newEvents;
        signatures = currentLoan.signatures;
        repayments = newRepayments;
        repaymentLogs = currentLoan.repaymentLogs;
        totalRepaid = currentLoan.totalRepaid;
        isOverdue = currentLoan.isOverdue;
        isDefaulted = currentLoan.isDefaulted;
      };
      
      loans.put(loanId, updatedLoan);
      true
    };

    // Add generic event
    public func addEvent(loanId: LoanId, caller: Principal, kind: Text, payload: Text, eventHash: Text, now: Timestamp) : Bool {
      if (loanId >= loans.size()) { return false };
      let currentLoan = loans.get(loanId);
      
      let ev : Event = { 
        id = currentLoan.events.size(); 
        kind = kind; 
        caller = caller; 
        payload = payload; 
        timestamp = now; 
        eventHash = eventHash 
      };
      
      let newEvents = Array.append<Event>(currentLoan.events, [ev]);
      let newStatus = if (kind == Types.EVENT_DISPUTE) { Types.STATUS_DISPUTE } else { currentLoan.status };

      let updatedLoan : LoanRequest = {
        id = currentLoan.id;
        borrower = currentLoan.borrower;
        targetLender = currentLoan.targetLender;
        amount = currentLoan.amount;
        interestRate = currentLoan.interestRate;
        duration = currentLoan.duration;
        purpose = currentLoan.purpose;
        collateralType = currentLoan.collateralType;
        collateralAmount = currentLoan.collateralAmount;
        riskLevel = currentLoan.riskLevel;
        status = newStatus;
        createdAt = currentLoan.createdAt;
        fundedAt = currentLoan.fundedAt;
        dueDate = currentLoan.dueDate;
        lender = currentLoan.lender;
        agreement = currentLoan.agreement;
        borrowerProfile = currentLoan.borrowerProfile;
        creditCheckRequired = currentLoan.creditCheckRequired;
        minimumLenderRating = currentLoan.minimumLenderRating;
        events = newEvents;
        signatures = currentLoan.signatures;
        repayments = currentLoan.repayments;
        repaymentLogs = currentLoan.repaymentLogs;
        totalRepaid = currentLoan.totalRepaid;
        isOverdue = currentLoan.isOverdue;
        isDefaulted = currentLoan.isDefaulted;
      };
      
      loans.put(loanId, updatedLoan);
      true
    };

    // Update loan status
    public func updateLoanStatus(loanId: LoanId, newStatus: Text) : Bool {
      if (loanId >= loans.size()) { return false };
      let currentLoan = loans.get(loanId);

      let updatedLoan : LoanRequest = {
        id = currentLoan.id;
        borrower = currentLoan.borrower;
        targetLender = currentLoan.targetLender;
        amount = currentLoan.amount;
        interestRate = currentLoan.interestRate;
        duration = currentLoan.duration;
        purpose = currentLoan.purpose;
        collateralType = currentLoan.collateralType;
        collateralAmount = currentLoan.collateralAmount;
        riskLevel = currentLoan.riskLevel;
        status = newStatus;
        createdAt = currentLoan.createdAt;
        fundedAt = currentLoan.fundedAt;
        dueDate = currentLoan.dueDate;
        lender = currentLoan.lender;
        agreement = currentLoan.agreement;
        borrowerProfile = currentLoan.borrowerProfile;
        creditCheckRequired = currentLoan.creditCheckRequired;
        minimumLenderRating = currentLoan.minimumLenderRating;
        events = currentLoan.events;
        signatures = currentLoan.signatures;
        repayments = currentLoan.repayments;
        repaymentLogs = currentLoan.repaymentLogs;
        totalRepaid = currentLoan.totalRepaid;
        isOverdue = currentLoan.isOverdue;
        isDefaulted = currentLoan.isDefaulted;
      };

      loans.put(loanId, updatedLoan);
      true
    };

    // Update total repaid amount when repayment is confirmed
    public func updateTotalRepaid(loanId: LoanId, additionalAmount: Nat) : Bool {
      if (loanId >= loans.size()) { return false };
      let currentLoan = loans.get(loanId);

      let newTotalRepaid = currentLoan.totalRepaid + additionalAmount;

      let updatedLoan : LoanRequest = {
        id = currentLoan.id;
        borrower = currentLoan.borrower;
        targetLender = currentLoan.targetLender;
        amount = currentLoan.amount;
        interestRate = currentLoan.interestRate;
        duration = currentLoan.duration;
        purpose = currentLoan.purpose;
        collateralType = currentLoan.collateralType;
        collateralAmount = currentLoan.collateralAmount;
        riskLevel = currentLoan.riskLevel;
        status = currentLoan.status;
        createdAt = currentLoan.createdAt;
        fundedAt = currentLoan.fundedAt;
        dueDate = currentLoan.dueDate;
        lender = currentLoan.lender;
        agreement = currentLoan.agreement;
        borrowerProfile = currentLoan.borrowerProfile;
        creditCheckRequired = currentLoan.creditCheckRequired;
        minimumLenderRating = currentLoan.minimumLenderRating;
        events = currentLoan.events;
        signatures = currentLoan.signatures;
        repayments = currentLoan.repayments;
        repaymentLogs = currentLoan.repaymentLogs;
        totalRepaid = newTotalRepaid;
        isOverdue = currentLoan.isOverdue;
        isDefaulted = currentLoan.isDefaulted;
      };

      loans.put(loanId, updatedLoan);
      true
    };

    // Get loan by ID
    public func getLoan(loanId: LoanId) : ?LoanRequest {
      if (loanId >= loans.size()) { return null };
      ?loans.get(loanId)
    };

    // List loans for a user
    public func listLoansFor(principal: Principal) : [LoanId] {
      let result = Buffer.Buffer<LoanId>(0);
      var i = 0;
      while (i < loans.size()) {
        let loan = loans.get(i);
        let isParticipant = switch (loan.lender) {
          case (?lenderPrincipal) {
            Principal.equal(lenderPrincipal, principal) or Principal.equal(loan.borrower, principal)
          };
          case null {
            Principal.equal(loan.borrower, principal)
          };
        };
        if (isParticipant) {
          result.add(i);
        };
        i += 1;
      };
      Buffer.toArray(result)
    };

    // List all loans (for marketplace/loan requests view)
    public func listAllLoans() : [Loan] {
      let result = Buffer.Buffer<Loan>(0);
      var i = 0;
      while (i < loans.size()) {
        result.add(loans.get(i));
        i += 1;
      };
      Buffer.toArray(result)
    };

    // Verify event hash
    public func verifyEventHash(loanId: LoanId, eventId: Nat, expectedHash: Text) : Bool {
      if (loanId >= loans.size()) { return false };
      let loan = loans.get(loanId);
      if (eventId >= loan.events.size()) { return false };
      loan.events[eventId].eventHash == expectedHash
    };

    // Get all loans (for stable storage)
    public func getLoans() : [LoanRequest] {
      Buffer.toArray(loans)
    };

    // Load loans from stable storage
    public func loadLoans(stableLoans: [LoanRequest]) : () {
      for (loan in stableLoans.vals()) {
        loans.add(loan);
      };
    };

    // Get loans size
    public func size() : Nat {
      loans.size()
    };
  }
}
