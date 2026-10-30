// lib/RepaymentController.mo - Manages repayment logging and confirmation
import HashMap "mo:base/HashMap";
import Array "mo:base/Array";
import Text "mo:base/Text";
import Principal "mo:base/Principal";
import Nat "mo:base/Nat";
import Hash "mo:base/Hash";
import Iter "mo:base/Iter";
import Buffer "mo:base/Buffer";
import Option "mo:base/Option";
import Types "./Types";

module {
  type RepaymentLog = Types.RepaymentLog;
  type LenderResponse = Types.LenderResponse;
  type LoanId = Types.LoanId;
  type Timestamp = Types.Timestamp;

  public class RepaymentController() {
    // Storage for repayment logs (in production, this would be part of loan data)
    private var repaymentLogs = HashMap.HashMap<Text, RepaymentLog>(0, Text.equal, Text.hash);
    private var loanRepaymentIndex = HashMap.HashMap<LoanId, [Text]>(0, Nat.equal, Hash.hash);
    private var nextRepaymentId: Nat = 0;

    // Generate unique repayment ID
    private func generateRepaymentId(loanId: LoanId, _borrower: Principal, _timestamp: Timestamp) : Text {
      // Skip any ID already in use so a lost counter can never overwrite a
      // (possibly CONFIRMED) repayment record
      nextRepaymentId += 1;
      var id = "REPAY-" # Nat.toText(loanId) # "-" # Nat.toText(nextRepaymentId);
      while (Option.isSome(repaymentLogs.get(id))) {
        nextRepaymentId += 1;
        id := "REPAY-" # Nat.toText(loanId) # "-" # Nat.toText(nextRepaymentId);
      };
      id
    };

    public func getNextId() : Nat { nextRepaymentId };

    public func setNextId(n: Nat) {
      if (n > nextRepaymentId) { nextRepaymentId := n };
    };

    // Borrower logs a repayment
    public func logRepayment(
      loanId: LoanId,
      borrower: Principal,
      amount: Nat,
      paymentMethod: Text,
      evidenceUrl: ?Text,
      evidenceHash: ?Text,
      notes: Text,
      timestamp: Timestamp
    ) : Text {
      let repaymentId = generateRepaymentId(loanId, borrower, timestamp);
      
      let log : RepaymentLog = {
        id = repaymentId;
        loanId = loanId;
        amount = amount;
        timestamp = timestamp;
        paymentMethod = paymentMethod;
        evidenceUrl = evidenceUrl;
        evidenceHash = evidenceHash;
        notes = notes;
        submittedBy = borrower;
        status = Types.REPAYMENT_STATUS_PENDING;
        lenderResponse = null;
        disputeDetails = null;
      };

      repaymentLogs.put(repaymentId, log);

      // Update loan repayment index
      let existingLogs = switch (loanRepaymentIndex.get(loanId)) {
        case (?logs) { logs };
        case null { [] };
      };
      loanRepaymentIndex.put(loanId, Array.append(existingLogs, [repaymentId]));

      repaymentId
    };

    // Lender confirms repayment
    public func confirmRepayment(
      repaymentId: Text,
      lender: Principal,
      notes: Text,
      timestamp: Timestamp
    ) : Bool {
      switch (repaymentLogs.get(repaymentId)) {
        case (?log) {
          if (not isUnsettled(log)) {
            return false; // Already processed
          };

          let response : LenderResponse = {
            respondedBy = lender;
            action = "confirm";
            timestamp = timestamp;
            notes = notes;
          };

          let updatedLog : RepaymentLog = {
            id = log.id;
            loanId = log.loanId;
            amount = log.amount;
            timestamp = log.timestamp;
            paymentMethod = log.paymentMethod;
            evidenceUrl = log.evidenceUrl;
            evidenceHash = log.evidenceHash;
            notes = log.notes;
            submittedBy = log.submittedBy;
            status = Types.REPAYMENT_STATUS_CONFIRMED;
            lenderResponse = ?response;
            disputeDetails = log.disputeDetails;
          };

          repaymentLogs.put(repaymentId, updatedLog);
          true
        };
        case null { false };
      }
    };

    // Lender rejects repayment
    public func rejectRepayment(
      repaymentId: Text,
      lender: Principal,
      notes: Text,
      timestamp: Timestamp
    ) : Bool {
      switch (repaymentLogs.get(repaymentId)) {
        case (?log) {
          if (not isUnsettled(log)) {
            return false;
          };

          let response : LenderResponse = {
            respondedBy = lender;
            action = "reject";
            timestamp = timestamp;
            notes = notes;
          };

          let updatedLog : RepaymentLog = {
            id = log.id;
            loanId = log.loanId;
            amount = log.amount;
            timestamp = log.timestamp;
            paymentMethod = log.paymentMethod;
            evidenceUrl = log.evidenceUrl;
            evidenceHash = log.evidenceHash;
            notes = log.notes;
            submittedBy = log.submittedBy;
            status = Types.REPAYMENT_STATUS_REJECTED;
            lenderResponse = ?response;
            disputeDetails = log.disputeDetails;
          };

          repaymentLogs.put(repaymentId, updatedLog);
          true
        };
        case null { false };
      }
    };

    // Mark repayment as disputed
    public func disputeRepayment(
      repaymentId: Text,
      disputeDetails: Text,
      _timestamp: Timestamp
    ) : Bool {
      switch (repaymentLogs.get(repaymentId)) {
        case (?log) {
          // Only pending repayments can be disputed; confirmed ones are final
          if (log.status != Types.REPAYMENT_STATUS_PENDING) { return false };
          let updatedLog : RepaymentLog = {
            id = log.id;
            loanId = log.loanId;
            amount = log.amount;
            timestamp = log.timestamp;
            paymentMethod = log.paymentMethod;
            evidenceUrl = log.evidenceUrl;
            evidenceHash = log.evidenceHash;
            notes = log.notes;
            submittedBy = log.submittedBy;
            status = Types.REPAYMENT_STATUS_DISPUTED;
            lenderResponse = log.lenderResponse;
            disputeDetails = ?disputeDetails;
          };

          repaymentLogs.put(repaymentId, updatedLog);
          true
        };
        case null { false };
      }
    };

    // Get repayment log by ID
    public func getRepaymentLog(repaymentId: Text) : ?RepaymentLog {
      repaymentLogs.get(repaymentId)
    };

    // Get all repayment logs for a loan
    public func getLoanRepaymentLogs(loanId: LoanId) : [RepaymentLog] {
      switch (loanRepaymentIndex.get(loanId)) {
        case (?logIds) {
          let buffer = Buffer.Buffer<RepaymentLog>(logIds.size());
          for (logId in logIds.vals()) {
            switch (repaymentLogs.get(logId)) {
              case (?log) { buffer.add(log) };
              case null {};
            };
          };
          Buffer.toArray(buffer)
        };
        case null { [] };
      }
    };

    // Get confirmed repayments total for a loan
    public func getConfirmedTotal(loanId: LoanId) : Nat {
      let logs = getLoanRepaymentLogs(loanId);
      var total: Nat = 0;
      for (log in logs.vals()) {
        if (log.status == Types.REPAYMENT_STATUS_CONFIRMED) {
          total += log.amount;
        };
      };
      total
    };

    // Logs still awaiting a final lender decision: pending, or disputed (a
    // disputed log can later be confirmed or rejected)
    func isUnsettled(log: RepaymentLog) : Bool {
      log.status == Types.REPAYMENT_STATUS_PENDING or log.status == Types.REPAYMENT_STATUS_DISPUTED
    };

    // Total amount of unsettled logs for a loan
    public func getUnsettledTotal(loanId: LoanId) : Nat {
      var total: Nat = 0;
      for (log in getLoanRepaymentLogs(loanId).vals()) {
        if (isUnsettled(log)) { total += log.amount };
      };
      total
    };

    public func getUnsettledCount(loanId: LoanId) : Nat {
      var count: Nat = 0;
      for (log in getLoanRepaymentLogs(loanId).vals()) {
        if (isUnsettled(log)) { count += 1 };
      };
      count
    };

    public func getLogCount(loanId: LoanId) : Nat {
      switch (loanRepaymentIndex.get(loanId)) {
        case (?ids) { ids.size() };
        case null { 0 };
      }
    };

    // Export data for stable storage
    public func exportLogs() : [(Text, RepaymentLog)] {
      Iter.toArray(repaymentLogs.entries())
    };

    // Import data from stable storage
    public func importLogs(logs: [(Text, RepaymentLog)]) {
      for ((id, log) in logs.vals()) {
        repaymentLogs.put(id, log);
        
        // Rebuild index
        let existingLogs = switch (loanRepaymentIndex.get(log.loanId)) {
          case (?existing) { existing };
          case null { [] };
        };
        loanRepaymentIndex.put(log.loanId, Array.append(existingLogs, [id]));
      };
    };
  };
}
