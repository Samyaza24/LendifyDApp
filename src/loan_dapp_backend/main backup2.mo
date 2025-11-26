// src/loan_dapp_backend/main.mo - Refactored with modular architecture
import Time "mo:base/Time";
import Principal "mo:base/Principal";
import Nat "mo:base/Nat";
import Text "mo:base/Text";

// Import custom modules
import Types "./lib/Types";
import UserManager "./lib/UserManager";
import LoanManager "./lib/LoanManager";
import SmartContractManager "./lib/SmartContractManager";

actor app {
  // Type aliases for public API
  type Timestamp = Types.Timestamp;
  type LoanId = Types.LoanId;
  type UserId = Types.UserId;

  // Re-export types for public API
  public type UserAccount = Types.UserAccount;
  public type PrivacySettings = Types.PrivacySettings;
  public type CollateralEscrow = Types.CollateralEscrow;
  public type RepaymentSchedule = Types.RepaymentSchedule;
  public type RepaymentInstallment = Types.RepaymentInstallment;
  public type SmartContractAction = Types.SmartContractAction;
  public type LoanAgreement = Types.LoanAgreement;
  public type Event = Types.Event;
  public type Signature = Types.Signature;
  public type Repayment = Types.Repayment;
  public type LoanRequest = Types.LoanRequest;
  public type Loan = Types.Loan;

  // Stable storage for upgrades
  stable var loansStable : [Loan] = [];
  stable var usersStable : [UserAccount] = [];
  stable var agreementsStable : [LoanAgreement] = [];
  stable var escrowsStable : [CollateralEscrow] = [];
  stable var schedulesStable : [RepaymentSchedule] = [];
  stable var actionsStable : [SmartContractAction] = [];
  
  // Initialize managers
  let userManager = UserManager.UserManager();
  let loanManager = LoanManager.LoanManager();
  let smartContractManager = SmartContractManager.SmartContractManager();

  // Canister upgrade hooks
  system func preupgrade() {
    loansStable := loanManager.getLoans();
    usersStable := userManager.getUsers();
    escrowsStable := smartContractManager.getEscrows();
    schedulesStable := smartContractManager.getSchedules();
    actionsStable := smartContractManager.getActions();
  };

  system func postupgrade() {
    loanManager.loadLoans(loansStable);
    userManager.loadUsers(usersStable);
    smartContractManager.loadEscrows(escrowsStable);
    smartContractManager.loadSchedules(schedulesStable);
    smartContractManager.loadActions(actionsStable);
    
    // Clear stable storage
    loansStable := [];
    usersStable := [];
    agreementsStable := [];
    escrowsStable := [];
    schedulesStable := [];
    actionsStable := [];
  };

  // Helper function for current timestamp
  func now() : Timestamp { Time.now() };

  // ============ USER ACCOUNT MANAGEMENT ============
  
  public shared(msg) func createAccount(name: Text, email: Text) : async Bool {
    userManager.createAccount(msg.caller, name, email, now())
  };

  public query func getAccount(userId: Principal) : async ?UserAccount {
    userManager.getAccount(userId)
  };

  public shared(msg) func hasAccount() : async Bool {
    userManager.hasAccount(msg.caller)
  };

  public shared(msg) func updateBorrowerProfile(
    fullName: Text,
    phoneNumber: Text,
    employmentStatus: Text,
    monthlyIncome: Nat,
    bankAccount: Text,
    identityVerified: Bool
  ) : async Bool {
    // Auto-create account if needed
    userManager.autoCreateAccount(msg.caller, now());
    // Update profile
    userManager.updateBorrowerProfile(
      msg.caller,
      fullName,
      phoneNumber,
      employmentStatus,
      monthlyIncome,
      bankAccount,
      identityVerified
    )
  };

  // ============ LOAN MANAGEMENT ============

  public shared(msg) func createLoanRequest(
    amount: Nat, 
    interestRate: Nat, 
    duration: Nat, 
    purpose: Text, 
    collateralType: Text,
    collateralAmount: Nat,
    targetLender: Principal
  ) : async Text {
    let borrower = msg.caller;
    
    // Auto-create account if needed
    userManager.autoCreateAccount(borrower, now());
    
    // Create loan and get contract ID
    let (_loanId, contractId) = loanManager.createLoan(
      borrower,
      targetLender,
      amount,
      interestRate,
      duration,
      purpose,
      collateralType,
      collateralAmount,
      now()
    );
    
    contractId
  };

  public shared(msg) func fundLoan(loanId: LoanId) : async Bool {
    let lender = msg.caller;
    let success = loanManager.fundLoan(loanId, lender, now());
    
    if (not success) { return false };
    
    // Get the funded loan for smart contract operations
    switch (loanManager.getLoan(loanId)) {
      case (?fundedLoan) {
        // SMART CONTRACT ENFORCEMENT: Automatically trigger mechanisms
        // 1. Lock collateral in escrow
        if (fundedLoan.collateralType != Types.COLLATERAL_NONE and fundedLoan.collateralAmount > 0) {
          ignore smartContractManager.lockCollateral(fundedLoan, now());
        };
        
        // 2. Create repayment schedule
        ignore smartContractManager.createRepaymentSchedule(fundedLoan, now());
        
        // 3. Activate the loan
        ignore loanManager.activateLoan(loanId);
        
        true
      };
      case null { false };
    }
  };

  // Re-export ContractAccess type
  public type ContractAccess = Types.ContractAccess;

  // Privacy-safe contract sharing
  public query func getContractDetails(contractId: Text, caller: Principal) : async ?LoanRequest {
    var foundLoan : ?LoanRequest = null;
    let allLoans = loanManager.getLoans();
    
    for (loan in allLoans.vals()) {
      let expectedContractId = "LOAN_" # Nat.toText(loan.id) # "_" # Principal.toText(loan.borrower);
      if (contractId == expectedContractId) {
        foundLoan := ?loan;
      };
    };
    
    switch (foundLoan) {
      case (?loan) {
        let isBorrower = Principal.equal(caller, loan.borrower);
        let isLender = switch (loan.lender) {
          case (?lender) { Principal.equal(caller, lender) };
          case null { false };
        };
        
        if (isBorrower or isLender) {
          ?loan
        } else {
          null
        }
      };
      case null { null };
    }
  };

  // Legacy create loan function (backward compatibility)
  public shared(msg) func createLoan(borrower: Principal, _amountText: Text, _dueTimestamp: Timestamp, terms: Text, _canonicalHash: Text) : async LoanId {
    let lender = msg.caller;
    userManager.autoCreateAccount(lender, now());
    
    let (loanId, _) = loanManager.createLoan(
      borrower,
      lender,
      1000, // Default amount
      500,  // Default 5%
      30,   // Default 30 days
      terms,
      Types.COLLATERAL_NONE,
      0,
      now()
    );
    
    loanId
  };

  public shared(msg) func signLoan(loanId: LoanId, sigText: Text, sigHash: Text) : async Bool {
    loanManager.signLoan(loanId, msg.caller, sigText, sigHash, now())
  };

  public shared(msg) func repayLoan(loanId: LoanId, amount: Nat, note: Text, eventHash: Text) : async Bool {
    loanManager.addRepayment(loanId, msg.caller, amount, note, eventHash, now())
  };

  // Submit a payment for lender confirmation (face-to-face payments)
  public shared(msg) func submitPaymentForConfirmation(loanId: LoanId, amount: Nat, note: Text) : async Bool {
    loanManager.addEvent(loanId, msg.caller, "PAYMENT_PENDING", Text.concat("Amount: ", Nat.toText(amount)) # " | Note: " # note, "", now())
  };

  // Lender confirms a pending payment
  public shared(msg) func confirmPayment(loanId: LoanId, amount: Nat, eventHash: Text) : async Bool {
    // Verify caller is the lender
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        let isLender = switch (loan.lender) {
          case (?lender) { Principal.equal(msg.caller, lender) };
          case null { false };
        };
        
        if (not isLender) { return false };
        
        // Add the confirmed repayment
        loanManager.addRepayment(loanId, msg.caller, amount, "Confirmed by lender", eventHash, now())
      };
      case null { false };
    }
  };

  public shared(msg) func addEvent(loanId: LoanId, kind: Text, payload: Text, eventHash: Text) : async Bool {
    loanManager.addEvent(loanId, msg.caller, kind, payload, eventHash, now())
  };

  public query func getLoan(loanId: LoanId) : async ?Loan {
    loanManager.getLoan(loanId)
  };

  public query func listLoansFor(principal: Principal) : async [LoanId] {
    loanManager.listLoansFor(principal)
  };

  public query func listAllLoans() : async [Loan] {
    loanManager.listAllLoans()
  };

  public query func verifyEventHash(loanId: LoanId, eventId: Nat, expectedHash: Text) : async Bool {
    loanManager.verifyEventHash(loanId, eventId, expectedHash)
  };

  // ============ SMART CONTRACT ENFORCEMENT FUNCTIONS ============

  public shared(msg) func lockCollateral(loanId: LoanId) : async Bool {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        // Only lender can lock collateral
        switch (loan.lender) {
          case (?lender) {
            if (not Principal.equal(msg.caller, lender)) { return false };
            smartContractManager.lockCollateral(loan, now())
          };
          case null { false };
        }
      };
      case null { false };
    }
  };

  public func createRepaymentSchedule(loanId: LoanId) : async Bool {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        smartContractManager.createRepaymentSchedule(loan, now())
      };
      case null { false };
    }
  };

  public func checkOverduePayments() : async [LoanId] {
    smartContractManager.checkOverduePayments(
      loanManager.getLoans,
      loanManager.updateLoanStatus,
      now()
    )
  };

  public func liquidateCollateral(loanId: LoanId) : async Bool {
    smartContractManager.liquidateCollateral(loanId, loanManager.updateLoanStatus, now())
  };

  public query func getContractActions(loanId: LoanId) : async [SmartContractAction] {
    smartContractManager.getContractActions(loanId)
  };

  public query func getCollateralStatus(loanId: LoanId) : async ?CollateralEscrow {
    smartContractManager.getCollateralStatus(loanId)
  };

  public query func getRepaymentSchedule(loanId: LoanId) : async ?RepaymentSchedule {
    smartContractManager.getRepaymentSchedule(loanId)
  };
};