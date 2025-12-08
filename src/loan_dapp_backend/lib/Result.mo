// lib/Result.mo - Result type for better error handling
module {
  // Result type for error handling
  public type Result<Ok, Err> = {
    #ok : Ok;
    #err : Err;
  };

  // Helper functions
  public func ok<Ok, Err>(value : Ok) : Result<Ok, Err> {
    #ok(value)
  };

  public func err<Ok, Err>(error : Err) : Result<Ok, Err> {
    #err(error)
  };

  public func isOk<Ok, Err>(result : Result<Ok, Err>) : Bool {
    switch (result) {
      case (#ok(_)) { true };
      case (#err(_)) { false };
    };
  };

  public func isErr<Ok, Err>(result : Result<Ok, Err>) : Bool {
    switch (result) {
      case (#ok(_)) { false };
      case (#err(_)) { true };
    };
  };
}
