// lib/RateLimiter.mo - Rate limiting module (simplified fixed-window algorithm)
// 
// KNOWN LIMITATION: This uses a fixed-window algorithm which has a timing vulnerability.
// An attacker can make maxRequests at the end of one window and maxRequests at the 
// start of the next window, effectively bypassing the limit briefly.
// 
// For production financial applications, implement a proper sliding window algorithm
// or token bucket algorithm with more sophisticated tracking.
//
import Time "mo:base/Time";
import Principal "mo:base/Principal";
import HashMap "mo:base/HashMap";
import Hash "mo:base/Hash";
import Nat "mo:base/Nat";
import Int "mo:base/Int";
import Text "mo:base/Text";
import Buffer "mo:base/Buffer";

module {
  type Timestamp = Int;
  type UserId = Principal;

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

  // Request log entry (using Buffer for simplicity)
  type RequestLog = {
    lastRequest : Timestamp;
    count : Nat;
  };

  public class RateLimiter() {
    // Store request logs per user per action
    let requestLogs = HashMap.HashMap<Text, RequestLog>(10, Text.equal, Text.hash);

    // Generate key for user + action
    func makeKey(principal : Principal, action : Text) : Text {
      Principal.toText(principal) # ":" # action
    };

    // Check and record request (simplified sliding window)
    public func checkLimit(principal : Principal, action : Text, config : RateLimitConfig, now : Timestamp) : Bool {
      let key = makeKey(principal, action);
      
      switch (requestLogs.get(key)) {
        case null {
          // First request from this user for this action
          let log : RequestLog = {
            lastRequest = now;
            count = 1;
          };
          requestLogs.put(key, log);
          true
        };
        case (?log) {
          let windowStart = now - config.windowNanos;
          
          // If last request was outside window, reset counter
          if (log.lastRequest < windowStart) {
            let newLog : RequestLog = {
              lastRequest = now;
              count = 1;
            };
            requestLogs.put(key, newLog);
            true
          } else {
            // Within window, check if under limit
            if (log.count < config.maxRequests) {
              let newLog : RequestLog = {
                lastRequest = now;
                count = log.count + 1;
              };
              requestLogs.put(key, newLog);
              true
            } else {
              false // Rate limit exceeded
            }
          };
        };
      };
    };

    // Get remaining requests in current window
    public func getRemainingRequests(principal : Principal, action : Text, config : RateLimitConfig, now : Timestamp) : Nat {
      let key = makeKey(principal, action);
      
      switch (requestLogs.get(key)) {
        case null {
          config.maxRequests
        };
        case (?log) {
          let windowStart = now - config.windowNanos;
          
          // If last request was outside window, full quota available
          if (log.lastRequest < windowStart) {
            config.maxRequests
          } else {
            // Within window
            if (log.count >= config.maxRequests) {
              0
            } else {
              config.maxRequests - log.count
            }
          }
        };
      };
    };
  };
}
