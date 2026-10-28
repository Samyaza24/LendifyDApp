// src/loan_dapp_frontend/src/services/userService.js
/**
 * User Service - handles all user-related API calls
 */
import { getActor } from './actor';

export const userService = {
  /**
   * Create a new user account
   */
  async createAccount(name, email) {
    const actor = await getActor();
    return await actor.createAccount(name, email);
  },

  /**
   * Get user account details
   */
  async getAccount(userId) {
    const actor = await getActor();
    const result = await actor.getAccount(userId);
    return result.length > 0 ? result[0] : null;
  },

  /**
   * Check if user has an account
   */
  async hasAccount() {
    const actor = await getActor();
    return await actor.hasAccount();
  },

};

export default userService;
