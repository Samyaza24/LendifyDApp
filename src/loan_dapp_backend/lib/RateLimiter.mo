// lib/RateLimiter.mo - Rate limiting module (fixed-window counter)
//
// Each (principal, action) key gets a window that starts at its first request.
// Requests inside the window increment the counter until maxRequests; once the
// window has elapsed the counter resets. Rejected requests never extend a window.
//
// KNOWN LIMITATION: a fixed window allows up to 2x maxRequests across a window
// boundary. Acceptable for the current limits; use a token bucket if tighter
// guarantees are needed.
import Principal "mo:base/Principal";
import HashMap "mo:base/HashMap";
import Text "mo:base/Text";
import Iter "mo:base/Iter";
import Buffer "mo:base/Buffer";

module {
  type Timestamp = Int;

  // Rate limit configuration
  public type RateLimitConfig = {
    maxRequests : Nat;
    windowNanos : Int; // Time window in nanoseconds
  };

  // Default rate limits
  public let LOAN_CREATION_LIMIT : RateLimitConfig = {
    maxRequests = 10; // 10 loans per hour
    windowNanos = 3_600_000_000_000; // 1 hour
  };

  public let ACCOUNT_CREATION_LIMIT : RateLimitConfig = {
    maxRequests = 5; // 5 accounts per hour (shouldn't need more)
    windowNanos = 3_600_000_000_000;
  };

  public let REPAYMENT_SUBMISSION_LIMIT : RateLimitConfig = {
    maxRequests = 50; // 50 repayments per hour
    windowNanos = 3_600_000_000_000;
  };

  // Generic limit for state-changing calls on existing loans (events, signatures, funding)
  public let ACTION_LIMIT : RateLimitConfig = {
    maxRequests = 60; // 60 actions per hour
    windowNanos = 3_600_000_000_000;
  };

  // Per-key window state. Public so it can be held in stable memory.
  public type RequestLog = {
    windowStart : Timestamp;
    count : Nat;
  };

  // Entries older than this are dropped when the table grows large
  let MAX_WINDOW_NANOS : Int = 86_400_000_000_000; // 24 hours
  let EVICT_THRESHOLD : Nat = 5_000;

  public class RateLimiter() {
    let requestLogs = HashMap.HashMap<Text, RequestLog>(10, Text.equal, Text.hash);

    func makeKey(principal : Principal, action : Text) : Text {
      Principal.toText(principal) # ":" # action
    };

    // Remove expired entries so the table cannot grow without bound
    func evictExpired(now : Timestamp) {
      let expired = Buffer.Buffer<Text>(0);
      for ((key, log) in requestLogs.entries()) {
        if (now - log.windowStart >= MAX_WINDOW_NANOS) { expired.add(key) };
      };
      for (key in expired.vals()) { requestLogs.delete(key) };
    };

    // Check and record a request. Returns false when the limit is exceeded.
    public func checkLimit(principal : Principal, action : Text, config : RateLimitConfig, now : Timestamp) : Bool {
      if (requestLogs.size() > EVICT_THRESHOLD) { evictExpired(now) };

      let key = makeKey(principal, action);
      switch (requestLogs.get(key)) {
        case null {
          requestLogs.put(key, { windowStart = now; count = 1 });
          true
        };
        case (?log) {
          if (now - log.windowStart >= config.windowNanos) {
            // Window elapsed: start a new one
            requestLogs.put(key, { windowStart = now; count = 1 });
            true
          } else if (log.count < config.maxRequests) {
            requestLogs.put(key, { windowStart = log.windowStart; count = log.count + 1 });
            true
          } else {
            false
          }
        };
      };
    };

    // Get remaining requests in current window
    public func getRemainingRequests(principal : Principal, action : Text, config : RateLimitConfig, now : Timestamp) : Nat {
      switch (requestLogs.get(makeKey(principal, action))) {
        case null { config.maxRequests };
        case (?log) {
          if (now - log.windowStart >= config.windowNanos or log.count >= config.maxRequests) {
            if (now - log.windowStart >= config.windowNanos) { config.maxRequests } else { 0 }
          } else {
            config.maxRequests - log.count
          }
        };
      };
    };

    // Stable-storage helpers so limits survive canister upgrades
    public func exportLogs() : [(Text, RequestLog)] {
      Iter.toArray(requestLogs.entries())
    };

    public func importLogs(logs : [(Text, RequestLog)]) {
      for ((key, log) in logs.vals()) { requestLogs.put(key, log) };
    };
  };
}
