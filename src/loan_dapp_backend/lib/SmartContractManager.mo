// lib/SmartContractManager.mo - Smart contract enforcement module
import Time "mo:base/Time";
import Principal "mo:base/Principal";
import Buffer "mo:base/Buffer";
import Array "mo:base/Array";
import Nat "mo:base/Nat";
import Int "mo:base/Int";
import Types "./Types";
import Finance "./Finance";

module {
  public type LoanId = Types.LoanId;
  public type Timestamp = Types.Timestamp;
  public type CollateralEscrow = Types.CollateralEscrow;
  public type RepaymentSchedule = Types.RepaymentSchedule;
  public type RepaymentInstallment = Types.RepaymentInstallment;
  public type SmartContractAction = Types.SmartContractAction;
  public type LoanRequest = Types.LoanRequest;

  public class SmartContractManager() {
    let escrows = Buffer.Buffer<CollateralEscrow>(0);
    let schedules = Buffer.Buffer<RepaymentSchedule>(0);
    let contractActions = Buffer.Buffer<SmartContractAction>(0);

    // Lock collateral in escrow
    public func lockCollateral(loan: LoanRequest, now: Timestamp) : Bool {
      if (loan.collateralType == Types.COLLATERAL_NONE or loan.collateralAmount == 0) {
        return false;
      };

      // One escrow per loan
      for (existing in escrows.vals()) {
        if (existing.loanId == loan.id) { return false };
      };

      let escrow : CollateralEscrow = {
        loanId = loan.id;
        collateralType = loan.collateralType;
        collateralAmount = loan.collateralAmount;
        escrowAddress = "escrow_" # Nat.toText(loan.id);
        isLocked = true;
        lockTimestamp = ?now;
        releaseCondition = Types.RELEASE_LOAN_REPAID;
      };

      escrows.add(escrow);

      let action : SmartContractAction = {
        loanId = loan.id;
        actionType = Types.ACTION_LOCK_COLLATERAL;
        executedAt = now;
        executedBy = "SYSTEM";
        details = "Collateral locked: " # loan.collateralType # " amount: " # Nat.toText(loan.collateralAmount);
        success = true;
      };
      contractActions.add(action);

      true
    };

    // Create automated repayment schedule
    public func createRepaymentSchedule(loan: LoanRequest, now: Timestamp) : Bool {
      if (loan.status != Types.STATUS_FUNDED) { return false };

      // One schedule per loan
      for (existing in schedules.vals()) {
        if (existing.loanId == loan.id) { return false };
      };

      let totalAmount = Finance.totalOwed(loan);
      let installmentAmount = totalAmount;
      // Term starts when the loan is funded; the loan's due date is the source of truth
      let dueDate : Timestamp = switch (loan.dueDate) {
        case (?d) { d };
        case null { now + loan.duration * Finance.NANOS_PER_DAY };
      };

      let installment : RepaymentInstallment = {
        installmentNumber = 1;
        amount = installmentAmount;
        dueDate = dueDate;
        paidDate = null;
        isPaid = false;
        isOverdue = false;
        penaltyApplied = 0;
      };

      let schedule : RepaymentSchedule = {
        loanId = loan.id;
        totalAmount = totalAmount;
        installments = [installment];
        nextDueDate = dueDate;
        overdueAmount = 0;
        penaltyAmount = 0;
      };

      schedules.add(schedule);

      let action : SmartContractAction = {
        loanId = loan.id;
        actionType = Types.ACTION_CREATE_SCHEDULE;
        executedAt = now;
        executedBy = "SYSTEM";
        details = "Repayment schedule created. Due: " # Int.toText(dueDate) # " Amount: " # Nat.toText(totalAmount);
        success = true;
      };
      contractActions.add(action);

      true
    };

    // Append an entry to the contract audit trail
    public func recordAction(loanId: LoanId, actionType: Text, details: Text, now: Timestamp) : () {
      contractActions.add({
        loanId = loanId;
        actionType = actionType;
        executedAt = now;
        executedBy = "SYSTEM";
        details = details;
        success = true;
      });
    };

    // Hand the collateral to the lender after a default (escrow bookkeeping only;
    // the loan status change is the caller's job). False if nothing was locked.
    public func liquidateCollateral(loanId: LoanId, now: Timestamp) : Bool {
      var j = 0;
      while (j < escrows.size()) {
        let escrow = escrows.get(j);
        if (escrow.loanId == loanId and escrow.isLocked) {
          escrows.put(j, { escrow with isLocked = false; releaseCondition = Types.RELEASE_LOAN_DEFAULTED });
          contractActions.add({
            loanId = loanId;
            actionType = Types.ACTION_LIQUIDATE;
            executedAt = now;
            executedBy = "SYSTEM";
            details = "Collateral liquidated due to default. Type: " # escrow.collateralType # " Amount: " # Nat.toText(escrow.collateralAmount);
            success = true;
          });
          return true;
        };
        j += 1;
      };
      false
    };

    // Release locked collateral back to the borrower once the loan is repaid
    public func releaseCollateral(loanId: LoanId, now: Timestamp) : Bool {
      var j = 0;
      while (j < escrows.size()) {
        let escrow = escrows.get(j);
        if (escrow.loanId == loanId and escrow.isLocked) {
          escrows.put(j, { escrow with isLocked = false; releaseCondition = Types.RELEASE_LOAN_REPAID });
          contractActions.add({
            loanId = loanId;
            actionType = Types.ACTION_RELEASE_FUNDS;
            executedAt = now;
            executedBy = "SYSTEM";
            details = "Collateral released: loan repaid. Type: " # escrow.collateralType # " Amount: " # Nat.toText(escrow.collateralAmount);
            success = true;
          });
          return true;
        };
        j += 1;
      };
      false
    };

    // Get smart contract actions for a loan
    public func getContractActions(loanId: LoanId) : [SmartContractAction] {
      let result = Buffer.Buffer<SmartContractAction>(0);
      var i = 0;
      while (i < contractActions.size()) {
        let action = contractActions.get(i);
        if (action.loanId == loanId) {
          result.add(action);
        };
        i += 1;
      };
      Buffer.toArray(result)
    };

    // Get collateral escrow status
    public func getCollateralStatus(loanId: LoanId) : ?CollateralEscrow {
      var i = 0;
      while (i < escrows.size()) {
        let escrow = escrows.get(i);
        if (escrow.loanId == loanId) {
          return ?escrow;
        };
        i += 1;
      };
      null
    };

    // Get repayment schedule
    public func getRepaymentSchedule(loanId: LoanId) : ?RepaymentSchedule {
      var i = 0;
      while (i < schedules.size()) {
        let schedule = schedules.get(i);
        if (schedule.loanId == loanId) {
          return ?schedule;
        };
        i += 1;
      };
      null
    };

    // Get all data for stable storage
    public func getEscrows() : [CollateralEscrow] {
      Buffer.toArray(escrows)
    };

    public func getSchedules() : [RepaymentSchedule] {
      Buffer.toArray(schedules)
    };

    public func getActions() : [SmartContractAction] {
      Buffer.toArray(contractActions)
    };

    // Load from stable storage
    public func loadEscrows(stableEscrows: [CollateralEscrow]) : () {
      for (escrow in stableEscrows.vals()) {
        escrows.add(escrow);
      };
    };

    public func loadSchedules(stableSchedules: [RepaymentSchedule]) : () {
      for (schedule in stableSchedules.vals()) {
        schedules.add(schedule);
      };
    };

    public func loadActions(stableActions: [SmartContractAction]) : () {
      for (action in stableActions.vals()) {
        contractActions.add(action);
      };
    };
  }
}
