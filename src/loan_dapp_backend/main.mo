import Time "mo:base/Time";
import Principal "mo:base/Principal";
import Nat "mo:base/Nat";
import Text "mo:base/Text";
import Int "mo:base/Int";
import Array "mo:base/Array";
import Random "mo:base/Random";

import Types "./lib/Types";
import UserManager "./lib/UserManager";
import LoanManager "./lib/LoanManager";
import SmartContractManager "./lib/SmartContractManager";
import RepaymentController "./lib/RepaymentController";
import NotificationController "./lib/NotificationController";
import Validation "./lib/Validation";
import RateLimiter "./lib/RateLimiter";
import TotpManager "./lib/TotpManager";


shared ({ caller = installer }) actor class LoanApp() {
  // Canister owner for access control. Set to whoever installs the canister
  // (only evaluated on first install; upgrades keep the stored value).
  private stable var owner : Principal = installer;
  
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
  public type TotpState = Types.TotpState;

  // Stable storage for upgrades
  stable var loansStable : [Loan] = [];
  stable var usersStable : [UserAccount] = [];
  stable var agreementsStable : [LoanAgreement] = [];
  stable var escrowsStable : [CollateralEscrow] = [];
  stable var schedulesStable : [RepaymentSchedule] = [];
  stable var actionsStable : [SmartContractAction] = [];
  stable var repaymentLogsStable : [(Text, RepaymentLog)] = [];
  stable var notificationsStable : [(Text, Notification)] = [];
  stable var totpStatesStable : [TotpState] = [];
  // ID counters and rate-limit windows must survive upgrades (otherwise IDs restart
  // and could collide with existing records)
  stable var nextRepaymentIdStable : Nat = 0;
  stable var nextNotifIdStable : Nat = 0;
  stable var rateLimitsStable : [(Text, RateLimiter.RequestLog)] = [];

  // Initialize managers
  let userManager = UserManager.UserManager();
  let loanManager = LoanManager.LoanManager();
  let smartContractManager = SmartContractManager.SmartContractManager();
  let repaymentController = RepaymentController.RepaymentController();
  let notificationController = NotificationController.NotificationController();
  let rateLimiter = RateLimiter.RateLimiter();

  // Canister upgrade hooks
  system func preupgrade() {
    loansStable := loanManager.getLoans();
    usersStable := userManager.getUsers();
    totpStatesStable := userManager.exportTotpStates();
    escrowsStable := smartContractManager.getEscrows();
    schedulesStable := smartContractManager.getSchedules();
    actionsStable := smartContractManager.getActions();
    repaymentLogsStable := repaymentController.exportLogs();
    notificationsStable := notificationController.exportNotifications();
    nextRepaymentIdStable := repaymentController.getNextId();
    nextNotifIdStable := notificationController.getNextId();
    rateLimitsStable := rateLimiter.exportLogs();
  };

  system func postupgrade() {
    loanManager.loadLoans(loansStable);
    userManager.loadUsers(usersStable);
    userManager.importTotpStates(totpStatesStable);
    smartContractManager.loadEscrows(escrowsStable);
    smartContractManager.loadSchedules(schedulesStable);
    smartContractManager.loadActions(actionsStable);
    repaymentController.importLogs(repaymentLogsStable);
    notificationController.importNotifications(notificationsStable);
    repaymentController.setNextId(nextRepaymentIdStable);
    notificationController.setNextId(nextNotifIdStable);
    rateLimiter.importLogs(rateLimitsStable);

    // Clear stable storage
    loansStable := [];
    usersStable := [];
    agreementsStable := [];
    escrowsStable := [];
    schedulesStable := [];
    actionsStable := [];
    repaymentLogsStable := [];
    notificationsStable := [];
    totpStatesStable := [];
    rateLimitsStable := [];
  };

  // Helper: first over-length field among (label, value, max) triples, if any
  private func firstTooLong(fields : [(Text, Text, Nat)]) : ?Text {
    for ((label_, value, max) in fields.vals()) {
      switch (Validation.checkTextLength(label_, value, max)) {
        case (?err) { return ?err };
        case null {};
      };
    };
    null
  };

  // Helper function for current timestamp
  func now() : Timestamp { Time.now() };
  
  // Helper function to check if caller is owner
  private func isOwner(caller: Principal) : Bool {
    Principal.equal(caller, owner)
  };
  
  // Helper function to check if caller is lender (handles optional)
  private func isLender(caller: Principal, lender: ?Principal) : Bool {
    switch (lender) {
      case (?l) { Principal.equal(caller, l) };
      case null { false };
    }
  };
  
  // Helper function to calculate maximum loan amount based on user history
  private func getMaxLoanAmount(account: UserAccount) : Nat {
    // Unverified users have strict limits
    if (not account.identityVerified) {
      return 5_000; // ₱5,000 max for unverified users
    };
    
    // Verified users get progressive limits based on completed loans
    switch (account.borrowerStats) {
      case (?stats) {
        if (stats.completedLoans == 0) {
          return 15_000; // ₱15,000 for first loan (verified users)
        };
        if (stats.completedLoans < 3) {
          return 50_000; // ₱50,000 after 1-2 completed loans
        };
        if (stats.completedLoans < 5) {
          return 100_000; // ₱100,000 after 3-4 completed loans
        };
        if (stats.completedLoans < 10) {
          return 250_000; // ₱250,000 after 5-9 completed loans
        };
        return 500_000; // ₱500,000 for very trusted users (10+ loans)
      };
      case null {
        return 15_000; // Default for verified users with no stats
      };
    };
  };
  
  // Helper: caller is a real (non-anonymous) identity
  private func isAuthenticated(caller: Principal) : Bool {
    not Principal.isAnonymous(caller)
  };

  // Helper: caller is the borrower or lender of the loan
  private func isParticipant(caller: Principal, loan: Loan) : Bool {
    Principal.equal(caller, loan.borrower) or isLender(caller, loan.lender)
  };

  // Transfer ownership (current owner only; new owner must not be anonymous)
  public shared(msg) func transferOwnership(newOwner: Principal) : async Bool {
    if (not isOwner(msg.caller) or Principal.isAnonymous(newOwner)) { return false };
    owner := newOwner;
    true
  };

  // Admin: set a user's identity verification flag (replaces self-assertion)
  public shared(msg) func setIdentityVerified(userId: Principal, verified: Bool) : async Bool {
    if (not isOwner(msg.caller)) { return false };
    userManager.setIdentityVerified(userId, verified)
  };

  // ============ USER ACCOUNT MANAGEMENT ============
  
  public shared(msg) func createAccount(name: Text, email: Text) : async Bool {
    if (not isAuthenticated(msg.caller)) { return false };

    // Validation (before rate limiting so invalid input doesn't burn the quota)
    switch (Validation.validateName(name)) {
      case (?err) { return false };
      case null {};
    };
    switch (Validation.validateEmail(email)) {
      case (?err) { return false };
      case null {};
    };

    // Rate limiting
    if (not rateLimiter.checkLimit(msg.caller, "create_account", RateLimiter.ACCOUNT_CREATION_LIMIT, now())) {
      return false;
    };

    userManager.createAccount(msg.caller, name, email, now())
  };

  // Query with authorization - users can see basic info of others, full info of own account
  public shared query(msg) func getAccount(userId: Principal) : async ?UserAccount {
    switch (userManager.getAccount(userId)) {
      case (?account) {
        // If querying own account, return full details
        if (Principal.equal(msg.caller, userId)) {
          return ?account;
        };
        // If querying someone else's account, return limited public info
        // Show credit score for lenders to make informed decisions
        ?{
          id = account.id;
          name = account.name;
          email = ""; // Hide email
          createdAt = account.createdAt;
          isVerified = account.isVerified;
          creditScore = account.creditScore; // Show credit score (public for lending decisions)
          totalBorrowed = 0; // Hide financial data
          totalLent = 0;
          activeLoans = 0;
          fullName = account.fullName; // Show full name for display
          phoneNumber = null; // Hide phone
          address = null; // Hide address
          employmentStatus = null; // Hide employment
          monthlyIncome = null; // Hide income
          bankAccount = null; // Hide bank
          identityVerified = false; // Hide verification status
          allowPublicListing = account.allowPublicListing;
          shareFinancialDetails = false; // Force hide financial details
          borrowerStats = null; // Hide stats
          lenderStats = null; // Hide stats
          badges = []; // Hide badges
          hasDefaulted = false; // Hide default status
          defaultedLoans = [];
        }
      };
      case null { null };
    }
  };

  public shared(msg) func hasAccount() : async Bool {
    userManager.hasAccount(msg.caller)
  };

  // Get current loan limit for the user
  public shared query(msg) func getMyLoanLimit() : async { maxAmount: Nat; isVerified: Bool; completedLoans: Nat; requiresCollateral: Bool } {
    switch (userManager.getAccount(msg.caller)) {
      case (?account) {
        let maxAmount = getMaxLoanAmount(account);
        let completedLoans = switch (account.borrowerStats) {
          case (?stats) { stats.completedLoans };
          case null { 0 };
        };
        {
          maxAmount = maxAmount;
          isVerified = account.identityVerified;
          completedLoans = completedLoans;
          requiresCollateral = not account.identityVerified;
        }
      };
      case null {
        // New user defaults
        {
          maxAmount = 5_000;
          isVerified = false;
          completedLoans = 0;
          requiresCollateral = true;
        }
      };
    }
  };

  public shared(msg) func updateBorrowerProfile(
    fullName: Text,
    phoneNumber: Text,
    employmentStatus: Text,
    monthlyIncome: Nat,
    bankAccount: Text
  ) : async Bool {
    if (not isAuthenticated(msg.caller)) { return false };

    switch (firstTooLong([
      ("Employment status", employmentStatus, Validation.MAX_SHORT_TEXT),
      ("Bank account", bankAccount, Validation.MAX_SHORT_TEXT)
    ])) {
      case (?_) { return false };
      case null {};
    };

    // Validation
    switch (Validation.validateName(fullName)) {
      case (?err) { return false };
      case null {};
    };
    switch (Validation.validatePhoneNumber(phoneNumber)) {
      case (?err) { return false };
      case null {};
    };
    switch (Validation.validateMonthlyIncome(monthlyIncome)) {
      case (?err) { return false };
      case null {};
    };
    
    // Auto-create account if needed
    userManager.autoCreateAccount(msg.caller, now());
    // Update profile
    userManager.updateBorrowerProfile(
      msg.caller,
      fullName,
      phoneNumber,
      employmentStatus,
      monthlyIncome,
      bankAccount
    )
  };

  // ============ SECURITY / TOTP MANAGEMENT ============

  // Generate TOTP secret server-side (returns secret ONCE for QR code setup)
  public shared(msg) func generateTotpSecret() : async Text {
    userManager.autoCreateAccount(msg.caller, now());
    let entropy = await Random.blob();
    TotpManager.generateTotpSecret(entropy)
  };

  // Enable TOTP with server-generated secret (client sends back first code for verification)
  public shared(msg) func enableTotp(secret: Text, backupCodesHashed: [Text], skew: Nat) : async Bool {
    if (not isAuthenticated(msg.caller)) { return false };
    if (Text.size(secret) == 0 or Text.size(secret) > Validation.MAX_TOTP_SECRET_LENGTH) { return false };
    if (backupCodesHashed.size() > Validation.MAX_BACKUP_CODES or skew > Validation.MAX_TOTP_SKEW) { return false };
    for (h in backupCodesHashed.vals()) {
      if (Text.size(h) > Validation.MAX_SHORT_TEXT) { return false };
    };
    // Ensure user account exists
    userManager.autoCreateAccount(msg.caller, now());
    // Store secret in backend - client should discard it after setup
    userManager.enableTotp(msg.caller, secret, backupCodesHashed, skew)
  };

  public shared(msg) func disableTotp() : async Bool {
    userManager.disableTotp(msg.caller)
  };

  public shared(msg) func consumeTotpBackup(codeHash: Text) : async Bool {
    userManager.consumeBackupCode(msg.caller, codeHash)
  };

  public shared(msg) func isTotpEnabled() : async Bool {
    switch (userManager.getTotpState(msg.caller)) {
      case (?st) { st.enabled };
      case null { false };
    }
  };

  // Get TOTP secret for verification (TEMPORARY - only for session use)
  // TODO: Implement HMAC-SHA1 verification on backend to avoid exposing secret
  public shared(msg) func getTotpSecretForVerification() : async ?Text {
    switch (userManager.getTotpState(msg.caller)) {
      case (?st) { st.secret };
      case null { null };
    }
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
    if (not isAuthenticated(borrower)) { return "ERROR:Authentication required" };

    // Rate limiting
    if (not rateLimiter.checkLimit(borrower, "create_loan", RateLimiter.LOAN_CREATION_LIMIT, now())) {
      return "ERROR:RATE_LIMIT_EXCEEDED";
    };
    
    // Comprehensive validation
    switch (Validation.validateLoanRequest(amount, interestRate, duration, purpose, collateralType, collateralAmount)) {
      case (?err) { return "ERROR:" # err };
      case null {};
    };
    
    // Check for overflow
    if (not Validation.checkDurationOverflow(duration)) {
      return "ERROR:Duration value would cause arithmetic overflow";
    };
    
    // Auto-create account if needed
    userManager.autoCreateAccount(borrower, now());
    
    // PHASE 1 SECURITY: Check loan limits based on user history
    switch (userManager.getAccount(borrower)) {
      case (?account) {
        let maxAmount = getMaxLoanAmount(account);
        if (amount > maxAmount) {
          if (not account.identityVerified) {
            return "ERROR:Unverified users can borrow up to ₱5,000. Please verify your identity to increase your limit.";
          } else {
            switch (account.borrowerStats) {
              case (?_stats) {
                return "ERROR:Your current loan limit is ₱" # Nat.toText(maxAmount) # ". Complete more loans to unlock higher limits.";
              };
              case null {
                return "ERROR:Your current loan limit is ₱" # Nat.toText(maxAmount) # ". Complete more loans to unlock higher limits.";
              };
            };
          };
        };
        
        // PHASE 1 SECURITY: Require collateral for unverified users
        if (not account.identityVerified and collateralType == Types.COLLATERAL_NONE) {
          return "ERROR:Unverified users must provide collateral. Please verify your identity for unsecured loans.";
        };
      };
      case null {
        // New user - apply strictest limits
        if (amount > 5_000) {
          return "ERROR:New users can borrow up to ₱5,000 for their first loan.";
        };
        if (collateralType == Types.COLLATERAL_NONE) {
          return "ERROR:New users must provide collateral. Please verify your identity for unsecured loans.";
        };
      };
    };
    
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

  // Funding lock to prevent race conditions
  stable var fundingLocks : [(LoanId, Bool)] = [];
  
  func isLoanLocked(loanId: LoanId) : Bool {
    for ((id, locked) in fundingLocks.vals()) {
      if (id == loanId and locked) {
        return true;
      };
    };
    false
  };
  
  func lockLoan(loanId: LoanId) : () {
    fundingLocks := Array.append(fundingLocks, [(loanId, true)]);
  };
  
  func unlockLoan(loanId: LoanId) : () {
    fundingLocks := Array.filter<(LoanId, Bool)>(fundingLocks, func((id, _)) { id != loanId });
  };
  
  public shared(msg) func fundLoan(loanId: LoanId) : async Bool {
    let lender = msg.caller;
    if (not isAuthenticated(lender)) { return false };
    if (not rateLimiter.checkLimit(lender, "fund_loan", RateLimiter.ACTION_LIMIT, now())) { return false };

    // Check if loan is already being funded (prevent race condition)
    if (isLoanLocked(loanId)) {
      return false; // Loan funding in progress
    };
    
    // Lock the loan
    lockLoan(loanId);
    
    // SECURITY: Prevent borrower from funding their own loan
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (Principal.equal(loan.borrower, lender)) {
          unlockLoan(loanId);
          return false; // Cannot fund your own loan
        };

        // Only the lender the request was addressed to may fund it
        if (not Principal.equal(loan.targetLender, lender)) {
          unlockLoan(loanId);
          return false;
        };

        // Check if loan is already funded
        if (loan.status != Types.STATUS_PENDING) {
          unlockLoan(loanId);
          return false; // Loan already funded or not available
        };
      };
      case null { 
        unlockLoan(loanId);
        return false;
      };
    };
    
    let success = loanManager.fundLoan(loanId, lender, now());
    
    if (not success) { 
      unlockLoan(loanId);
      return false;
    };
    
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
        
        // Unlock after successful funding
        unlockLoan(loanId);
        
        true
      };
      case null { 
        unlockLoan(loanId);
        false;
      };
    }
  };

  // Re-export ContractAccess type
  public type ContractAccess = Types.ContractAccess;

  // Privacy-safe contract sharing (authorized)
  public shared query(msg) func getContractDetails(contractId: Text) : async ?LoanRequest {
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
        let isBorrower = Principal.equal(msg.caller, loan.borrower);
        let isLender = switch (loan.lender) {
          case (?lender) { Principal.equal(msg.caller, lender) };
          case null { false };
        };
        
        if (isBorrower or isLender or isOwner(msg.caller)) {
          ?loan
        } else {
          null
        }
      };
      case null { null };
    }
  };

  public shared(msg) func signLoan(loanId: LoanId, sigText: Text, sigHash: Text) : async Bool {
    if (not isAuthenticated(msg.caller)) { return false };
    switch (firstTooLong([
      ("Signature text", sigText, Validation.MAX_LONG_TEXT),
      ("Signature hash", sigHash, Validation.MAX_SHORT_TEXT)
    ])) {
      case (?_) { return false };
      case null {};
    };
    if (not rateLimiter.checkLimit(msg.caller, "sign_loan", RateLimiter.ACTION_LIMIT, now())) { return false };

    // Only the borrower or lender of this loan may sign it
    var prevStatus : Text = Types.STATUS_PENDING;
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (not isParticipant(msg.caller, loan)) { return false };
        prevStatus := loan.status;
      };
      case null { return false };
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
    switch (firstTooLong([("Note", note, Validation.MAX_LONG_TEXT), ("Event hash", eventHash, Validation.MAX_SHORT_TEXT)])) {
      case (?_) { return false };
      case null {};
    };
    if (not rateLimiter.checkLimit(msg.caller, "repay_loan", RateLimiter.ACTION_LIMIT, now())) { return false };
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (not Principal.equal(msg.caller, loan.borrower)) { return false };
        if (loan.status != Types.STATUS_ACTIVE and loan.status != Types.STATUS_INCOMPLETE) { return false };
        loanManager.addRepayment(loanId, msg.caller, amount, note, eventHash, now())
      };
      case null { false };
    }
  };

  // Submit a payment for lender confirmation (face-to-face payments)
  public shared(msg) func submitPaymentForConfirmation(loanId: LoanId, amount: Nat, note: Text) : async Bool {
    if (Text.size(note) > Validation.MAX_LONG_TEXT) { return false };
    if (not rateLimiter.checkLimit(msg.caller, "submit_payment", RateLimiter.ACTION_LIMIT, now())) { return false };
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (not Principal.equal(msg.caller, loan.borrower)) { return false };
        if (loan.status != Types.STATUS_ACTIVE and loan.status != Types.STATUS_INCOMPLETE) { return false };
        loanManager.addEvent(loanId, msg.caller, "PAYMENT_PENDING", Text.concat("Amount: ", Nat.toText(amount)) # " | Note: " # note, "", now())
      };
      case null { false };
    }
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
    switch (firstTooLong([
      ("Event kind", kind, Validation.MAX_SHORT_TEXT),
      ("Payload", payload, Validation.MAX_LONG_TEXT),
      ("Event hash", eventHash, Validation.MAX_SHORT_TEXT)
    ])) {
      case (?_) { return false };
      case null {};
    };
    if (not rateLimiter.checkLimit(msg.caller, "add_event", RateLimiter.ACTION_LIMIT, now())) { return false };
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (not isParticipant(msg.caller, loan)) { return false };
        loanManager.addEvent(loanId, msg.caller, kind, payload, eventHash, now())
      };
      case null { false };
    }
  };

  // Query with authorization - only borrower or lender can see loan details
  public shared query(msg) func getLoan(loanId: LoanId) : async ?Loan {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        // Only borrower, lender, or owner can view
        if (Principal.equal(msg.caller, loan.borrower) or 
            isLender(msg.caller, loan.lender) or
            isOwner(msg.caller)) {
          ?loan
        } else {
          null
        }
      };
      case null { null };
    }
  };

  // Query with authorization - users can only list their own loans
  public shared query(msg) func listLoansFor(principal: Principal) : async [LoanId] {
    // Users can only list their own loans unless owner
    if (not Principal.equal(msg.caller, principal) and not isOwner(msg.caller)) {
      return [];
    };
    loanManager.listLoansFor(principal)
  };

  // Query with authorization - returns only public loans (status=pending) or all for owner
  public shared query(msg) func listAllLoans() : async [Loan] {
    let allLoans = loanManager.getLoans();
    if (isOwner(msg.caller)) {
      return allLoans;
    };
    // Filter to only show pending loans (marketplace) and caller's own loans
    Array.filter<Loan>(allLoans, func(loan: Loan) : Bool {
      loan.status == Types.STATUS_PENDING or
      Principal.equal(msg.caller, loan.borrower) or
      Principal.equal(msg.caller, loan.targetLender) or
      isLender(msg.caller, loan.lender)
    })
  };

  // Query with authorization - only involved parties can verify hashes
  public shared query(msg) func verifyEventHash(loanId: LoanId, eventId: Nat, expectedHash: Text) : async Bool {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (Principal.equal(msg.caller, loan.borrower) or
            isLender(msg.caller, loan.lender) or
            isOwner(msg.caller)) {
          loanManager.verifyEventHash(loanId, eventId, expectedHash)
        } else { false }
      };
      case null { false };
    }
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

  // Only borrower, lender, or owner can create repayment schedule
  public shared(msg) func createRepaymentSchedule(loanId: LoanId) : async Bool {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (not (Principal.equal(msg.caller, loan.borrower) or
                 isLender(msg.caller, loan.lender) or
                 isOwner(msg.caller))) {
          return false;
        };
      };
      case null { return false };
    };
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        smartContractManager.createRepaymentSchedule(loan, now())
      };
      case null { false };
    }
  };

  // Wrapper to handle status updates with credit score effects
  func updateLoanStatusWithEffects(loanId: LoanId, newStatus: Text) : Bool {
    let loan = loanManager.getLoan(loanId);
    switch (loan) {
      case (?loanData) {
        // If changing to INCOMPLETE, deduct credit score
        if (newStatus == Types.STATUS_INCOMPLETE and loanData.status != Types.STATUS_INCOMPLETE) {
          switch (userManager.getAccount(loanData.borrower)) {
            case (?borrowerAccount) {
              // Deduct 30 points for INCOMPLETE status
              let newScore = if (borrowerAccount.creditScore > 30) {
                Nat.sub(borrowerAccount.creditScore, 30)
              } else {
                0
              };
              ignore userManager.updateCreditScore(loanData.borrower, newScore);
            };
            case null {};
          };
        };
        loanManager.updateLoanStatus(loanId, newStatus)
      };
      case null { false };
    };
  };

  // System function - only owner/admin can call
  public shared(msg) func checkOverduePayments() : async [LoanId] {
    if (not isOwner(msg.caller)) {
      return [];
    };
    smartContractManager.checkOverduePayments(
      loanManager.getLoans,
      updateLoanStatusWithEffects,
      now()
    )
  };

  // Only lender or owner can liquidate collateral
  public shared(msg) func liquidateCollateral(loanId: LoanId) : async Bool {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (not (isLender(msg.caller, loan.lender) or isOwner(msg.caller))) {
          return false;
        };
        // Only loans still in repayment can be liquidated (never COMPLETED/DEFAULTED/PENDING)
        if (loan.status != Types.STATUS_ACTIVE and loan.status != Types.STATUS_INCOMPLETE) {
          return false;
        };
      };
      case null { return false };
    };
    smartContractManager.liquidateCollateral(loanId, loanManager.updateLoanStatus, now())
  };

  // Query with authorization - only involved parties can see actions
  public shared query(msg) func getContractActions(loanId: LoanId) : async [SmartContractAction] {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (Principal.equal(msg.caller, loan.borrower) or
            isLender(msg.caller, loan.lender) or
            isOwner(msg.caller)) {
          smartContractManager.getContractActions(loanId)
        } else { [] }
      };
      case null { [] };
    }
  };

  // Query with authorization - only involved parties can see collateral
  public shared query(msg) func getCollateralStatus(loanId: LoanId) : async ?CollateralEscrow {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (Principal.equal(msg.caller, loan.borrower) or
            isLender(msg.caller, loan.lender) or
            isOwner(msg.caller)) {
          smartContractManager.getCollateralStatus(loanId)
        } else { null }
      };
      case null { null };
    }
  };

  // Query with authorization - only involved parties can see schedule
  public shared query(msg) func getRepaymentSchedule(loanId: LoanId) : async ?RepaymentSchedule {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (Principal.equal(msg.caller, loan.borrower) or
            isLender(msg.caller, loan.lender) or
            isOwner(msg.caller)) {
          smartContractManager.getRepaymentSchedule(loanId)
        } else { null }
      };
      case null { null };
    }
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
    if (not isAuthenticated(msg.caller)) { return #err("Authentication required") };

    // Bound free-form inputs before they are stored
    switch (firstTooLong([
      ("Payment method", paymentMethod, Validation.MAX_SHORT_TEXT),
      ("Notes", notes, Validation.MAX_LONG_TEXT)
    ])) {
      case (?err) { return #err(err) };
      case null {};
    };
    switch (evidenceUrl) {
      case (?url) {
        switch (Validation.validateEvidenceUrl(url)) {
          case (?err) { return #err(err) };
          case null {};
        };
      };
      case null {};
    };
    switch (evidenceHash) {
      case (?h) {
        switch (Validation.checkTextLength("Evidence hash", h, Validation.MAX_SHORT_TEXT)) {
          case (?err) { return #err(err) };
          case null {};
        };
      };
      case null {};
    };

    // Rate limiting
    if (not rateLimiter.checkLimit(msg.caller, "log_repayment", RateLimiter.REPAYMENT_SUBMISSION_LIMIT, now())) {
      return #err("Rate limit exceeded. Please try again later.");
    };
    
    // Check if loan exists and is ACTIVE (both parties signed)
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        // Validate repayment amount
        switch (Validation.validateRepaymentAmount(amount, loan.amount)) {
          case (?err) { return #err(err) };
          case null {};
        };
        
        // Check if loan is ACTIVE (both borrower and lender have signed)
        if (loan.status != Types.STATUS_ACTIVE and loan.status != Types.STATUS_INCOMPLETE) {
          return #err("Loan must be active to log repayments.");
        };
        
        // Check if caller is the borrower
        if (not Principal.equal(msg.caller, loan.borrower)) {
          return #err("Only the borrower can log repayments");
        };
        
        // Data integrity: Check if total repaid would exceed reasonable amount
        let currentRepaid = repaymentController.getConfirmedTotal(loanId);
        let totalWithNewPayment = currentRepaid + amount;
        let maxReasonablePayment = loan.amount * 3; // Principal + up to 200% interest
        
        if (totalWithNewPayment > maxReasonablePayment) {
          return #err("Total repayments would exceed reasonable amount");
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
    if (Text.size(notes) > Validation.MAX_LONG_TEXT or Text.size(repaymentId) > Validation.MAX_SHORT_TEXT) {
      return #err("Input too long");
    };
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
                        // Return any locked collateral to the borrower
                        ignore smartContractManager.releaseCollateral(updatedLoan.id, now());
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
    if (Text.size(reason) > Validation.MAX_LONG_TEXT or Text.size(repaymentId) > Validation.MAX_SHORT_TEXT) {
      return #err("Input too long");
    };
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
    if (Text.size(reason) > Validation.MAX_LONG_TEXT or Text.size(repaymentId) > Validation.MAX_SHORT_TEXT) {
      return #err("Input too long");
    };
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

  // Get repayment log by ID (authorized)
  public shared query(msg) func getRepaymentLog(repaymentId: Text) : async ?RepaymentLog {
    switch (repaymentController.getRepaymentLog(repaymentId)) {
      case (?log) {
        // Check authorization - must be borrower or lender of the loan
        switch (loanManager.getLoan(log.loanId)) {
          case (?loan) {
            if (Principal.equal(msg.caller, loan.borrower) or
                isLender(msg.caller, loan.lender) or
                isOwner(msg.caller)) {
              ?log
            } else { null }
          };
          case null { null };
        }
      };
      case null { null };
    }
  };

  // Get all repayment logs for a loan (authorized)
  public shared query(msg) func getLoanRepaymentLogs(loanId: LoanId) : async [RepaymentLog] {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (Principal.equal(msg.caller, loan.borrower) or
            isLender(msg.caller, loan.lender) or
            isOwner(msg.caller)) {
          repaymentController.getLoanRepaymentLogs(loanId)
        } else { [] }
      };
      case null { [] };
    }
  };

  // Get confirmed repayments total (authorized)
  public shared query(msg) func getConfirmedRepaymentTotal(loanId: LoanId) : async Nat {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (Principal.equal(msg.caller, loan.borrower) or
            isLender(msg.caller, loan.lender) or
            isOwner(msg.caller)) {
          repaymentController.getConfirmedTotal(loanId)
        } else { 0 }
      };
      case null { 0 };
    }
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
    notificationController.markAsRead(notifId, msg.caller)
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

            // Only an in-repayment loan that is past its due date can be defaulted
            if (loan.status != Types.STATUS_ACTIVE and loan.status != Types.STATUS_INCOMPLETE) { return false };
            switch (loan.dueDate) {
              case (?due) { if (now() <= due) { return false } };
              case null { return false };
            };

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

// Check for overdue loans (system function - owner only)
public shared(msg) func checkAndNotifyOverdueLoans() : async [LoanId] {
  if (not isOwner(msg.caller)) {
    return [];
  };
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
            // Term starts at funding; dueDate is set when the loan is funded
            let dueDate : Int = switch (loan.dueDate) {
              case (?d) { d };
              case null { loan.createdAt + durationInNanoseconds };
            };
            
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