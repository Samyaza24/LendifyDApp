// lib/UserManager.mo - User account management module
import Principal "mo:base/Principal";
import Buffer "mo:base/Buffer";
import Nat "mo:base/Nat";
import Int "mo:base/Int";
import Array "mo:base/Array";
import Types "./Types";

module {
  public type UserAccount = Types.UserAccount;
  public type UserId = Types.UserId;
  public type Timestamp = Types.Timestamp;
  public type TotpState = Types.TotpState;

  public class UserManager() {
    let users = Buffer.Buffer<UserAccount>(0);
    let totpStates = Buffer.Buffer<TotpState>(0);

    // Create a new user account
    public func createAccount(caller: Principal, name: Text, email: Text, now: Timestamp) : Bool {
      // Check if account already exists
      for (user in users.vals()) {
        if (Principal.equal(user.id, caller)) {
          return false;
        };
      };
      
      let newUser : UserAccount = {
        id = caller;
        name = name;
        email = email;
        createdAt = now;
        isVerified = false;
        creditScore = 500;
        totalBorrowed = 0;
        totalLent = 0;
        activeLoans = 0;
        fullName = null;
        phoneNumber = null;
        address = null;
        employmentStatus = null;
        monthlyIncome = null;
        bankAccount = null;
        identityVerified = false;
        allowPublicListing = false;
        shareFinancialDetails = false;
        borrowerStats = null;
        lenderStats = null;
        badges = [];
        hasDefaulted = false;
        defaultedLoans = [];
      };
      
      users.add(newUser);
      true
    };

    // Auto-create default account
    public func autoCreateAccount(caller: Principal, now: Timestamp) : () {
      var hasExistingAccount = false;
      for (user in users.vals()) {
        if (Principal.equal(user.id, caller)) {
          hasExistingAccount := true;
        };
      };
      
      if (not hasExistingAccount) {
        let newUser : UserAccount = {
          id = caller;
          name = "Anonymous User";
          email = "";
          createdAt = now;
          isVerified = false;
          creditScore = 500;
          totalBorrowed = 0;
          totalLent = 0;
          activeLoans = 0;
          fullName = null;
          phoneNumber = null;
          address = null;
          employmentStatus = null;
          monthlyIncome = null;
          bankAccount = null;
          identityVerified = false;
          allowPublicListing = false;
          shareFinancialDetails = false;
          borrowerStats = null;
          lenderStats = null;
          badges = [];
          hasDefaulted = false;
          defaultedLoans = [];
        };
        users.add(newUser);
        // Initialize empty TOTP state for new user
        let state : TotpState = {
          userId = caller;
          enabled = false;
          secret = null;
          backupCodesHashed = [];
          lastUsedStep = null;
          skew = 1;
        };
        totpStates.add(state);
      };
    };

    // ============ TOTP MANAGEMENT ============

    // Get TOTP state for a user
    public func getTotpState(userId: Principal) : ?TotpState {
      for (st in totpStates.vals()) {
        if (Principal.equal(st.userId, userId)) { return ?st };
      };
      null
    };

    // Ensure a TOTP state exists for a user (internal helper)
    func ensureTotpState(userId: Principal) : Nat {
      var idx : Nat = 0;
      label l for (st in totpStates.vals()) {
        if (Principal.equal(st.userId, userId)) { break l };
        idx += 1;
      };
      if (idx < totpStates.size()) { return idx };
      let st : TotpState = {
        userId = userId;
        enabled = false;
        secret = null;
        backupCodesHashed = [];
        lastUsedStep = null;
        skew = 1;
      };
      totpStates.add(st);
      return totpStates.size() - 1;
    };

    public func enableTotp(userId: Principal, secret: Text, backupCodesHashed: [Text], skew: Nat) : Bool {
      let idx = ensureTotpState(userId);
      let current = totpStates.get(idx);
      let updated : TotpState = {
        userId = current.userId;
        enabled = true;
        secret = ?secret;
        backupCodesHashed = backupCodesHashed;
        lastUsedStep = current.lastUsedStep;
        skew = if (skew == 0) { 1 } else { skew };
      };
      totpStates.put(idx, updated);
      true
    };

    public func disableTotp(userId: Principal) : Bool {
      let idx = ensureTotpState(userId);
      let current = totpStates.get(idx);
      let updated : TotpState = {
        userId = current.userId;
        enabled = false;
        secret = null;
        backupCodesHashed = [];
        lastUsedStep = null;
        skew = current.skew;
      };
      totpStates.put(idx, updated);
      true
    };

    // Remove a matching backup code hash if present
    public func consumeBackupCode(userId: Principal, codeHash: Text) : Bool {
      let idx = ensureTotpState(userId);
      let current = totpStates.get(idx);
      var remaining : [Text] = [];
      var found : Bool = false;
      for (h in current.backupCodesHashed.vals()) {
        if (h == codeHash and not found) {
          found := true;
        } else {
          remaining := Array.append<Text>(remaining, [h]);
        };
      };
      if (not found) { return false };
      let updated : TotpState = {
        userId = current.userId;
        enabled = current.enabled;
        secret = current.secret;
        backupCodesHashed = remaining;
        lastUsedStep = current.lastUsedStep;
        skew = current.skew;
      };
      totpStates.put(idx, updated);
      true
    };

    // Export/import for stable storage
    public func exportTotpStates() : [TotpState] { Buffer.toArray(totpStates) };
    public func importTotpStates(states: [TotpState]) : () {
      for (s in states.vals()) { totpStates.add(s) };
    };

    // Get account by user ID
    public func getAccount(userId: Principal) : ?UserAccount {
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          return ?user;
        };
      };
      null
    };

    // Check if user has account
    public func hasAccount(userId: Principal) : Bool {
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          return true;
        };
      };
      false
    };

    // Get all users (for stable storage)
    public func getUsers() : [UserAccount] {
      Buffer.toArray(users)
    };

    // Load users from stable storage
    public func loadUsers(stableUsers: [UserAccount]) : () {
      for (user in stableUsers.vals()) {
        users.add(user);
      };
    };

    // Update user credit score
    public func updateCreditScore(userId: Principal, newScore: Nat) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = newScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Update borrower profile information
    public func updateBorrowerProfile(
      userId: Principal,
      fullNameVal: Text,
      phone: Text,
      employment: Text,
      income: Nat,
      bankAcct: Text,
      idVerified: Bool
    ) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          // Calculate credit score dynamically
          var creditScore = 500; // Base score
          if (idVerified) { creditScore += 100 };
          if (income > 2000000) { creditScore += 100 }  // >20k income
          else if (income > 1000000) { creditScore += 50 };  // >10k income
          if (employment == "Full-time") { creditScore += 100 }
          else if (employment == "Part-time" or employment == "Self-employed") { creditScore += 50 };

          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = creditScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = ?fullNameVal;
            phoneNumber = ?phone;
            address = user.address;
            employmentStatus = ?employment;
            monthlyIncome = ?income;
            bankAccount = ?bankAcct;
            identityVerified = idVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Add bonus points for on-time payment
    public func addPaymentBonus(userId: Principal) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let newScore = if (user.creditScore + 10 > 1000) { 1000 } else { user.creditScore + 10 };
          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = newScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Add bonus for completing a loan
    public func addLoanCompletionBonus(userId: Principal) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let newScore = if (user.creditScore + 50 > 1000) { 1000 } else { user.creditScore + 50 };
          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = newScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Apply penalty for missed payment
    public func applyMissedPaymentPenalty(userId: Principal) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let penalty : Nat = 100;
          let newScore : Nat = if (user.creditScore > penalty) { 
            Nat.sub(user.creditScore, penalty) 
          } else { 0 };
          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = newScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Apply penalty for defaulted loan
    public func applyDefaultPenalty(userId: Principal) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let penalty : Nat = 200;
          let newScore : Nat = if (user.creditScore > penalty) { 
            Nat.sub(user.creditScore, penalty) 
          } else { 0 };
          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = newScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Increment defaulted loans counter
    public func incrementDefaultedLoans(userId: Principal) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = user.creditScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = true;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Award badge to user
    public func awardBadge(userId: Principal, badgeId: Text, badgeName: Text, description: Text, earnedAt: Timestamp) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          // Check if badge already exists
          for (badge in user.badges.vals()) {
            if (badge.id == badgeId) {
              return false; // Badge already awarded
            };
          };

          let newBadge : Types.Badge = {
            id = badgeId;
            name = badgeName;
            description = description;
            icon = "🏆"; // Default badge icon
            earnedAt = earnedAt;
          };

          let updatedBadges = Array.append(user.badges, [newBadge]);

          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = user.creditScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = updatedBadges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Update total borrowed amount
    public func updateTotalBorrowed(userId: Principal, amount: Nat) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = user.creditScore;
            totalBorrowed = user.totalBorrowed + amount;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Update total lent amount
    public func updateTotalLent(userId: Principal, amount: Nat) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = user.creditScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent + amount;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Update active loans count
    public func updateActiveLoans(userId: Principal, delta: Int) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let newCount = if (delta < 0 and user.activeLoans == 0) {
            0
          } else if (delta < 0 and user.activeLoans >= Int.abs(delta)) {
            Nat.sub(user.activeLoans, Int.abs(delta))
          } else if (delta > 0) {
            user.activeLoans + Int.abs(delta)
          } else {
            user.activeLoans
          };

          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = user.creditScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = newCount;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = user.borrowerStats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };

    // Recompute borrower stats from provided loan snapshot
    public func setBorrowerStats(userId: Principal, stats: Types.BorrowerStats) : Bool {
      var index = 0;
      for (user in users.vals()) {
        if (Principal.equal(user.id, userId)) {
          let updatedUser : UserAccount = {
            id = user.id;
            name = user.name;
            email = user.email;
            createdAt = user.createdAt;
            isVerified = user.isVerified;
            creditScore = user.creditScore;
            totalBorrowed = user.totalBorrowed;
            totalLent = user.totalLent;
            activeLoans = user.activeLoans;
            fullName = user.fullName;
            phoneNumber = user.phoneNumber;
            address = user.address;
            employmentStatus = user.employmentStatus;
            monthlyIncome = user.monthlyIncome;
            bankAccount = user.bankAccount;
            identityVerified = user.identityVerified;
            allowPublicListing = user.allowPublicListing;
            shareFinancialDetails = user.shareFinancialDetails;
            borrowerStats = ?stats;
            lenderStats = user.lenderStats;
            badges = user.badges;
            hasDefaulted = user.hasDefaulted;
            defaultedLoans = user.defaultedLoans;
          };
          users.put(index, updatedUser);
          return true;
        };
        index += 1;
      };
      false
    };
  }
}
