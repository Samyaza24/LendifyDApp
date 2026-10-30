// lib/UserManager.mo - User account management module
import Principal "mo:base/Principal";
import HashMap "mo:base/HashMap";
import Iter "mo:base/Iter";
import Array "mo:base/Array";
import Int "mo:base/Int";
import Types "./Types";

module {
  public type UserAccount = Types.UserAccount;
  public type UserId = Types.UserId;
  public type Timestamp = Types.Timestamp;

  let MAX_SCORE : Nat = 1000;
  let INITIAL_SCORE : Nat = 500;

  func newAccount(id : Principal, name : Text, email : Text, now : Timestamp) : UserAccount {
    {
      id = id;
      name = name;
      email = email;
      createdAt = now;
      isVerified = false;
      creditScore = INITIAL_SCORE;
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
    }
  };

  public class UserManager() {
    let users = HashMap.HashMap<Principal, UserAccount>(16, Principal.equal, Principal.hash);

    // Apply `f` to one account. False if the account does not exist.
    func update(userId : Principal, f : UserAccount -> UserAccount) : Bool {
      switch (users.get(userId)) {
        case (?user) { users.put(userId, f(user)); true };
        case null { false };
      }
    };

    // Create a new user account. False if one already exists.
    public func createAccount(caller : Principal, name : Text, email : Text, now : Timestamp) : Bool {
      if (users.get(caller) != null) { return false };
      users.put(caller, newAccount(caller, name, email, now));
      true
    };

    // Auto-create a default account for first-time callers
    public func autoCreateAccount(caller : Principal, now : Timestamp) : () {
      if (users.get(caller) == null) {
        users.put(caller, newAccount(caller, "Anonymous User", "", now));
      };
    };

    public func getAccount(userId : Principal) : ?UserAccount { users.get(userId) };

    public func hasAccount(userId : Principal) : Bool { users.get(userId) != null };

    // All accounts, oldest first (for stable storage and the admin listing)
    public func getUsers() : [UserAccount] {
      let all = Iter.toArray(users.vals());
      Array.sort<UserAccount>(all, func(a, b) { if (a.createdAt < b.createdAt) { #less } else if (a.createdAt > b.createdAt) { #greater } else { #equal } })
    };

    public func loadUsers(stableUsers : [UserAccount]) : () {
      for (user in stableUsers.vals()) { users.put(user.id, user) };
    };

    // Move a credit score by `delta`, clamped to 0..1000
    public func adjustCreditScore(userId : Principal, delta : Int) : Bool {
      update(userId, func(user) {
        let moved : Int = user.creditScore + delta;
        let clamped : Int = if (moved < 0) { 0 } else if (moved > MAX_SCORE) { MAX_SCORE } else { moved };
        { user with creditScore = Int.abs(clamped) }
      })
    };

    // Self-reported profile data. creditScore and identityVerified are
    // system-managed and are never touched here.
    public func updateBorrowerProfile(
      userId : Principal,
      fullNameVal : Text,
      phone : Text,
      employment : Text,
      income : Nat,
      bankAcct : Text
    ) : Bool {
      update(userId, func(user) {
        {
          user with
          fullName = ?fullNameVal;
          phoneNumber = ?phone;
          employmentStatus = ?employment;
          monthlyIncome = ?income;
          bankAccount = ?bankAcct;
        }
      })
    };

    // Admin-only (enforced by the caller in main.mo)
    public func setIdentityVerified(userId : Principal, verified : Bool) : Bool {
      update(userId, func(user) { { user with identityVerified = verified } })
    };

    public func setBorrowerStats(userId : Principal, stats : Types.BorrowerStats) : Bool {
      update(userId, func(user) { { user with borrowerStats = ?stats } })
    };

    // Counters are recomputed from the loan book by main.mo, never incremented
    public func setCounters(userId : Principal, activeLoans : Nat, totalBorrowed : Nat, totalLent : Nat) : Bool {
      update(userId, func(user) {
        { user with activeLoans = activeLoans; totalBorrowed = totalBorrowed; totalLent = totalLent }
      })
    };

    // Record a default: flag the account and remember the loan (once)
    public func recordDefault(userId : Principal, loanId : Types.LoanId) : Bool {
      update(userId, func(user) {
        var known = false;
        for (id in user.defaultedLoans.vals()) { if (id == loanId) { known := true } };
        let list = if (known) { user.defaultedLoans } else { Array.append(user.defaultedLoans, [loanId]) };
        { user with hasDefaulted = true; defaultedLoans = list }
      })
    };
  }
}
