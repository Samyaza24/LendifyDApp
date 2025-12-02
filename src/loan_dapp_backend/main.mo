import Time "mo:base/Time";
import Principal "mo:base/Principal";
import Nat "mo:base/Nat";
import Text "mo:base/Text";
import Int "mo:base/Int";
import Array "mo:base/Array";

import Types "./lib/Types";
import UserManager "./lib/UserManager";
import LoanManager "./lib/LoanManager";
import SmartContractManager "./lib/SmartContractManager";
import RepaymentController "./lib/RepaymentController";
import NotificationController "./lib/NotificationController";


actor app {
  // Type aliases for public API
  type Timestamp = Types.Timestamp;
  type LoanId = Types.LoanId;
  type UserId = Types.UserId;

  // export types for public API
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
  public type RepaymentLog = Types.RepaymentLog;
  public type LenderResponse = Types.LenderResponse;
  public type Notification = Types.Notification;
  public type Badge = Types.Badge;
  public type BorrowerStats = Types.BorrowerStats;
  public type LenderStats = Types.LenderStats;
  public type LoanRequest = Types.LoanRequest;
  public type Loan = Types.Loan;

  // Stable storage for upgrades
  stable var loansStable : [Loan] = [];
  stable var usersStable : [UserAccount] = [];
  stable var agreementsStable : [LoanAgreement] = [];
  stable var escrowsStable : [CollateralEscrow] = [];
  stable var schedulesStable : [RepaymentSchedule] = [];
  stable var actionsStable : [SmartContractAction] = [];
  stable var repaymentLogsStable : [(Text, RepaymentLog)] = [];
  stable var notificationsStable : [(Text, Notification)] = [];
  
  // Initialize managers
  let userManager = UserManager.UserManager();
  let loanManager = LoanManager.LoanManager();
  let smartContractManager = SmartContractManager.SmartContractManager();
  let repaymentController = RepaymentController.RepaymentController();
  let notificationController = NotificationController.NotificationController();

  // Canister upgrade hooks
  system func preupgrade() {
    loansStable := loanManager.getLoans();
    usersStable := userManager.getUsers();
    escrowsStable := smartContractManager.getEscrows();
    schedulesStable := smartContractManager.getSchedules();
    actionsStable := smartContractManager.getActions();
    repaymentLogsStable := repaymentController.exportLogs();
    notificationsStable := notificationController.exportNotifications();
  };

  system func postupgrade() {
    loanManager.loadLoans(loansStable);
    userManager.loadUsers(usersStable);
    smartContractManager.loadEscrows(escrowsStable);
    smartContractManager.loadSchedules(schedulesStable);
    smartContractManager.loadActions(actionsStable);
    repaymentController.importLogs(repaymentLogsStable);
    notificationController.importNotifications(notificationsStable);
    
    // Clear stable storage
    loansStable := [];
    usersStable := [];
    agreementsStable := [];
    escrowsStable := [];
    schedulesStable := [];
    actionsStable := [];
    repaymentLogsStable := [];
    notificationsStable := [];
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
        // 1. Lock collateral in escrow
        if (fundedLoan.collateralType != Types.COLLATERAL_NONE and fundedLoan.collateralAmount > 0) {
          ignore smartContractManager.lockCollateral(fundedLoan, now());
        };
        
        // 2. Create repayment schedule
        ignore smartContractManager.createRepaymentSchedule(fundedLoan, now());

        // 2.5 Notify borrower that loan was funded
        ignore notificationController.notifyLoanFunded(fundedLoan.borrower, loanId, fundedLoan.amount, now());
        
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
    // Capture status before signing
    var prevStatus : Text = Types.STATUS_PENDING;
    switch (loanManager.getLoan(loanId)) {
      case (?loan) { prevStatus := loan.status };
      case null {};
    };

    let didSign = loanManager.signLoan(loanId, msg.caller, sigText, sigHash, now());

    // If the loan transitioned to ACTIVE, increment active loans for borrower and lender
    if (didSign) {
      switch (loanManager.getLoan(loanId)) {
        case (?updated) {
          if (updated.status == Types.STATUS_ACTIVE and prevStatus != Types.STATUS_ACTIVE) {
            // Increment borrower's active loans
            ignore userManager.updateActiveLoans(updated.borrower, 1);
            // Increment lender's active loans if present
            switch (updated.lender) {
              case (?lnr) { ignore userManager.updateActiveLoans(lnr, 1) };
              case null {};
            };
            // Recompute borrower stats after activation
            let borrowerPrincipal = updated.borrower;
            let loanIds = loanManager.listLoansFor(borrowerPrincipal);
            var activeCount : Nat = 0;
            var completedCount : Nat = 0;
            var defaultedCount : Nat = 0;
            var totalAmountBorrowed : Nat = 0;
            var totalLoansReceived : Nat = 0;
            var lastBorrowedAt : ?Timestamp = null;
            for (lid in loanIds.vals()) {
              switch (loanManager.getLoan(lid)) {
                case (?l) {
                  if (Principal.equal(l.borrower, borrowerPrincipal)) {
                    totalLoansReceived += 1;
                    totalAmountBorrowed += l.amount;
                    if (l.status == Types.STATUS_ACTIVE or l.status == Types.STATUS_FUNDED) { activeCount += 1 };
                    if (l.status == Types.STATUS_COMPLETED) { completedCount += 1 };
                    if (l.status == Types.STATUS_DEFAULTED) { defaultedCount += 1 };
                    let ts = l.createdAt;
                    switch (lastBorrowedAt) { case (?prev) { if (ts > prev) { lastBorrowedAt := ?ts } }; case null { lastBorrowedAt := ?ts } };
                  };
                };
                case null {};
              };
            };
            ignore userManager.setBorrowerStats(borrowerPrincipal, {
              totalLoansReceived = totalLoansReceived;
              totalAmountBorrowed = totalAmountBorrowed;
              activeLoans = activeCount;
              completedLoans = completedCount;
              defaultedLoans = defaultedCount;
              onTimePaymentRatio = 0;
              latePayments = 0;
              disputes = 0;
              averageRepaymentTime = 0;
              lastBorrowedAt = lastBorrowedAt;
            });
          };
        };
        case null {};
      };
    };

    didSign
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

  // ============ REPAYMENT LOGGING SYSTEM ============

  // Borrower logs a repayment
  public shared(msg) func logRepayment(
    loanId: LoanId,
    amount: Nat,
    paymentMethod: Text,
    evidenceUrl: ?Text,
    evidenceHash: ?Text,
    notes: Text
  ) : async { #ok : Text; #err : Text } {
    // Check if loan exists and is ACTIVE (both parties signed)
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        // Check if loan is ACTIVE (both borrower and lender have signed)
        if (loan.status != Types.STATUS_ACTIVE) {
          return #err("Loan must be active. Both borrower and lender must sign first.");
        };
        
        // Check if caller is the borrower
        if (not Principal.equal(msg.caller, loan.borrower)) {
          return #err("Only the borrower can log repayments");
        };
        
        let repaymentId = repaymentController.logRepayment(
          loanId,
          msg.caller,
          amount,
          paymentMethod,
          evidenceUrl,
          evidenceHash,
          notes,
          now()
        );

        // Notify lender
        switch (loan.lender) {
          case (?lender) {
            ignore notificationController.notifyRepaymentSubmitted(lender, loanId, repaymentId, amount, now());
          };
          case null {};
        };

        #ok(repaymentId)
      };
      case null {
        #err("Loan not found")
      };
    };
  };

  // Lender confirms repayment
  public shared(msg) func confirmRepayment(repaymentId: Text, notes: Text) : async { #ok : Text; #err : Text } {
    // Get repayment log first to verify lender
    switch (repaymentController.getRepaymentLog(repaymentId)) {
      case (?log) {
        // Get loan to verify caller is the lender
        switch (loanManager.getLoan(log.loanId)) {
          case (?loan) {
            switch (loan.lender) {
              case (?lender) {
                if (not Principal.equal(msg.caller, lender)) {
                  return #err("Only the lender can confirm repayments");
                };
                
                let success = repaymentController.confirmRepayment(repaymentId, msg.caller, notes, now());
                
                if (success) {
                  // Create event history entry for the confirmed repayment
                  let timestamp = now();
                  let eventHash = "repayment-confirmed:" # repaymentId # ":" # Nat.toText(log.amount) # ":" # Int.toText(timestamp);
                  ignore loanManager.addEvent(
                    log.loanId,
                    msg.caller,
                    Types.EVENT_REPAYMENT_CONFIRMED,
                    "Repayment confirmed: id=" # repaymentId # ", amount=" # Nat.toText(log.amount) # (if (notes == "") { "" } else { ", notes=" # notes }),
                    eventHash,
                    timestamp
                  );
                  
                  // Update loan's total repaid amount
                  ignore loanManager.updateTotalRepaid(log.loanId, log.amount);

                  // If fully repaid, mark the loan as COMPLETED
                  switch (loanManager.getLoan(log.loanId)) {
                    case (?updatedLoan) {
                      // Compute total owed (principal + term interest) using rounded daily simple interest
                      // interest = amount * rateBP * durationDays / (365 * 10000)
                      let amountNat : Nat = updatedLoan.amount;
                      let rateBP : Nat = updatedLoan.interestRate;
                      let durationDaysNat : Nat = Int.abs(updatedLoan.duration);
                      let denomNat : Nat = 365 * 10000;
                      let interestNumeratorNat : Nat = amountNat * rateBP * durationDaysNat;
                      let interestRoundedNat : Nat = (interestNumeratorNat + (denomNat / 2)) / denomNat; // round to nearest
                      let totalOwed : Nat = amountNat + interestRoundedNat;

                      // Confirmed total including this repayment
                      let confirmedTotal : Nat = repaymentController.getConfirmedTotal(updatedLoan.id);

                      if (confirmedTotal >= totalOwed and (updatedLoan.status == Types.STATUS_ACTIVE or updatedLoan.status == Types.STATUS_FUNDED)) {
                        ignore loanManager.updateLoanStatus(updatedLoan.id, Types.STATUS_COMPLETED);
                        // Decrement active loan counters for both parties
                        ignore userManager.updateActiveLoans(updatedLoan.borrower, -1);
                        switch (updatedLoan.lender) {
                          case (?lnr2) { ignore userManager.updateActiveLoans(lnr2, -1) };
                          case null {};
                        };
                        // Recompute borrower stats after completion
                        let borrowerPrincipal2 = updatedLoan.borrower;
                        let loanIds2 = loanManager.listLoansFor(borrowerPrincipal2);
                        var activeCount2 : Nat = 0;
                        var completedCount2 : Nat = 0;
                        var defaultedCount2 : Nat = 0;
                        var totalAmountBorrowed2 : Nat = 0;
                        var totalLoansReceived2 : Nat = 0;
                        var lastBorrowedAt2 : ?Timestamp = null;
                        for (lid2 in loanIds2.vals()) {
                          switch (loanManager.getLoan(lid2)) {
                            case (?l2) {
                              if (Principal.equal(l2.borrower, borrowerPrincipal2)) {
                                totalLoansReceived2 += 1;
                                totalAmountBorrowed2 += l2.amount;
                                if (l2.status == Types.STATUS_ACTIVE or l2.status == Types.STATUS_FUNDED) { activeCount2 += 1 };
                                if (l2.status == Types.STATUS_COMPLETED) { completedCount2 += 1 };
                                if (l2.status == Types.STATUS_DEFAULTED) { defaultedCount2 += 1 };
                                let ts2 = l2.createdAt;
                                switch (lastBorrowedAt2) { case (?prev2) { if (ts2 > prev2) { lastBorrowedAt2 := ?ts2 } }; case null { lastBorrowedAt2 := ?ts2 } };
                              };
                            };
                            case null {};
                          };
                        };
                        ignore userManager.setBorrowerStats(borrowerPrincipal2, {
                          totalLoansReceived = totalLoansReceived2;
                          totalAmountBorrowed = totalAmountBorrowed2;
                          activeLoans = activeCount2;
                          completedLoans = completedCount2;
                          defaultedLoans = defaultedCount2;
                          onTimePaymentRatio = 0;
                          latePayments = 0;
                          disputes = 0;
                          averageRepaymentTime = 0;
                          lastBorrowedAt = lastBorrowedAt2;
                        });
                        // Optional: award borrower completion bonus
                        ignore userManager.addLoanCompletionBonus(updatedLoan.borrower);
                        // Optional: notify both parties
                        ignore notificationController.createNotification(
                          updatedLoan.borrower,
                          Types.NOTIF_CATEGORY_BORROWER,
                          "loan_completed",
                          "Loan Completed",
                          "Your loan has been fully repaid and marked as completed.",
                          ?updatedLoan.id,
                          null,
                          null,
                          now()
                        );
                        switch (updatedLoan.lender) {
                          case (?lnr) {
                            ignore notificationController.createNotification(
                              lnr,
                              Types.NOTIF_CATEGORY_LENDER,
                              "investment_completed",
                              "Investment Completed",
                              "This loan has been fully repaid and marked as completed.",
                              ?updatedLoan.id,
                              null,
                              null,
                              now()
                            );
                          };
                          case null {};
                        };
                      };
                    };
                    case null {};
                  };
                  
                  // Update user statistics - both borrower and lender
                  ignore userManager.updateTotalBorrowed(loan.borrower, log.amount);
                  ignore userManager.updateTotalLent(lender, log.amount);
                  
                  // Award credit bonus for on-time payment
                  ignore userManager.addPaymentBonus(loan.borrower);
                  
                  // Send notification
                  ignore notificationController.notifyRepaymentConfirmed(log.submittedBy, log.loanId, repaymentId, log.amount, now());
                  
                  #ok("Repayment confirmed successfully")
                } else {
                  #err("Failed to confirm repayment")
                };
              };
              case null {
                #err("Loan has no lender")
              };
            };
          };
          case null {
            #err("Loan not found")
          };
        };
      };
      case null {
        #err("Repayment log not found")
      };
    };
  };

  // Lender rejects repayment
  public shared(msg) func rejectRepayment(repaymentId: Text, reason: Text) : async { #ok : Text; #err : Text } {
    switch (repaymentController.getRepaymentLog(repaymentId)) {
      case (?log) {
        switch (loanManager.getLoan(log.loanId)) {
          case (?loan) {
            switch (loan.lender) {
              case (?lender) {
                if (not Principal.equal(msg.caller, lender)) {
                  return #err("Only the lender can reject repayments");
                };
                
                let success = repaymentController.rejectRepayment(repaymentId, msg.caller, reason, now());
                
                if (success) {
                  // Record event for rejection
                  let timestamp = now();
                  let eventHash = "repayment-rejected:" # repaymentId # ":" # Int.toText(timestamp);
                  ignore loanManager.addEvent(
                    log.loanId,
                    msg.caller,
                    Types.EVENT_REPAYMENT_REJECTED,
                    "Repayment rejected: id=" # repaymentId # (if (reason == "") { "" } else { ", reason=" # reason }),
                    eventHash,
                    timestamp
                  );
                  // Notify borrower
                  ignore notificationController.createNotification(
                    log.submittedBy,
                    "borrower",
                    "repayment_rejected",
                    "Repayment Rejected",
                    "Your repayment has been rejected by the lender. Reason: " # reason,
                    ?log.loanId,
                    ?repaymentId,
                    null,
                    now()
                  );
                  #ok("Repayment rejected")
                } else {
                  #err("Failed to reject repayment")
                };
              };
              case null {
                #err("Loan has no lender")
              };
            };
          };
          case null {
            #err("Loan not found")
          };
        };
      };
      case null {
        #err("Repayment log not found")
      };
    };
  };

  // Lender disputes repayment
  public shared(msg) func disputeRepayment(repaymentId: Text, reason: Text) : async { #ok : Text; #err : Text } {
    switch (repaymentController.getRepaymentLog(repaymentId)) {
      case (?log) {
        switch (loanManager.getLoan(log.loanId)) {
          case (?loan) {
            switch (loan.lender) {
              case (?lender) {
                if (not Principal.equal(msg.caller, lender)) {
                  return #err("Only the lender can dispute repayments");
                };
                
                let success = repaymentController.disputeRepayment(repaymentId, reason, now());
                
                if (success) {
                  // Record event for dispute
                  let timestamp = now();
                  let eventHash = "repayment-disputed:" # repaymentId # ":" # Int.toText(timestamp);
                  ignore loanManager.addEvent(
                    log.loanId,
                    msg.caller,
                    Types.EVENT_REPAYMENT_DISPUTED,
                    "Repayment disputed: id=" # repaymentId # (if (reason == "") { "" } else { ", reason=" # reason }),
                    eventHash,
                    timestamp
                  );
                  // Notify borrower
                  ignore notificationController.createNotification(
                    log.submittedBy,
                    "borrower",
                    "repayment_disputed",
                    "Repayment Disputed",
                    "Your repayment has been disputed by the lender. Reason: " # reason,
                    ?log.loanId,
                    ?repaymentId,
                    null,
                    now()
                  );
                  #ok("Repayment disputed")
                } else {
                  #err("Failed to dispute repayment")
                };
              };
              case null {
                #err("Loan has no lender")
              };
            };
          };
          case null {
            #err("Loan not found")
          };
        };
      };
      case null {
        #err("Repayment log not found")
      };
    };
  };

  // Old version compatibility - will be deprecated
  public shared(msg) func confirmRepaymentOld(repaymentId: Text, notes: Text) : async Bool {
    let success = repaymentController.confirmRepayment(repaymentId, msg.caller, notes, now());
    
    if (success) {
      // Get repayment log to notify borrower
      switch (repaymentController.getRepaymentLog(repaymentId)) {
        case (?log) {
          ignore notificationController.notifyRepaymentConfirmed(log.submittedBy, log.loanId, repaymentId, log.amount, now());
          
          // Update credit score and badges for successful repayment
          switch (userManager.getAccount(log.submittedBy)) {
            case (?borrowerAccount) {
              // Increase credit score by 5 points for timely repayment
              let newScore = borrowerAccount.creditScore + 5;
              ignore userManager.updateCreditScore(log.submittedBy, newScore);
              
              // Award "Reliable Payer" badge after 5 successful repayments
              let totalConfirmedRepayments = repaymentController.getUserConfirmedRepaymentCount(log.submittedBy);
              if (totalConfirmedRepayments >= 5) {
                ignore userManager.awardBadge(log.submittedBy, "reliable_payer", "Reliable Payer", "Completed 5 successful repayments", now());
              };
              
              // Award "Perfect Borrower" badge after 10 successful repayments
              if (totalConfirmedRepayments >= 10) {
                ignore userManager.awardBadge(log.submittedBy, "perfect_borrower", "Perfect Borrower", "Completed 10 successful repayments", now());
              };
            };
            case null {};
          };
        };
        case null {};
      };
    };

    success
  };

  // Get repayment log by ID
  public query func getRepaymentLog(repaymentId: Text) : async ?RepaymentLog {
    repaymentController.getRepaymentLog(repaymentId)
  };

  // Get all repayment logs for a loan
  public query func getLoanRepaymentLogs(loanId: LoanId) : async [RepaymentLog] {
    repaymentController.getLoanRepaymentLogs(loanId)
  };

  // Get confirmed repayments total
  public query func getConfirmedRepaymentTotal(loanId: LoanId) : async Nat {
    repaymentController.getConfirmedTotal(loanId)
  };

  // ============ NOTIFICATION SYSTEM ============

  // Get user's notifications
  public shared(msg) func getNotifications() : async [Notification] {
    notificationController.getUserNotifications(msg.caller)
  };

  // Get unread notification count
  public shared(msg) func getUnreadNotificationCount() : async Nat {
    notificationController.getUnreadCount(msg.caller)
  };

  // Mark notification as read
  public shared(msg) func markNotificationAsRead(notifId: Text) : async Bool {
    notificationController.markAsRead(notifId)
  };

  // Mark all notifications as read
  public shared(msg) func markAllNotificationsAsRead() : async Bool {
    notificationController.markAllAsRead(msg.caller)
  };

  // ============ DEFAULT/LIQUIDATION SYSTEM ============

  // Lender marks loan as defaulted
  public shared(msg) func markLoanAsDefault(loanId: LoanId) : async Bool {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        // Only lender can mark as default
        switch (loan.lender) {
          case (?lender) {
            if (not Principal.equal(msg.caller, lender)) { return false };
            
            // Mark loan as defaulted
            let success = loanManager.updateLoanStatus(loanId, Types.STATUS_DEFAULTED);
            
            if (success) {
              // Decrement active loans since loan is no longer active
              ignore userManager.updateActiveLoans(loan.borrower, -1);
              ignore userManager.updateActiveLoans(lender, -1);
              // Recompute borrower stats after default
              let borrowerPrincipal3 = loan.borrower;
              let loanIds3 = loanManager.listLoansFor(borrowerPrincipal3);
              var activeCount3 : Nat = 0;
              var completedCount3 : Nat = 0;
              var defaultedCount3 : Nat = 0;
              var totalAmountBorrowed3 : Nat = 0;
              var totalLoansReceived3 : Nat = 0;
              var lastBorrowedAt3 : ?Timestamp = null;
              for (lid3 in loanIds3.vals()) {
                switch (loanManager.getLoan(lid3)) {
                  case (?l3) {
                    if (Principal.equal(l3.borrower, borrowerPrincipal3)) {
                      totalLoansReceived3 += 1;
                      totalAmountBorrowed3 += l3.amount;
                      if (l3.status == Types.STATUS_ACTIVE or l3.status == Types.STATUS_FUNDED) { activeCount3 += 1 };
                      if (l3.status == Types.STATUS_COMPLETED) { completedCount3 += 1 };
                      if (l3.status == Types.STATUS_DEFAULTED) { defaultedCount3 += 1 };
                      let ts3 = l3.createdAt;
                      switch (lastBorrowedAt3) { case (?prev3) { if (ts3 > prev3) { lastBorrowedAt3 := ?ts3 } }; case null { lastBorrowedAt3 := ?ts3 } };
                    };
                  };
                  case null {};
                };
              };
              ignore userManager.setBorrowerStats(borrowerPrincipal3, {
                totalLoansReceived = totalLoansReceived3;
                totalAmountBorrowed = totalAmountBorrowed3;
                activeLoans = activeCount3;
                completedLoans = completedCount3;
                defaultedLoans = defaultedCount3;
                onTimePaymentRatio = 0;
                latePayments = 0;
                disputes = 0;
                averageRepaymentTime = 0;
                lastBorrowedAt = lastBorrowedAt3;
              });
              // Apply severe credit score penalty to borrower
              switch (userManager.getAccount(loan.borrower)) {
                case (?borrowerAccount) {
                  // Decrease credit score by 100 points for default
                  let newScore = if (borrowerAccount.creditScore > 100) {
                    Nat.sub(borrowerAccount.creditScore, 100)
                  } else {
                    0 // Minimum score is 0
                  };
                  ignore userManager.updateCreditScore(loan.borrower, newScore);
                  
                  // Increment defaulted loans counter
                  ignore userManager.incrementDefaultedLoans(loan.borrower);
                  
                  // Send notification to borrower
                  ignore notificationController.createNotification(
                    loan.borrower,
                    "borrower",
                    "loan_defaulted",
                    "Loan Marked as Defaulted",
                    "Your loan has been marked as defaulted by the lender. Your credit score has been reduced.",
                    ?loanId,
                    null,
                    null,
                    now()
                  );
                };
                case null {};
              };
            };

            success
          };
          case null { false };
        };
      };
      case null { false };
    }
  };

// Check for overdue loans (can be called by anyone or automated)
public func checkAndNotifyOverdueLoans() : async [LoanId] {
    let allLoans = loanManager.getLoans();
    let currentTime = now();
    var overdueLoansArray : [LoanId] = [];

    // --- Fixed-Point Math Constants for high precision (Scale = 10^10) ---
    // All financial calculations use this scale to avoid precision loss from division.
    let FIXED_POINT_SCALE : Int = 10_000_000_000;
    let DAYS_IN_YEAR : Int = 365;
    let BASIS_POINT_FACTOR : Int = 10_000; // 10000 BP = 100%

    // --- Protocol Parameters ---
    let LATE_PENALTY_RATE_BP : Int = 500; // 500 BP = 5.00% annual penalty added to base APR

    // Iterate through all active loans and check for overdue payments
    for (loan in allLoans.vals()) {
        // Only check active loans
        if (loan.status == Types.STATUS_ACTIVE) {
            // Calculate due date based on loan creation + duration
            // Note: Duration is assumed to be in days (Int.abs(loan.duration)).
            let durationInNanoseconds : Int = Int.abs(loan.duration) * 24 * 60 * 60 * 1_000_000_000;
            let dueDate = loan.createdAt + durationInNanoseconds;
            
            // Check if loan is overdue
            if (currentTime > dueDate) {
                // --- 1. OVERDUE TIME CALCULATION ---
                let overdueNanoseconds = currentTime - dueDate;
                let overdueDays = overdueNanoseconds / (24 * 60 * 60 * 1_000_000_000);
                
                // --- 2. PRINCIPAL AND REPAID AMOUNTS (Scaled) ---
                // Scale amounts immediately for math stability
                let totalPaidScaled : Int = repaymentController.getConfirmedTotal(loan.id) * FIXED_POINT_SCALE;
                let loanAmountScaled : Int = loan.amount * FIXED_POINT_SCALE;
                let interestRateBP : Int = loan.interestRate;
                
                // --- 3. CALCULATE TOTAL INTEREST OWED AT MATURITY (Scaled) ---
                // Standard Interest Formula: (Loan Amount * APR_BP * Term Days) / (DAYS_IN_YEAR * BASIS_POINT_FACTOR)
                let interestAmountTerm : Int = 
                    (loanAmountScaled * interestRateBP * Int.abs(loan.duration)) / 
                    (DAYS_IN_YEAR * BASIS_POINT_FACTOR);

                // --- 4. CALCULATE LATE INTEREST (Scaled) ---
                // Late Rate: Base APR + Penalty Rate
                let totalDailyRateBP : Int = interestRateBP + LATE_PENALTY_RATE_BP;

                // Late Interest Formula: (Loan Amount * Total Daily Rate * Overdue Days) / (DAYS_IN_YEAR * BASIS_POINT_FACTOR)
                let lateInterest : Int = 
                    (loanAmountScaled * totalDailyRateBP * Int.abs(overdueDays)) / 
                    (DAYS_IN_YEAR * BASIS_POINT_FACTOR);

                // --- 5. CALCULATE TOTAL OWED (Scaled) ---
                // Total Owed = Principal + Term Interest + Late Interest
                let totalOwedScaled : Int = loanAmountScaled + interestAmountTerm + lateInterest;
                
                // Check if there's still balance remaining (Scaled comparison)
                if (totalPaidScaled < totalOwedScaled) {
                    overdueLoansArray := Array.append(overdueLoansArray, [loan.id]);
                    
                    // Send notification to borrower about overdue payment
                    ignore notificationController.createNotification(
                        loan.borrower,
                        "borrower",
                        "payment_overdue",
                        "Payment Overdue",
                        "Your loan payment is " # Nat.toText(Int.abs(overdueDays)) # " days overdue. Please make a payment as soon as possible.",
                        ?loan.id,
                        null,
                        null,
                        currentTime
                    );
                    
                    // Notify lender as well
                    switch (loan.lender) {
                        case (?lender) {
                            ignore notificationController.createNotification(
                                lender,
                                "lender",
                                "borrower_overdue",
                                "Borrower Payment Overdue",
                                "Loan #" # Nat.toText(loan.id) # " is " # Nat.toText(Int.abs(overdueDays)) # " days overdue.",
                                ?loan.id,
                                null,
                                null,
                                currentTime
                            );
                        };
                        case null {};
                    };
                };
            };
        };
    };

    overdueLoansArray 
  };
};