// src/loan_dapp_frontend/src/config/constants.js
/**
 * Application-wide constants
 */

// Loan statuses
export const LOAN_STATUS = {
  PENDING: 'PENDING',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  FUNDED: 'FUNDED',
  ACTIVE: 'ACTIVE',
  OVERDUE: 'OVERDUE',
  COMPLETED: 'COMPLETED',
  DEFAULTED: 'DEFAULTED',
  DISPUTE: 'DISPUTE',
};

// Risk levels
export const RISK_LEVEL = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
};

// Collateral types
export const COLLATERAL_TYPE = {
  NONE: 'NONE',
  CRYPTO: 'CRYPTO',
  ASSET: 'ASSET',
};

// Event types
export const EVENT_TYPE = {
  CREATED: 'CREATED',
  SIGNED: 'SIGNED',
  ACTIVATED: 'ACTIVATED',
  FUNDED: 'FUNDED',
  REPAYMENT: 'REPAYMENT',
  DISPUTE: 'DISPUTE',
};

// UI Constants
export const UI_CONSTANTS = {
  DEFAULT_CREDIT_SCORE: 500,
  MAX_CREDIT_SCORE: 1000,
  MIN_CREDIT_SCORE: 0,
  DEFAULT_INTEREST_RATE: 10,
  MIN_LOAN_AMOUNT: 1000,
  MAX_LOAN_AMOUNT: 1000000,
  DEFAULT_LOAN_DURATION_DAYS: 30,
};

// API Response messages
export const API_MESSAGES = {
  SUCCESS: {
    LOAN_CREATED: 'Loan request created successfully',
    LOAN_FUNDED: 'Loan funded successfully',
    LOAN_SIGNED: 'Loan signed successfully',
    REPAYMENT_LOGGED: 'Repayment logged successfully',
  },
  ERROR: {
    GENERIC: 'An error occurred. Please try again.',
    NOT_AUTHENTICATED: 'Please sign in to continue',
    LOAN_NOT_FOUND: 'Loan not found',
    UNAUTHORIZED: 'You are not authorized to perform this action',
  },
};

// Validation Constants
export const VALIDATION = {
  PHONE_LENGTH: 11,
  PHONE_PREFIX: '09',
  MIN_NAME_LENGTH: 3,
  MIN_LOAN_AMOUNT: 1,
  MAX_INTEREST_RATE: 100,
  MIN_DURATION_DAYS: 1,
  MAX_DURATION_DAYS: 365,
  TOTP_CODE_LENGTH: 6,
  MAX_FILE_SIZE_MB: 10,
};

// Credit Score Adjustments
export const CREDIT_ADJUSTMENTS = {
  INCOMPLETE_PENALTY: -30,
  OVERDUE_PENALTY: -50,
  DEFAULT_PENALTY: -100,
  LATE_PAYMENT_PENALTY: -20,
  REJECTION_PENALTY: -10,
  ON_TIME_BONUS: 5,
  COMPLETION_BONUS: 50,
  IDENTITY_VERIFIED_BONUS: 100,
  EMPLOYMENT_VERIFIED_BONUS: 100,
  INCOME_VERIFIED_BONUS: 100,
};

// Route paths
export const ROUTES = {
  HOME: '/',
  BORROW: '/borrow',
  LEND: '/lend',
  MY_LOANS: '/my-loans',
  LOAN_DETAIL: '/loan',
};

// Authentication configuration
export const AUTH = {
  // When true, require Internet Identity even on localhost.
  // This re-enables the login screen and real auth flows during local testing.
  FORCE_II_ON_LOCAL: true,
};

export default {
  LOAN_STATUS,
  RISK_LEVEL,
  COLLATERAL_TYPE,
  EVENT_TYPE,
  UI_CONSTANTS,
  API_MESSAGES,
  ROUTES,
  AUTH,
};
