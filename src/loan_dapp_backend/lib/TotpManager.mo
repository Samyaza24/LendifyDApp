// lib/TotpManager.mo - Backend TOTP secret generation
// NOTE: Full TOTP verification (HMAC-SHA1) is complex in Motoko
// This module generates secure secrets on the backend
// Verification happens client-side with backend-stored secret for validation

import Nat "mo:base/Nat";
import Nat8 "mo:base/Nat8";
import Text "mo:base/Text";
import Blob "mo:base/Blob";
import Buffer "mo:base/Buffer";

module {
  // Generate cryptographically random Base32 secret (32 characters)
  // Uses Random.blob for entropy
  public func generateTotpSecret(entropy: Blob) : Text {
    let alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bytes = Blob.toArray(entropy);
    let result = Buffer.Buffer<Char>(32);
    
    var i = 0;
    while (i < 32 and i < bytes.size()) {
      let idx = Nat8.toNat(bytes[i]) % 32;
      let char = Text.toIter(alphabet);
      var j = 0;
      var selectedChar = ' ';
      for (c in char) {
        if (j == idx) { selectedChar := c };
        j += 1;
      };
      result.add(selectedChar);
      i += 1;
    };
    
    Text.fromIter(result.vals())
  };
  
  // Generate backup codes (8 random 8-digit codes)
  public func generateBackupCodes(entropy: Blob) : [Text] {
    let bytes = Blob.toArray(entropy);
    let codes = Buffer.Buffer<Text>(8);
    
    var i = 0;
    while (i < 8 and (i * 4 + 3) < bytes.size()) {
      // Combine 4 bytes to create 8-digit code
      let code = (Nat8.toNat(bytes[i * 4]) * 1_000_000 +
                  Nat8.toNat(bytes[i * 4 + 1]) * 10_000 +
                  Nat8.toNat(bytes[i * 4 + 2]) * 100 +
                  Nat8.toNat(bytes[i * 4 + 3])) % 100_000_000;
      
      // Format as 8-digit string with leading zeros
      let codeText = Nat.toText(code);
      let padding = 8 - Text.size(codeText);
      var formatted = "";
      var j = 0;
      while (j < padding) {
        formatted #= "0";
        j += 1;
      };
      formatted #= codeText;
      
      codes.add(formatted);
      i += 1;
    };
    
    Buffer.toArray(codes)
  };
}
