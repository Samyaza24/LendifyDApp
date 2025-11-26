// config/testConfig.js - Test configuration for development

export const TEST_MODE = {
  enabled: true, // Set to false in production
  mockPrincipals: {
    lender1: "2vxsx-fae", // Use real principal from dfx identity
    lender2: "rrkah-fqaaa-aaaaa-aaaaq-cai",
    borrower: "ryjl3-tyaaa-aaaaa-aaaba-cai"
  },
  
  // Allow same user to be borrower and lender
  allowSelfFunding: true,
  
  // Skip validation for testing
  skipLenderValidation: false,
  
  // Pre-fill forms for quick testing
  autoFillForms: true,
  
  defaultLoanData: {
    amount: "50000", // ₱500.00
    interestRate: "5.0",
    duration: "30",
    purpose: "Test loan for development",
    collateralType: "PROPERTY",
    collateralAmount: "100000",
    phoneNumber: "+63 912 345 6789",
    employmentStatus: "Employed",
    monthlyIncome: "30000",
    bankAccount: "BDO-1234567890"
  }
};

// Get a test lender principal for quick testing
export function getTestLenderPrincipal() {
  return TEST_MODE.mockPrincipals.lender1;
}

// Check if self-funding is allowed
export function canSelfFund() {
  return TEST_MODE.enabled && TEST_MODE.allowSelfFunding;
}
