// src/loan_dapp_frontend/src/services/loanService.js
/**
 * Loan Service - handles all loan-related API calls
 */
import { getActor } from './actor';
import { generateEventHash } from '../utils/hash';

export const loanService = {
  /**
   * Create a new loan request
   */
  async createLoanRequest(loanData) {
    const actor = await getActor();
    const { amount, interestRate, duration, purpose, collateralType, collateralAmount, targetLender } = loanData;
    
    return await actor.createLoanRequest(
      BigInt(amount),
      BigInt(interestRate),
      BigInt(duration),
      purpose,
      collateralType,
      BigInt(collateralAmount),
      targetLender
    );
  },

  /**
   * Fund a loan (lender action)
   */
  async fundLoan(loanId) {
    const actor = await getActor();
    return await actor.fundLoan(BigInt(loanId));
  },

  /**
   * Sign a loan agreement
   */
  async signLoan(loanId, signatureText) {
    const actor = await getActor();
    const sigHash = await generateEventHash({
      action: 'SIGN',
      loanId,
      text: signatureText,
      timestamp: Date.now(),
    });
    
    return await actor.signLoan(BigInt(loanId), signatureText, sigHash);
  },

  /**
   * Log a repayment
   */
  async logRepayment(loanId, amount, note) {
    const actor = await getActor();
    const eventHash = await generateEventHash({
      action: 'REPAYMENT',
      loanId,
      amount,
      note,
      timestamp: Date.now(),
    });
    
    return await actor.repayLoan(BigInt(loanId), BigInt(amount), note, eventHash);
  },

  /**
   * Add a generic event
   */
  async addEvent(loanId, kind, payload) {
    const actor = await getActor();
    const eventHash = await generateEventHash({
      action: kind,
      loanId,
      payload,
      timestamp: Date.now(),
    });
    
    return await actor.addEvent(BigInt(loanId), kind, payload, eventHash);
  },

  /**
   * Get a single loan by ID
   */
  async getLoan(loanId) {
    const actor = await getActor();
    const result = await actor.getLoan(BigInt(loanId));
    return result.length > 0 ? result[0] : null;
  },

  /**
   * List all loans for a principal
   */
  async listLoansFor(principal) {
    const actor = await getActor();
    return await actor.listLoansFor(principal);
  },

  /**
   * Verify an event hash
   */
  async verifyEventHash(loanId, eventId, expectedHash) {
    const actor = await getActor();
    return await actor.verifyEventHash(BigInt(loanId), BigInt(eventId), expectedHash);
  },

  /**
   * Get smart contract actions for a loan
   */
  async getContractActions(loanId) {
    const actor = await getActor();
    return await actor.getContractActions(BigInt(loanId));
  },

  /**
   * Get collateral status
   */
  async getCollateralStatus(loanId) {
    const actor = await getActor();
    const result = await actor.getCollateralStatus(BigInt(loanId));
    return result.length > 0 ? result[0] : null;
  },

  /**
   * Get repayment schedule
   */
  async getRepaymentSchedule(loanId) {
    const actor = await getActor();
    const result = await actor.getRepaymentSchedule(BigInt(loanId));
    return result.length > 0 ? result[0] : null;
  },
};

export default loanService;
