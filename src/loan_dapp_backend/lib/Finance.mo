// lib/Finance.mo - The single source of truth for what a loan costs.
//
// Interest is simple interest on the principal, rounded to the nearest unit:
//   term interest = amount * rateBP * days / (365 * 10000)
// Once the due date has passed, a late charge accrues per full day overdue at
// (rateBP + LATE_PENALTY_BP) on the principal.
import Int "mo:base/Int";
import Types "./Types";

module {
  public let NANOS_PER_DAY : Int = 86_400_000_000_000;
  public let LATE_PENALTY_BP : Nat = 500; // +5.00% annual while overdue
  public let LIQUIDATION_GRACE_NANOS : Int = 604_800_000_000_000; // 7 days past due
  public let PENDING_EXPIRY_NANOS : Int = 2_592_000_000_000_000; // 30 days

  let DENOMINATOR : Nat = 3_650_000; // 365 days * 10,000 basis points

  func interest(amount : Nat, rateBp : Nat, days : Nat) : Nat {
    (amount * rateBp * days + DENOMINATOR / 2) / DENOMINATOR
  };

  // Principal + interest for the whole term
  public func totalOwed(loan : Types.LoanRequest) : Nat {
    loan.amount + interest(loan.amount, loan.interestRate, loan.duration)
  };

  // Late charge accrued at `now` (0 until a full day past due)
  public func lateInterest(loan : Types.LoanRequest, now : Types.Timestamp) : Nat {
    switch (loan.dueDate) {
      case null { 0 };
      case (?due) {
        if (now <= due) { return 0 };
        let daysLate : Nat = Int.abs((now - due) / NANOS_PER_DAY);
        interest(loan.amount, loan.interestRate + LATE_PENALTY_BP, daysLate)
      };
    }
  };

  // Everything owed if settled at `now`
  public func owedAt(loan : Types.LoanRequest, now : Types.Timestamp) : Nat {
    totalOwed(loan) + lateInterest(loan, now)
  };

  public func isPastDue(loan : Types.LoanRequest, now : Types.Timestamp) : Bool {
    switch (loan.dueDate) {
      case (?due) { now > due };
      case null { false };
    }
  };
}
