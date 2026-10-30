// lib/Validation.mo - Input validation module
import Nat "mo:base/Nat";
import Text "mo:base/Text";
import Int "mo:base/Int";

module {
  // Validation error messages
  public type ValidationError = Text;

  // Loan validation limits
  public let MIN_LOAN_AMOUNT : Nat = 100;
  public let MAX_LOAN_AMOUNT : Nat = 10_000_000; // 10 million
  public let MIN_INTEREST_RATE : Nat = 0; // 0%
  public let MAX_INTEREST_RATE : Nat = 10000; // 100% (in basis points: 10000 BP = 100%)
  public let MIN_DURATION : Nat = 1; // 1 day
  public let MAX_DURATION : Nat = 3650; // 10 years
  public let MAX_PURPOSE_LENGTH : Nat = 500;
  public let MAX_COLLATERAL_TYPE_LENGTH : Nat = 100;
  public let MAX_NAME_LENGTH : Nat = 100;
  public let MAX_EMAIL_LENGTH : Nat = 255;
  public let MIN_PHONE_LENGTH : Nat = 10;
  public let MAX_PHONE_LENGTH : Nat = 20;

  // Validate loan amount
  public func validateAmount(amount : Nat) : ?ValidationError {
    if (amount < MIN_LOAN_AMOUNT) {
      return ?("Loan amount must be at least " # Nat.toText(MIN_LOAN_AMOUNT));
    };
    if (amount > MAX_LOAN_AMOUNT) {
      return ?("Loan amount cannot exceed " # Nat.toText(MAX_LOAN_AMOUNT));
    };
    null
  };

  // Validate interest rate
  public func validateInterestRate(rate : Nat) : ?ValidationError {
    if (rate < MIN_INTEREST_RATE) {
      return ?("Interest rate cannot be negative");
    };
    if (rate > MAX_INTEREST_RATE) {
      return ?("Interest rate cannot exceed 100% (10000 basis points)");
    };
    null
  };

  // Validate loan duration
  public func validateDuration(duration : Nat) : ?ValidationError {
    if (duration < MIN_DURATION) {
      return ?("Loan duration must be at least " # Nat.toText(MIN_DURATION) # " day");
    };
    if (duration > MAX_DURATION) {
      return ?("Loan duration cannot exceed " # Nat.toText(MAX_DURATION) # " days");
    };
    null
  };

  // Validate purpose text (allow empty for privacy)
  public func validatePurpose(purpose : Text) : ?ValidationError {
    // Allow empty purpose for privacy reasons
    if (Text.size(purpose) > MAX_PURPOSE_LENGTH) {
      return ?("Purpose cannot exceed " # Nat.toText(MAX_PURPOSE_LENGTH) # " characters");
    };
    null
  };

  // Validate collateral type
  public func validateCollateralType(collateralType : Text) : ?ValidationError {
    if (Text.size(collateralType) > MAX_COLLATERAL_TYPE_LENGTH) {
      return ?("Collateral type cannot exceed " # Nat.toText(MAX_COLLATERAL_TYPE_LENGTH) # " characters");
    };
    null
  };

  // Collateral categories the UI offers. "NONE" means unsecured.
  public let COLLATERAL_TYPES : [Text] = [
    "NONE", "PROPERTY", "VEHICLE", "JEWELRY", "ELECTRONICS", "BUSINESS_ASSET", "CRYPTO", "OTHER"
  ];

  // Type must be a known category; unsecured loans carry no collateral value and
  // secured loans must declare one (otherwise "unverified users must pledge
  // collateral" could be satisfied with a made-up type and amount 0).
  public func validateCollateral(collateralType : Text, amount : Nat) : ?ValidationError {
    var known = false;
    for (t in COLLATERAL_TYPES.vals()) {
      if (t == collateralType) { known := true };
    };
    if (not known) { return ?("Unknown collateral type") };
    if (collateralType == "NONE" and amount != 0) {
      return ?("Unsecured loans cannot declare a collateral amount");
    };
    if (collateralType != "NONE" and amount == 0) {
      return ?("Collateral amount must be greater than 0");
    };
    null
  };

  // Validate collateral amount
  public func validateCollateralAmount(amount : Nat) : ?ValidationError {
    // Collateral amount can be 0 (no collateral), but if provided should be reasonable
    if (amount > MAX_LOAN_AMOUNT * 10) {
      return ?("Collateral amount is unreasonably high");
    };
    null
  };

  // Validate name
  public func validateName(name : Text) : ?ValidationError {
    if (Text.size(name) == 0) {
      return ?("Name cannot be empty");
    };
    if (Text.size(name) > MAX_NAME_LENGTH) {
      return ?("Name cannot exceed " # Nat.toText(MAX_NAME_LENGTH) # " characters");
    };
    null
  };

  // Validate email
  public func validateEmail(email : Text) : ?ValidationError {
    if (Text.size(email) == 0) {
      return ?("Email cannot be empty");
    };
    if (Text.size(email) > MAX_EMAIL_LENGTH) {
      return ?("Email cannot exceed " # Nat.toText(MAX_EMAIL_LENGTH) # " characters");
    };
    // Basic format check: exactly one '@' with text on both sides, no whitespace
    var atCount : Nat = 0;
    var localLen : Nat = 0;
    var domainLen : Nat = 0;
    for (c in Text.toIter(email)) {
      if (c == ' ' or c == '\n' or c == '\r' or c == '\t') {
        return ?("Email cannot contain whitespace");
      };
      if (c == '@') {
        atCount += 1;
      } else if (atCount == 0) {
        localLen += 1;
      } else {
        domainLen += 1;
      };
    };
    if (atCount != 1 or localLen == 0 or domainLen == 0) {
      return ?("Email must look like name@example.com");
    };
    null
  };

  // Validate phone number
  public func validatePhoneNumber(phone : Text) : ?ValidationError {
    let phoneLen = Text.size(phone);
    if (phoneLen > 0 and phoneLen < MIN_PHONE_LENGTH) {
      return ?("Phone number must be at least " # Nat.toText(MIN_PHONE_LENGTH) # " characters");
    };
    if (phoneLen > MAX_PHONE_LENGTH) {
      return ?("Phone number cannot exceed " # Nat.toText(MAX_PHONE_LENGTH) # " characters");
    };
    null
  };

  // Validate monthly income
  public func validateMonthlyIncome(income : Nat) : ?ValidationError {
    if (income > 100_000_000) { // 100 million
      return ?("Monthly income value is unreasonably high");
    };
    null
  };

  // Validate repayment amount
  public func validateRepaymentAmount(amount : Nat, loanAmount : Nat) : ?ValidationError {
    if (amount == 0) {
      return ?("Repayment amount must be greater than 0");
    };
    // Allow overpayment (includes interest), but cap at 10x the loan amount for sanity
    if (amount > loanAmount * 10) {
      return ?("Repayment amount is unreasonably high");
    };
    null
  };

  // Generic text limits for free-form fields (bounds stored state per call)
  public let MAX_SHORT_TEXT : Nat = 200;   // methods, kinds, hashes, employment, bank
  public let MAX_LONG_TEXT : Nat = 2_000;  // notes, reasons, payloads, signatures
  public let MAX_URL_LENGTH : Nat = 2_048;

  // Caps on state a single loan / user can accumulate
  public let MAX_EVENTS_PER_LOAN : Nat = 200;
  public let MAX_REPAYMENT_LOGS_PER_LOAN : Nat = 100;
  public let MAX_UNSETTLED_LOGS_PER_LOAN : Nat = 10; // pending or disputed
  public let MAX_OPEN_REQUESTS_PER_BORROWER : Nat = 10;
  public let MAX_NOTIFICATIONS_PER_USER : Nat = 200;

  // Reject text longer than max (size is in characters)
  public func checkTextLength(label_ : Text, value : Text, max : Nat) : ?ValidationError {
    if (Text.size(value) > max) {
      return ?(label_ # " cannot exceed " # Nat.toText(max) # " characters");
    };
    null
  };

  // Optional evidence URL: http(s) only, bounded length, no whitespace
  public func validateEvidenceUrl(url : Text) : ?ValidationError {
    if (Text.size(url) > MAX_URL_LENGTH) {
      return ?("Evidence URL cannot exceed " # Nat.toText(MAX_URL_LENGTH) # " characters");
    };
    if (not (Text.startsWith(url, #text "https://") or Text.startsWith(url, #text "http://"))) {
      return ?("Evidence URL must start with http:// or https://");
    };
    for (c in Text.toIter(url)) {
      if (c == ' ' or c == '\n' or c == '\r' or c == '\t') {
        return ?("Evidence URL cannot contain whitespace");
      };
    };
    null
  };

  // Comprehensive loan validation
  public func validateLoanRequest(
    amount : Nat,
    interestRate : Nat,
    duration : Nat,
    purpose : Text,
    collateralType : Text,
    collateralAmount : Nat
  ) : ?ValidationError {
    // Validate each field in sequence
    switch (validateAmount(amount)) {
      case (?err) { return ?err };
      case null {};
    };
    switch (validateInterestRate(interestRate)) {
      case (?err) { return ?err };
      case null {};
    };
    switch (validateDuration(duration)) {
      case (?err) { return ?err };
      case null {};
    };
    switch (validatePurpose(purpose)) {
      case (?err) { return ?err };
      case null {};
    };
    switch (validateCollateralType(collateralType)) {
      case (?err) { return ?err };
      case null {};
    };
    switch (validateCollateralAmount(collateralAmount)) {
      case (?err) { return ?err };
      case null {};
    };
    switch (validateCollateral(collateralType, collateralAmount)) {
      case (?err) { return ?err };
      case null {};
    };
    null // All validations passed
  };

  // Check for integer overflow in duration calculations
  public func checkDurationOverflow(duration : Nat) : Bool {
    let nanosPerDay : Int = 86_400_000_000_000;
    let durationInt : Int = duration;
    let maxSafeInt : Int = 9_223_372_036_854_775_807; // Int max
    // Check if multiplication would overflow
    durationInt * nanosPerDay <= maxSafeInt
  };
}
