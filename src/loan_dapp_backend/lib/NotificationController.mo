// lib/NotificationController.mo - Manages notifications
import HashMap "mo:base/HashMap";
import Array "mo:base/Array";
import Text "mo:base/Text";
import Principal "mo:base/Principal";
import Nat "mo:base/Nat";
import Buffer "mo:base/Buffer";
import Iter "mo:base/Iter";
import Option "mo:base/Option";
import Types "./Types";

module {
  type Notification = Types.Notification;
  type LoanId = Types.LoanId;
  type Timestamp = Types.Timestamp;

  public class NotificationController() {
    private var notifications = HashMap.HashMap<Text, Notification>(0, Text.equal, Text.hash);
    private var userNotifIndex = HashMap.HashMap<Principal, [Text]>(0, Principal.equal, Principal.hash);
    private var nextNotifId: Nat = 0;

    // Generate notification ID
    private func generateNotifId() : Text {
      // Skip any ID already in use so a lost counter can never overwrite a notification
      var id = "NOTIF-" # Nat.toText(nextNotifId);
      nextNotifId += 1;
      while (Option.isSome(notifications.get(id))) {
        id := "NOTIF-" # Nat.toText(nextNotifId);
        nextNotifId += 1;
      };
      id
    };

    public func getNextId() : Nat { nextNotifId };

    public func setNextId(n: Nat) {
      if (n > nextNotifId) { nextNotifId := n };
    };

    // Create a notification
    public func createNotification(
      userId: Principal,
      category: Text,
      type_: Text,
      title: Text,
      message: Text,
      relatedLoanId: ?LoanId,
      relatedRepaymentId: ?Text,
      actionUrl: ?Text,
      timestamp: Timestamp
    ) : Text {
      let notifId = generateNotifId();

      let notif : Notification = {
        id = notifId;
        userId = userId;
        category = category;
        type_ = type_;
        title = title;
        message = message;
        relatedLoanId = relatedLoanId;
        relatedRepaymentId = relatedRepaymentId;
        isRead = false;
        createdAt = timestamp;
        actionUrl = actionUrl;
      };

      notifications.put(notifId, notif);

      // Update user index
      let existingNotifs = switch (userNotifIndex.get(userId)) {
        case (?notifs) { notifs };
        case null { [] };
      };
      userNotifIndex.put(userId, Array.append(existingNotifs, [notifId]));

      notifId
    };

    // Mark notification as read
    public func markAsRead(notifId: Text, caller: Principal) : Bool {
      switch (notifications.get(notifId)) {
        case (?notif) {
          if (not Principal.equal(notif.userId, caller)) { return false };
          let updated : Notification = {
            id = notif.id;
            userId = notif.userId;
            category = notif.category;
            type_ = notif.type_;
            title = notif.title;
            message = notif.message;
            relatedLoanId = notif.relatedLoanId;
            relatedRepaymentId = notif.relatedRepaymentId;
            isRead = true;
            createdAt = notif.createdAt;
            actionUrl = notif.actionUrl;
          };
          notifications.put(notifId, updated);
          true
        };
        case null { false };
      }
    };

    // Get user's notifications
    public func getUserNotifications(userId: Principal) : [Notification] {
      switch (userNotifIndex.get(userId)) {
        case (?notifIds) {
          let buffer = Buffer.Buffer<Notification>(notifIds.size());
          for (notifId in notifIds.vals()) {
            switch (notifications.get(notifId)) {
              case (?notif) { buffer.add(notif) };
              case null {};
            };
          };
          Buffer.toArray(buffer)
        };
        case null { [] };
      }
    };

    // Get unread count
    public func getUnreadCount(userId: Principal) : Nat {
      let userNotifs = getUserNotifications(userId);
      var count: Nat = 0;
      for (notif in userNotifs.vals()) {
        if (not notif.isRead) {
          count += 1;
        };
      };
      count
    };

    // Mark all as read for user
    public func markAllAsRead(userId: Principal) : Bool {
      switch (userNotifIndex.get(userId)) {
        case (?notifIds) {
          for (notifId in notifIds.vals()) {
            ignore markAsRead(notifId, userId);
          };
          true
        };
        case null { false };
      }
    };

    // Helper: Create borrower notification - Payment due today
    public func notifyPaymentDueToday(userId: Principal, loanId: LoanId, amount: Nat, timestamp: Timestamp) : Text {
      createNotification(
        userId,
        Types.NOTIF_CATEGORY_BORROWER,
        Types.NOTIF_PAYMENT_DUE_TODAY,
        "💸 Payment Due Today",
        "Your loan payment of " # Nat.toText(amount) # " is due today!",
        ?loanId,
        null,
        ?("/loan/" # Nat.toText(loanId)),
        timestamp
      )
    };

    // Helper: Create lender notification - Repayment submitted
    public func notifyRepaymentSubmitted(userId: Principal, loanId: LoanId, repaymentId: Text, amount: Nat, timestamp: Timestamp) : Text {
      createNotification(
        userId,
        Types.NOTIF_CATEGORY_LENDER,
        Types.NOTIF_REPAYMENT_SUBMITTED,
        "📝 Repayment Submitted",
        "Borrower submitted a repayment of " # Nat.toText(amount) # ". Please review and confirm.",
        ?loanId,
        ?repaymentId,
        ?("/loan/" # Nat.toText(loanId)),
        timestamp
      )
    };

    // Helper: Create borrower notification - Repayment confirmed
    public func notifyRepaymentConfirmed(userId: Principal, loanId: LoanId, repaymentId: Text, amount: Nat, timestamp: Timestamp) : Text {
      createNotification(
        userId,
        Types.NOTIF_CATEGORY_BORROWER,
        Types.NOTIF_REPAYMENT_CONFIRMED,
        "✅ Repayment Confirmed",
        "Lender confirmed your repayment of " # Nat.toText(amount) # "!",
        ?loanId,
        ?repaymentId,
        ?("/loan/" # Nat.toText(loanId)),
        timestamp
      )
    };

    // Helper: Create borrower notification - Loan funded
    public func notifyLoanFunded(userId: Principal, loanId: LoanId, amount: Nat, timestamp: Timestamp) : Text {
      createNotification(
        userId,
        Types.NOTIF_CATEGORY_BORROWER,
        Types.NOTIF_LOAN_FUNDED,
        "Loan Funded!",
        "Your loan request for " # Nat.toText(amount) # " has been funded!",
        ?loanId,
        null,
        ?("/loan/" # Nat.toText(loanId)),
        timestamp
      )
    };

    // Helper: Create system notification - Badge earned
    public func notifyBadgeEarned(userId: Principal, badgeName: Text, timestamp: Timestamp) : Text {
      createNotification(
        userId,
        Types.NOTIF_CATEGORY_SYSTEM,
        Types.NOTIF_BADGE_EARNED,
        "🏆 New Badge Earned!",
        "You've earned the '" # badgeName # "' badge!",
        null,
        null,
        ?("/profile"),
        timestamp
      )
    };

    // Export data
    public func exportNotifications() : [(Text, Notification)] {
      Iter.toArray(notifications.entries())
    };

    // Import data
    public func importNotifications(notifs: [(Text, Notification)]) {
      for ((id, notif) in notifs.vals()) {
        notifications.put(id, notif);
        
        // Rebuild index
        let existingNotifs = switch (userNotifIndex.get(notif.userId)) {
          case (?existing) { existing };
          case null { [] };
        };
        userNotifIndex.put(notif.userId, Array.append(existingNotifs, [id]));
      };
    };
  };
}
