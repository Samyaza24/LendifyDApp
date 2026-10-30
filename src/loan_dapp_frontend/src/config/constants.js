// src/loan_dapp_frontend/src/config/constants.js
/**
 * Application-wide constants
 */

// Loan statuses
export const LOAN_STATUS = {
  PENDING: 'PENDING',
  CANCELLED: 'CANCELLED', // withdrawn by the borrower
  REJECTED: 'REJECTED', // declined by the lender
  FUNDED: 'FUNDED', // accepted, waiting for both signatures
  ACTIVE: 'ACTIVE',
  INCOMPLETE: 'INCOMPLETE', // past due, still accepting payments
  OVERDUE: 'OVERDUE', // legacy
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
  PROPERTY: 'PROPERTY',
  VEHICLE: 'VEHICLE',
  JEWELRY: 'JEWELRY',
  ELECTRONICS: 'ELECTRONICS',
  BUSINESS_ASSET: 'BUSINESS_ASSET',
  CRYPTO: 'CRYPTO',
  OTHER: 'OTHER',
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
  MIN_LOAN_AMOUNT: 100, // the canister's own bounds; the borrower's personal limit is shown in the form
  MAX_LOAN_AMOUNT: 10000000,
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
  MIN_LOAN_AMOUNT: 100,
  MAX_INTEREST_RATE: 100,
  MIN_DURATION_DAYS: 1,
  MAX_DURATION_DAYS: 3650,
  MAX_FILE_SIZE_MB: 10,
};

// Credit Score Adjustments
export const CREDIT_ADJUSTMENTS = {
  INCOMPLETE_PENALTY: -30, // when an active loan passes its due date
  DEFAULT_PENALTY: -100,
  ON_TIME_BONUS: 10, // per payment submitted before the due date
  COMPLETION_BONUS: 50,
};

// Route paths
export const ROUTES = {
  HOME: '/',
  BORROW: '/borrow',
  LEND: '/lend',
  MY_LOANS: '/my-loans',
  LOAN_DETAIL: '/loan',
};

export default {
  LOAN_STATUS,
  RISK_LEVEL,
  COLLATERAL_TYPE,
  EVENT_TYPE,
  UI_CONSTANTS,
  API_MESSAGES,
  ROUTES,
};
