import Time "mo:base/Time";
import Principal "mo:base/Principal";
import Nat "mo:base/Nat";
import Text "mo:base/Text";
import Int "mo:base/Int";
import Array "mo:base/Array";
import Buffer "mo:base/Buffer";
import Timer "mo:base/Timer";

import Types "./lib/Types";
import UserManager "./lib/UserManager";
import LoanManager "./lib/LoanManager";
import SmartContractManager "./lib/SmartContractManager";
import RepaymentController "./lib/RepaymentController";
import NotificationController "./lib/NotificationController";
import Validation "./lib/Validation";
import RateLimiter "./lib/RateLimiter";
import Finance "./lib/Finance";

// Lendify keeps the agreement, repayment and reputation record for peer-to-peer
// loans. It does not move money: payments happen off-chain and are logged by the
// borrower and confirmed by the lender. Collateral "escrow" is bookkeeping.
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
  public type AdminUserView = Types.AdminUserView;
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

  // Outcome of an action that can fail for a reason the caller should see
  public type Res = { #ok : Text; #err : Text };

  // Stable storage for upgrades
  stable var loansStable : [Loan] = [];
  stable var usersStable : [UserAccount] = [];
  stable var escrowsStable : [CollateralEscrow] = [];
  stable var schedulesStable : [RepaymentSchedule] = [];
  stable var actionsStable : [SmartContractAction] = [];
  stable var repaymentLogsStable : [(Text, RepaymentLog)] = [];
  stable var notificationsStable : [(Text, Notification)] = [];
  // ID counters and rate-limit windows must survive upgrades (otherwise IDs restart
  // and could collide with existing records)
  stable var nextRepaymentIdStable : Nat = 0;
  stable var nextNotifIdStable : Nat = 0;
  stable var rateLimitsStable : [(Text, RateLimiter.RequestLog)] = [];
  // Legacy: no longer used, kept only so existing stable memory stays
  // upgrade-compatible. Anything stored here is wiped in postupgrade.
  stable var agreementsStable : [LoanAgreement] = [];
  stable var totpStatesStable : [Types.TotpState] = [];
  stable var fundingLocks : [(LoanId, Bool)] = [];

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
    smartContractManager.loadEscrows(escrowsStable);
    smartContractManager.loadSchedules(schedulesStable);
    smartContractManager.loadActions(actionsStable);
    repaymentController.importLogs(repaymentLogsStable);
    notificationController.importNotifications(notificationsStable);
    repaymentController.setNextId(nextRepaymentIdStable);
    notificationController.setNextId(nextNotifIdStable);
    rateLimiter.importLogs(rateLimitsStable);

    // Clear stable storage (and wipe legacy data)
    loansStable := [];
    usersStable := [];
    escrowsStable := [];
    schedulesStable := [];
    actionsStable := [];
    repaymentLogsStable := [];
    notificationsStable := [];
    rateLimitsStable := [];
    agreementsStable := [];
    totpStatesStable := [];
    fundingLocks := [];
  };

  // ============ HELPERS ============

  func now() : Timestamp { Time.now() };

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

  private func isOwner(caller : Principal) : Bool { Principal.equal(caller, owner) };

  // Caller is a real (non-anonymous) identity
  private func isAuthenticated(caller : Principal) : Bool { not Principal.isAnonymous(caller) };

  private func isLender(caller : Principal, lender : ?Principal) : Bool {
    switch (lender) {
      case (?l) { Principal.equal(caller, l) };
      case null { false };
    }
  };

  // Borrower or lender of the loan
  private func isParticipant(caller : Principal, loan : Loan) : Bool {
    Principal.equal(caller, loan.borrower) or isLender(caller, loan.lender)
  };

  // Participants and the owner can see a loan's private records
  private func canSee(caller : Principal, loan : Loan) : Bool {
    isParticipant(caller, loan) or isOwner(caller)
  };

  // The lender a request was addressed to may also read it before funding
  private func canSeeLoan(caller : Principal, loan : Loan) : Bool {
    canSee(caller, loan) or Principal.equal(caller, loan.targetLender)
  };

  // Loan states in which repayments are accepted. OVERDUE and DISPUTE are legacy
  // states that old records may still carry.
  private func acceptsRepayments(status : Text) : Bool {
    status == Types.STATUS_ACTIVE or status == Types.STATUS_INCOMPLETE or
    status == Types.STATUS_OVERDUE or status == Types.STATUS_DISPUTE
  };

  // Funded and not yet settled
  private func isLive(status : Text) : Bool {
    status == Types.STATUS_FUNDED or acceptsRepayments(status)
  };

  // Counts against the borrower's credit limit
  private func countsAsExposure(status : Text) : Bool {
    status == Types.STATUS_PENDING or isLive(status)
  };

  private func hasBeenFunded(status : Text) : Bool {
    isLive(status) or status == Types.STATUS_COMPLETED or status == Types.STATUS_DEFAULTED
  };

  private func getMaxLoanAmount(account : UserAccount) : Nat {
    // Unverified users have strict limits
    if (not account.identityVerified) { return 5_000 };

    // Verified users get progressive limits based on completed loans
    let completed = switch (account.borrowerStats) {
      case (?stats) { stats.completedLoans };
      case null { 0 };
    };
    if (completed == 0) { 15_000 }
    else if (completed < 3) { 50_000 }
    else if (completed < 5) { 100_000 }
    else if (completed < 10) { 250_000 }
    else { 500_000 }
  };

  // Principal still committed by the borrower (pending requests and unsettled loans)
  private func openExposure(borrower : Principal) : Nat {
    var total : Nat = 0;
    for (loan in loanManager.getLoans().vals()) {
      if (Principal.equal(loan.borrower, borrower) and countsAsExposure(loan.status)) {
        total += loan.amount;
      };
    };
    total
  };

  private func openRequestCount(borrower : Principal) : Nat {
    var count : Nat = 0;
    for (loan in loanManager.getLoans().vals()) {
      if (Principal.equal(loan.borrower, borrower) and loan.status == Types.STATUS_PENDING) {
        count += 1;
      };
    };
    count
  };

  // Recompute a user's counters and borrower stats from the loan book. Derived
  // values are always rebuilt from the loans, never incremented, so they cannot drift.
  private func syncUser(user : Principal) {
    var liveCount : Nat = 0;
    var borrowedTotal : Nat = 0;
    var lentTotal : Nat = 0;
    var borrowerLive : Nat = 0;
    var received : Nat = 0;
    var completed : Nat = 0;
    var defaulted : Nat = 0;
    var lastBorrowedAt : ?Timestamp = null;

    for (loan in loanManager.getLoans().vals()) {
      let asBorrower = Principal.equal(loan.borrower, user);
      let asLender = isLender(user, loan.lender);
      if ((asBorrower or asLender) and hasBeenFunded(loan.status)) {
        if (isLive(loan.status)) { liveCount += 1 };
        if (asLender) { lentTotal += loan.amount };
        if (asBorrower) {
          borrowedTotal += loan.amount;
          received += 1;
          if (isLive(loan.status)) { borrowerLive += 1 };
          if (loan.status == Types.STATUS_COMPLETED) { completed += 1 };
          if (loan.status == Types.STATUS_DEFAULTED) { defaulted += 1 };
          switch (lastBorrowedAt) {
            case (?prev) { if (loan.createdAt > prev) { lastBorrowedAt := ?loan.createdAt } };
            case null { lastBorrowedAt := ?loan.createdAt };
          };
        };
      };
    };

    ignore userManager.setCounters(user, liveCount, borrowedTotal, lentTotal);
    if (received > 0) {
      ignore userManager.setBorrowerStats(user, {
        totalLoansReceived = received;
        totalAmountBorrowed = borrowedTotal;
        activeLoans = borrowerLive;
        completedLoans = completed;
        defaultedLoans = defaulted;
        onTimePaymentRatio = 0;
        latePayments = 0;
        disputes = 0;
        averageRepaymentTime = 0;
        lastBorrowedAt = lastBorrowedAt;
      });
    };
  };

  private func notify(user : Principal, category : Text, type_ : Text, title : Text, message : Text, loanId : LoanId, repaymentId : ?Text) {
    ignore notificationController.createNotification(
      user, category, type_, title, message, ?loanId, repaymentId, ?("/loan/" # Nat.toText(loanId)), now()
    );
  };

  // ============ ADMIN ============

  // Transfer ownership (current owner only; new owner must not be anonymous)
  public shared(msg) func transferOwnership(newOwner : Principal) : async Bool {
    if (not isOwner(msg.caller) or Principal.isAnonymous(newOwner)) { return false };
    owner := newOwner;
    true
  };

  public shared query func getOwner() : async Principal { owner };

  // Owner: set a user's identity verification flag. This is the only way the flag changes.
  public shared(msg) func setIdentityVerified(userId : Principal, verified : Bool) : async Bool {
    if (not isOwner(msg.caller)) { return false };
    let ok = userManager.setIdentityVerified(userId, verified);
    if (ok) { ignore notificationController.notifyVerificationChanged(userId, verified, now()) };
    ok
  };

  // Owner: every account with its verification status
  public shared query(msg) func listUsersForAdmin() : async [AdminUserView] {
    if (not isOwner(msg.caller)) { return [] };
    Array.map<UserAccount, AdminUserView>(userManager.getUsers(), func(u) {
      { id = u.id; name = u.name; createdAt = u.createdAt; identityVerified = u.identityVerified; creditScore = u.creditScore }
    })
  };

  // ============ USER ACCOUNT MANAGEMENT ============

  public shared(msg) func createAccount(name : Text, email : Text) : async Bool {
    if (not isAuthenticated(msg.caller)) { return false };

    // Validation (before rate limiting so invalid input doesn't burn the quota)
    switch (Validation.validateName(name)) {
      case (?_) { return false };
      case null {};
    };
    switch (Validation.validateEmail(email)) {
      case (?_) { return false };
      case null {};
    };

    if (not rateLimiter.checkLimit(msg.caller, "create_account", RateLimiter.ACCOUNT_CREATION_LIMIT, now())) {
      return false;
    };

    userManager.createAccount(msg.caller, name, email, now())
  };

  // Own account in full; anyone else's as a limited public profile
  public shared query(msg) func getAccount(userId : Principal) : async ?UserAccount {
    switch (userManager.getAccount(userId)) {
      case (?account) {
        if (Principal.equal(msg.caller, userId)) { return ?account };
        // The counterparty needs the trust signals (credit score, verification, defaults)
        // to make a lending decision; contact and financial details stay private.
        ?{
          id = account.id;
          name = account.name;
          email = "";
          createdAt = account.createdAt;
          isVerified = account.isVerified;
          creditScore = account.creditScore;
          totalBorrowed = 0;
          totalLent = 0;
          activeLoans = 0;
          fullName = account.fullName;
          phoneNumber = null;
          address = null;
          employmentStatus = null;
          monthlyIncome = null;
          bankAccount = null;
          identityVerified = account.identityVerified;
          allowPublicListing = account.allowPublicListing;
          shareFinancialDetails = false;
          borrowerStats = null;
          lenderStats = null;
          badges = [];
          hasDefaulted = account.hasDefaulted;
          defaultedLoans = [];
        }
      };
      case null { null };
    }
  };

  public shared query(msg) func hasAccount() : async Bool {
    userManager.hasAccount(msg.caller)
  };

  // Current borrowing limit and how much of it is already committed
  public shared query(msg) func getMyLoanLimit() : async {
    maxAmount : Nat; isVerified : Bool; completedLoans : Nat; requiresCollateral : Bool;
    openExposure : Nat; availableAmount : Nat; hasDefaulted : Bool
  } {
    let exposure = openExposure(msg.caller);
    switch (userManager.getAccount(msg.caller)) {
      case (?account) {
        let maxAmount = getMaxLoanAmount(account);
        let completed = switch (account.borrowerStats) {
          case (?stats) { stats.completedLoans };
          case null { 0 };
        };
        {
          maxAmount = maxAmount;
          isVerified = account.identityVerified;
          completedLoans = completed;
          requiresCollateral = not account.identityVerified;
          openExposure = exposure;
          availableAmount = if (maxAmount > exposure) { maxAmount - exposure } else { 0 };
          hasDefaulted = account.hasDefaulted;
        }
      };
      case null {
        {
          maxAmount = 5_000;
          isVerified = false;
          completedLoans = 0;
          requiresCollateral = true;
          openExposure = exposure;
          availableAmount = if (5_000 > exposure) { 5_000 - exposure } else { 0 };
          hasDefaulted = false;
        }
      };
    }
  };

  public shared(msg) func updateBorrowerProfile(
    fullName : Text,
    phoneNumber : Text,
    employmentStatus : Text,
    monthlyIncome : Nat,
    bankAccount : Text
  ) : async Res {
    if (not isAuthenticated(msg.caller)) { return #err("Authentication required") };

    switch (firstTooLong([
      ("Employment status", employmentStatus, Validation.MAX_SHORT_TEXT),
      ("Bank account", bankAccount, Validation.MAX_SHORT_TEXT)
    ])) {
      case (?err) { return #err(err) };
      case null {};
    };
    switch (Validation.validateName(fullName)) {
      case (?err) { return #err(err) };
      case null {};
    };
    switch (Validation.validatePhoneNumber(phoneNumber)) {
      case (?err) { return #err(err) };
      case null {};
    };
    switch (Validation.validateMonthlyIncome(monthlyIncome)) {
      case (?err) { return #err(err) };
      case null {};
    };

    userManager.autoCreateAccount(msg.caller, now());
    if (userManager.updateBorrowerProfile(msg.caller, fullName, phoneNumber, employmentStatus, monthlyIncome, bankAccount)) {
      #ok("Profile saved")
    } else {
      #err("Account not found")
    }
  };

  // ============ LOAN LIFECYCLE ============
  //
  //   PENDING --(lender funds)--> FUNDED --(both sign)--> ACTIVE
  //   PENDING --(borrower cancels)--> CANCELLED      PENDING --(lender rejects)--> REJECTED
  //   ACTIVE --(past due, sweep)--> INCOMPLETE       ACTIVE/INCOMPLETE --(fully repaid)--> COMPLETED
  //   ACTIVE/INCOMPLETE --(lender marks / liquidates)--> DEFAULTED

  // Returns the contract id, or "ERROR:<reason>"
  public shared(msg) func createLoanRequest(
    amount : Nat,
    interestRate : Nat,
    duration : Nat,
    purpose : Text,
    collateralType : Text,
    collateralAmount : Nat,
    targetLender : Principal
  ) : async Text {
    let borrower = msg.caller;
    if (not isAuthenticated(borrower)) { return "ERROR:Authentication required" };

    // Validate before rate limiting so invalid input doesn't burn the quota
    switch (Validation.validateLoanRequest(amount, interestRate, duration, purpose, collateralType, collateralAmount)) {
      case (?err) { return "ERROR:" # err };
      case null {};
    };
    if (not Validation.checkDurationOverflow(duration)) {
      return "ERROR:Duration value would cause arithmetic overflow";
    };
    if (Principal.isAnonymous(targetLender)) { return "ERROR:Choose a lender" };
    if (Principal.equal(targetLender, borrower)) { return "ERROR:You cannot request a loan from yourself" };

    if (not rateLimiter.checkLimit(borrower, "create_loan", RateLimiter.LOAN_CREATION_LIMIT, now())) {
      return "ERROR:RATE_LIMIT_EXCEEDED";
    };

    userManager.autoCreateAccount(borrower, now());
    let account = switch (userManager.getAccount(borrower)) {
      case (?a) { a };
      case null { return "ERROR:Account not found" };
    };

    if (account.hasDefaulted) {
      return "ERROR:You have a defaulted loan and cannot borrow again.";
    };
    if (not account.identityVerified and collateralType == Types.COLLATERAL_NONE) {
      return "ERROR:Unverified users must provide collateral. Ask the administrator to verify your identity for unsecured loans.";
    };
    if (openRequestCount(borrower) >= Validation.MAX_OPEN_REQUESTS_PER_BORROWER) {
      return "ERROR:You have too many open requests. Cancel one or wait for a reply.";
    };

    // The limit applies to everything the borrower has committed, not to each loan alone
    let maxAmount = getMaxLoanAmount(account);
    let exposure = openExposure(borrower);
    if (exposure + amount > maxAmount) {
      let available = if (maxAmount > exposure) { maxAmount - exposure } else { 0 };
      return "ERROR:Your borrowing limit is ₱" # Nat.toText(maxAmount) # " and ₱" # Nat.toText(available) # " is still available."
        # (if (account.identityVerified) { " Complete more loans to unlock higher limits." } else { " Ask the administrator to verify your identity to raise it." });
    };

    let (loanId, contractId) = loanManager.createLoan(
      borrower, targetLender, amount, interestRate, duration, purpose, collateralType, collateralAmount, now()
    );
    ignore notificationController.notifyLoanRequested(targetLender, loanId, amount, now());
    contractId
  };

  // The addressed lender accepts the request. The term starts now; the loan
  // becomes ACTIVE once both parties have signed.
  public shared(msg) func fundLoan(loanId : LoanId) : async Res {
    let lender = msg.caller;
    if (not isAuthenticated(lender)) { return #err("Authentication required") };
    if (not rateLimiter.checkLimit(lender, "fund_loan", RateLimiter.ACTION_LIMIT, now())) {
      return #err("Too many actions. Please try again later.");
    };

    let loan = switch (loanManager.getLoan(loanId)) {
      case (?l) { l };
      case null { return #err("Loan not found") };
    };
    if (Principal.equal(loan.borrower, lender)) { return #err("You cannot fund your own loan") };
    if (not Principal.equal(loan.targetLender, lender)) { return #err("This request was addressed to another lender") };
    if (loan.status != Types.STATUS_PENDING) { return #err("This request is no longer available") };
    if (now() - loan.createdAt > Finance.PENDING_EXPIRY_NANOS) { return #err("This request has expired") };

    userManager.autoCreateAccount(lender, now());
    if (not loanManager.fundLoan(loanId, lender, now())) { return #err("Could not fund the loan") };

    switch (loanManager.getLoan(loanId)) {
      case (?funded) {
        if (funded.collateralType != Types.COLLATERAL_NONE and funded.collateralAmount > 0) {
          ignore smartContractManager.lockCollateral(funded, now());
        };
        ignore smartContractManager.createRepaymentSchedule(funded, now());
        syncUser(funded.borrower);
        syncUser(lender);
        notify(funded.borrower, Types.NOTIF_CATEGORY_BORROWER, Types.NOTIF_LOAN_FUNDED, "Loan Funded!",
          "Your loan request for " # Nat.toText(funded.amount) # " was accepted. Sign the agreement to activate it.", loanId, null);
        #ok("Loan funded. Both parties must now sign.")
      };
      case null { #err("Loan not found") };
    }
  };

  // Borrower withdraws a request that has not been funded
  public shared(msg) func cancelLoanRequest(loanId : LoanId) : async Res {
    if (not isAuthenticated(msg.caller)) { return #err("Authentication required") };
    if (not rateLimiter.checkLimit(msg.caller, "cancel_loan", RateLimiter.ACTION_LIMIT, now())) {
      return #err("Too many actions. Please try again later.");
    };
    let loan = switch (loanManager.getLoan(loanId)) {
      case (?l) { l };
      case null { return #err("Loan not found") };
    };
    if (not Principal.equal(msg.caller, loan.borrower)) { return #err("Only the borrower can cancel a request") };
    if (loan.status != Types.STATUS_PENDING and loan.status != Types.STATUS_FUNDED) {
      return #err("Only requests that are not yet active can be cancelled");
    };

    let wasFunded = loan.status == Types.STATUS_FUNDED;
    ignore loanManager.updateLoanStatus(loanId, Types.STATUS_CANCELLED);
    ignore loanManager.addEvent(loanId, msg.caller, Types.EVENT_CANCELLED, "cancelled by borrower", "cancel-" # Nat.toText(loanId), now());
    if (wasFunded) {
      withdrawFunded(loan, "The borrower withdrew from the agreement before it was fully signed.");
    };
    #ok("Request cancelled")
  };

  // A funded loan that never gets both signatures must not lock the borrower's limit and
  // collateral forever: either party can back out until the agreement is fully signed.
  private func withdrawFunded(loan : Loan, noticeToLender : Text) {
    ignore smartContractManager.releaseCollateral(loan.id, now());
    syncUser(loan.borrower);
    switch (loan.lender) {
      case (?lnr) {
        syncUser(lnr);
        notify(lnr, Types.NOTIF_CATEGORY_LENDER, Types.NOTIF_LOAN_REJECTED, "Agreement Withdrawn", noticeToLender, loan.id, null);
      };
      case null {};
    };
  };

  // The addressed lender declines a request
  public shared(msg) func rejectLoanRequest(loanId : LoanId, reason : Text) : async Res {
    if (not isAuthenticated(msg.caller)) { return #err("Authentication required") };
    switch (Validation.checkTextLength("Reason", reason, Validation.MAX_LONG_TEXT)) {
      case (?err) { return #err(err) };
      case null {};
    };
    if (not rateLimiter.checkLimit(msg.caller, "reject_loan", RateLimiter.ACTION_LIMIT, now())) {
      return #err("Too many actions. Please try again later.");
    };
    let loan = switch (loanManager.getLoan(loanId)) {
      case (?l) { l };
      case null { return #err("Loan not found") };
    };
    if (not Principal.equal(msg.caller, loan.targetLender)) { return #err("Only the addressed lender can decline this request") };
    if (loan.status != Types.STATUS_PENDING and loan.status != Types.STATUS_FUNDED) {
      return #err("Only requests that are not yet active can be declined");
    };

    let wasFunded = loan.status == Types.STATUS_FUNDED;
    ignore loanManager.updateLoanStatus(loanId, Types.STATUS_REJECTED);
    ignore loanManager.addEvent(loanId, msg.caller, Types.EVENT_REJECTED, "declined by lender", "reject-" # Nat.toText(loanId), now());
    ignore notificationController.notifyLoanRejected(loan.borrower, loanId, reason, now());
    if (wasFunded) {
      // Collateral and both users' records go back to normal (the borrower is told above)
      ignore smartContractManager.releaseCollateral(loanId, now());
      syncUser(loan.borrower);
      syncUser(msg.caller);
    };
    #ok("Request declined")
  };

  // Contract lookup by the id returned from createLoanRequest
  public shared query(msg) func getContractDetails(contractId : Text) : async ?LoanRequest {
    switch (LoanManager.parseContractId(contractId)) {
      case (?loanId) {
        switch (loanManager.getLoan(loanId)) {
          case (?loan) {
            if (LoanManager.contractIdOf(loan) == contractId and canSeeLoan(msg.caller, loan)) { ?loan } else { null }
          };
          case null { null };
        }
      };
      case null { null };
    }
  };

  // Each party signs once while the loan is FUNDED; the second signature activates it
  public shared(msg) func signLoan(loanId : LoanId, sigText : Text, sigHash : Text) : async Res {
    if (not isAuthenticated(msg.caller)) { return #err("Authentication required") };
    switch (firstTooLong([
      ("Signature text", sigText, Validation.MAX_LONG_TEXT),
      ("Signature hash", sigHash, Validation.MAX_SHORT_TEXT)
    ])) {
      case (?err) { return #err(err) };
      case null {};
    };
    if (not rateLimiter.checkLimit(msg.caller, "sign_loan", RateLimiter.ACTION_LIMIT, now())) {
      return #err("Too many actions. Please try again later.");
    };

    let loan = switch (loanManager.getLoan(loanId)) {
      case (?l) { l };
      case null { return #err("Loan not found") };
    };
    if (not isParticipant(msg.caller, loan)) { return #err("Only the borrower or lender can sign") };
    if (loan.status != Types.STATUS_FUNDED) { return #err("This loan is not awaiting signatures") };
    for (existing in loan.signatures.vals()) {
      if (Principal.equal(existing.signer, msg.caller)) { return #err("You have already signed") };
    };

    if (not loanManager.signLoan(loanId, msg.caller, sigText, sigHash, now())) {
      return #err("Could not record the signature");
    };

    switch (loanManager.getLoan(loanId)) {
      case (?updated) {
        if (updated.status == Types.STATUS_ACTIVE) {
          syncUser(updated.borrower);
          switch (updated.lender) {
            case (?lnr) { syncUser(lnr) };
            case null {};
          };
          #ok("Signed. The loan is now active.")
        } else {
          #ok("Signed. Waiting for the other party.")
        }
      };
      case null { #err("Loan not found") };
    }
  };

  // Participants may attach free-form notes to the history. Only NOTE events are
  // accepted: other kinds are written by the canister itself and cannot be forged.
  public shared(msg) func addEvent(loanId : LoanId, kind : Text, payload : Text, eventHash : Text) : async Bool {
    if (kind != Types.EVENT_NOTE) { return false };
    switch (firstTooLong([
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
        if (loan.events.size() >= Validation.MAX_EVENTS_PER_LOAN) { return false };
        loanManager.addEvent(loanId, msg.caller, kind, payload, eventHash, now())
      };
      case null { false };
    }
  };

  // ============ LOAN QUERIES ============

  public shared query(msg) func getLoan(loanId : LoanId) : async ?Loan {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) { if (canSeeLoan(msg.caller, loan)) { ?loan } else { null } };
      case null { null };
    }
  };

  // Users can only list their own loans unless owner
  public shared query(msg) func listLoansFor(principal : Principal) : async [LoanId] {
    if (not Principal.equal(msg.caller, principal) and not isOwner(msg.caller)) { return [] };
    loanManager.listLoansFor(principal)
  };

  // Loans the caller is party to, including requests addressed to them. Requests
  // are private to borrower and addressed lender; there is no public marketplace.
  public shared query(msg) func listAllLoans() : async [Loan] {
    let allLoans = loanManager.getLoans();
    if (isOwner(msg.caller)) { return allLoans };
    Array.filter<Loan>(allLoans, func(loan : Loan) : Bool {
      canSeeLoan(msg.caller, loan)
    })
  };

  public shared query(msg) func verifyEventHash(loanId : LoanId, eventId : Nat, expectedHash : Text) : async Bool {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (canSee(msg.caller, loan)) { loanManager.verifyEventHash(loanId, eventId, expectedHash) } else { false }
      };
      case null { false };
    }
  };

  // ============ SMART CONTRACT RECORDS ============

  public shared query(msg) func getContractActions(loanId : LoanId) : async [SmartContractAction] {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) { if (canSee(msg.caller, loan)) { smartContractManager.getContractActions(loanId) } else { [] } };
      case null { [] };
    }
  };

  public shared query(msg) func getCollateralStatus(loanId : LoanId) : async ?CollateralEscrow {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) { if (canSee(msg.caller, loan)) { smartContractManager.getCollateralStatus(loanId) } else { null } };
      case null { null };
    }
  };

  public shared query(msg) func getRepaymentSchedule(loanId : LoanId) : async ?RepaymentSchedule {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) { if (canSee(msg.caller, loan)) { smartContractManager.getRepaymentSchedule(loanId) } else { null } };
      case null { null };
    }
  };

  // ============ REPAYMENTS ============

  // Borrower logs a payment made off-chain; the lender must confirm it
  public shared(msg) func logRepayment(
    loanId : LoanId,
    amount : Nat,
    paymentMethod : Text,
    evidenceUrl : ?Text,
    evidenceHash : ?Text,
    notes : Text
  ) : async { #ok : Text; #err : Text } {
    if (not isAuthenticated(msg.caller)) { return #err("Authentication required") };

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

    if (not rateLimiter.checkLimit(msg.caller, "log_repayment", RateLimiter.REPAYMENT_SUBMISSION_LIMIT, now())) {
      return #err("Rate limit exceeded. Please try again later.");
    };

    let loan = switch (loanManager.getLoan(loanId)) {
      case (?l) { l };
      case null { return #err("Loan not found") };
    };
    if (not Principal.equal(msg.caller, loan.borrower)) { return #err("Only the borrower can log repayments") };
    if (not acceptsRepayments(loan.status)) { return #err("This loan is not open for repayments.") };

    if (amount == 0) { return #err("Repayment amount must be greater than 0") };
    if (repaymentController.getLogCount(loanId) >= Validation.MAX_REPAYMENT_LOGS_PER_LOAN) {
      return #err("This loan has reached its repayment log limit");
    };
    if (repaymentController.getUnsettledCount(loanId) >= Validation.MAX_UNSETTLED_LOGS_PER_LOAN) {
      return #err("Too many repayments are waiting for the lender. Wait for a response.");
    };

    // What is already confirmed or awaiting a decision counts against what is owed
    let owed = Finance.owedAt(loan, now());
    let committed = repaymentController.getConfirmedTotal(loanId) + repaymentController.getUnsettledTotal(loanId);
    if (committed + amount > owed) {
      let remaining = if (owed > committed) { owed - committed } else { 0 };
      return #err("That is more than is still owed. Remaining: ₱" # Nat.toText(remaining));
    };

    let repaymentId = repaymentController.logRepayment(
      loanId, msg.caller, amount, paymentMethod, evidenceUrl, evidenceHash, notes, now()
    );

    switch (loan.lender) {
      case (?lender) {
        ignore notificationController.notifyRepaymentSubmitted(lender, loanId, repaymentId, amount, now());
      };
      case null {};
    };

    #ok(repaymentId)
  };

  // Lookup shared by the lender's repayment actions
  type LenderContext = { #ok : (RepaymentLog, Loan); #err : Text };

  private func lenderContext(caller : Principal, repaymentId : Text) : LenderContext {
    switch (repaymentController.getRepaymentLog(repaymentId)) {
      case null { #err("Repayment log not found") };
      case (?log) {
        switch (loanManager.getLoan(log.loanId)) {
          case null { #err("Loan not found") };
          case (?loan) {
            switch (loan.lender) {
              case null { #err("Loan has no lender") };
              case (?lender) {
                if (Principal.equal(caller, lender)) { #ok((log, loan)) } else { #err("Only the lender can respond to repayments") }
              };
            }
          };
        }
      };
    }
  };

  // Mark a loan COMPLETED: release collateral, refresh both users' records, reward the borrower
  private func completeLoan(loan : Loan, actor_ : Principal, t : Timestamp) {
    ignore loanManager.updateLoanStatus(loan.id, Types.STATUS_COMPLETED);
    ignore loanManager.addEvent(loan.id, actor_, Types.EVENT_COMPLETED, "fully repaid", "completed-" # Nat.toText(loan.id), t);
    ignore smartContractManager.releaseCollateral(loan.id, t);
    ignore userManager.adjustCreditScore(loan.borrower, 50);
    syncUser(loan.borrower);
    switch (loan.lender) {
      case (?lnr) {
        syncUser(lnr);
        notify(lnr, Types.NOTIF_CATEGORY_LENDER, "investment_completed", "Investment Completed",
          "This loan has been fully repaid and marked as completed.", loan.id, null);
      };
      case null {};
    };
    notify(loan.borrower, Types.NOTIF_CATEGORY_BORROWER, "loan_completed", "Loan Completed",
      "Your loan has been fully repaid and marked as completed.", loan.id, null);
  };

  public shared(msg) func confirmRepayment(repaymentId : Text, notes : Text) : async { #ok : Text; #err : Text } {
    if (Text.size(notes) > Validation.MAX_LONG_TEXT or Text.size(repaymentId) > Validation.MAX_SHORT_TEXT) {
      return #err("Input too long");
    };
    if (not rateLimiter.checkLimit(msg.caller, "confirm_repayment", RateLimiter.ACTION_LIMIT, now())) {
      return #err("Too many actions. Please try again later.");
    };
    let (log, loan) = switch (lenderContext(msg.caller, repaymentId)) {
      case (#ok(pair)) { pair };
      case (#err(e)) { return #err(e) };
    };
    if (not acceptsRepayments(loan.status)) { return #err("This loan is not open for repayments") };
    if (not repaymentController.confirmRepayment(repaymentId, msg.caller, notes, now())) {
      return #err("This repayment was already settled");
    };

    let t = now();
    ignore loanManager.addEvent(
      log.loanId, msg.caller, Types.EVENT_REPAYMENT_CONFIRMED,
      "Repayment confirmed: id=" # repaymentId # ", amount=" # Nat.toText(log.amount) # (if (notes == "") { "" } else { ", notes=" # notes }),
      "repayment-confirmed:" # repaymentId # ":" # Nat.toText(log.amount) # ":" # Int.toText(t),
      t
    );
    ignore loanManager.updateTotalRepaid(log.loanId, log.amount);

    // A payment submitted before the due date earns a small credit bonus
    switch (loan.dueDate) {
      case (?due) { if (log.timestamp <= due) { ignore userManager.adjustCreditScore(loan.borrower, 10) } };
      case null {};
    };

    // Settled once the confirmed total covers what was owed when the borrower paid
    if (repaymentController.getConfirmedTotal(loan.id) >= Finance.owedAt(loan, log.timestamp)) {
      completeLoan(loan, msg.caller, t);
    };

    ignore notificationController.notifyRepaymentConfirmed(log.submittedBy, log.loanId, repaymentId, log.amount, t);
    #ok("Repayment confirmed successfully")
  };

  public shared(msg) func rejectRepayment(repaymentId : Text, reason : Text) : async { #ok : Text; #err : Text } {
    if (Text.size(reason) > Validation.MAX_LONG_TEXT or Text.size(repaymentId) > Validation.MAX_SHORT_TEXT) {
      return #err("Input too long");
    };
    if (not rateLimiter.checkLimit(msg.caller, "reject_repayment", RateLimiter.ACTION_LIMIT, now())) {
      return #err("Too many actions. Please try again later.");
    };
    let (log, _loan) = switch (lenderContext(msg.caller, repaymentId)) {
      case (#ok(pair)) { pair };
      case (#err(e)) { return #err(e) };
    };
    if (not repaymentController.rejectRepayment(repaymentId, msg.caller, reason, now())) {
      return #err("This repayment was already settled");
    };

    let t = now();
    ignore loanManager.addEvent(
      log.loanId, msg.caller, Types.EVENT_REPAYMENT_REJECTED,
      "Repayment rejected: id=" # repaymentId # (if (reason == "") { "" } else { ", reason=" # reason }),
      "repayment-rejected:" # repaymentId # ":" # Int.toText(t),
      t
    );
    notify(log.submittedBy, Types.NOTIF_CATEGORY_BORROWER, Types.NOTIF_REPAYMENT_REJECTED, "Repayment Rejected",
      "Your repayment has been rejected by the lender. Reason: " # reason, log.loanId, ?repaymentId);
    #ok("Repayment rejected")
  };

  // The lender flags a pending repayment as questionable. A disputed repayment can
  // still be confirmed or rejected afterwards.
  public shared(msg) func disputeRepayment(repaymentId : Text, reason : Text) : async { #ok : Text; #err : Text } {
    if (Text.size(reason) > Validation.MAX_LONG_TEXT or Text.size(repaymentId) > Validation.MAX_SHORT_TEXT) {
      return #err("Input too long");
    };
    if (not rateLimiter.checkLimit(msg.caller, "dispute_repayment", RateLimiter.ACTION_LIMIT, now())) {
      return #err("Too many actions. Please try again later.");
    };
    let (log, _loan) = switch (lenderContext(msg.caller, repaymentId)) {
      case (#ok(pair)) { pair };
      case (#err(e)) { return #err(e) };
    };
    if (not repaymentController.disputeRepayment(repaymentId, reason, now())) {
      return #err("Only pending repayments can be disputed");
    };

    let t = now();
    ignore loanManager.addEvent(
      log.loanId, msg.caller, Types.EVENT_REPAYMENT_DISPUTED,
      "Repayment disputed: id=" # repaymentId # (if (reason == "") { "" } else { ", reason=" # reason }),
      "repayment-disputed:" # repaymentId # ":" # Int.toText(t),
      t
    );
    notify(log.submittedBy, Types.NOTIF_CATEGORY_BORROWER, "repayment_disputed", "Repayment Disputed",
      "Your repayment has been disputed by the lender. Reason: " # reason, log.loanId, ?repaymentId);
    #ok("Repayment disputed")
  };

  public shared query(msg) func getRepaymentLog(repaymentId : Text) : async ?RepaymentLog {
    switch (repaymentController.getRepaymentLog(repaymentId)) {
      case (?log) {
        switch (loanManager.getLoan(log.loanId)) {
          case (?loan) { if (canSee(msg.caller, loan)) { ?log } else { null } };
          case null { null };
        }
      };
      case null { null };
    }
  };

  public shared query(msg) func getLoanRepaymentLogs(loanId : LoanId) : async [RepaymentLog] {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) { if (canSee(msg.caller, loan)) { repaymentController.getLoanRepaymentLogs(loanId) } else { [] } };
      case null { [] };
    }
  };

  public shared query(msg) func getConfirmedRepaymentTotal(loanId : LoanId) : async Nat {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) { if (canSee(msg.caller, loan)) { repaymentController.getConfirmedTotal(loanId) } else { 0 } };
      case null { 0 };
    }
  };

  // ============ NOTIFICATIONS ============

  public shared query(msg) func getNotifications() : async [Notification] {
    notificationController.getUserNotifications(msg.caller)
  };

  public shared query(msg) func getUnreadNotificationCount() : async Nat {
    notificationController.getUnreadCount(msg.caller)
  };

  public shared(msg) func markNotificationAsRead(notifId : Text) : async Bool {
    notificationController.markAsRead(notifId, msg.caller)
  };

  public shared(msg) func markAllNotificationsAsRead() : async Bool {
    notificationController.markAllAsRead(msg.caller)
  };

  // ============ DEFAULT / OVERDUE ============

  // The one path into DEFAULTED: status, collateral, credit score, records, notices
  private func finalizeDefault(loan : Loan, actor_ : Principal, t : Timestamp) {
    ignore loanManager.updateLoanStatus(loan.id, Types.STATUS_DEFAULTED);
    ignore loanManager.addEvent(loan.id, actor_, Types.EVENT_DEFAULTED, "marked as defaulted", "default-" # Nat.toText(loan.id), t);
    ignore smartContractManager.liquidateCollateral(loan.id, t);
    ignore userManager.adjustCreditScore(loan.borrower, -100);
    ignore userManager.recordDefault(loan.borrower, loan.id);
    syncUser(loan.borrower);
    switch (loan.lender) {
      case (?lnr) { syncUser(lnr) };
      case null {};
    };
    notify(loan.borrower, Types.NOTIF_CATEGORY_BORROWER, "loan_defaulted", "Loan Marked as Defaulted",
      "Your loan has been marked as defaulted. Your credit score has been reduced.", loan.id, null);
  };

  // Lender declares a past-due loan defaulted
  public shared(msg) func markLoanAsDefault(loanId : LoanId) : async Bool {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (not isLender(msg.caller, loan.lender)) { return false };
        if (loan.status != Types.STATUS_ACTIVE and loan.status != Types.STATUS_INCOMPLETE) { return false };
        if (not Finance.isPastDue(loan, now())) { return false };
        finalizeDefault(loan, msg.caller, now());
        true
      };
      case null { false };
    }
  };

  // Lender (or owner) takes the collateral once a loan is 7+ days past due
  public shared(msg) func liquidateCollateral(loanId : LoanId) : async Bool {
    switch (loanManager.getLoan(loanId)) {
      case (?loan) {
        if (not (isLender(msg.caller, loan.lender) or isOwner(msg.caller))) { return false };
        if (loan.status != Types.STATUS_ACTIVE and loan.status != Types.STATUS_INCOMPLETE) { return false };
        switch (loan.dueDate) {
          case (?due) { if (now() - due < Finance.LIQUIDATION_GRACE_NANOS) { return false } };
          case null { return false };
        };
        finalizeDefault(loan, msg.caller, now());
        true
      };
      case null { false };
    }
  };

  // Move ACTIVE loans past their due date to INCOMPLETE (still accepting payments).
  // Each loan transitions once, so the penalty and the notices are sent once.
  private func runOverdueSweep(t : Timestamp) : [LoanId] {
    let moved = Buffer.Buffer<LoanId>(0);
    for (loan in loanManager.getLoans().vals()) {
      if (loan.status == Types.STATUS_ACTIVE and Finance.isPastDue(loan, t)) {
        ignore loanManager.updateLoanStatus(loan.id, Types.STATUS_INCOMPLETE);
        ignore loanManager.addEvent(loan.id, loan.borrower, Types.EVENT_OVERDUE, "past due date", "overdue-" # Nat.toText(loan.id), t);
        smartContractManager.recordAction(loan.id, Types.ACTION_APPLY_PENALTY,
          "Loan is past due. Late charges accrue daily at the loan rate + 5%.", t);
        ignore userManager.adjustCreditScore(loan.borrower, -30);
        syncUser(loan.borrower);
        notify(loan.borrower, Types.NOTIF_CATEGORY_BORROWER, "payment_overdue", "Payment Overdue",
          "Your loan is past its due date. Please repay as soon as possible; late charges are accruing.", loan.id, null);
        switch (loan.lender) {
          case (?lnr) {
            notify(lnr, Types.NOTIF_CATEGORY_LENDER, "borrower_overdue", "Borrower Payment Overdue",
              "Loan #" # Nat.toText(loan.id) # " is past its due date.", loan.id, null);
          };
          case null {};
        };
        moved.add(loan.id);
      };
    };
    Buffer.toArray(moved)
  };

  // Owner can run the sweep on demand; it also runs daily on a timer
  public shared(msg) func checkOverduePayments() : async [LoanId] {
    if (not isOwner(msg.caller)) { return [] };
    runOverdueSweep(now())
  };

  // Timers do not survive upgrades, but this statement runs again on every install
  // and upgrade, so the daily sweep is always re-armed.
  ignore Timer.recurringTimer<system>(#seconds(86_400), func() : async () {
    ignore runOverdueSweep(now());
  });
};
