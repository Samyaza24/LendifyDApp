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

  // ============ TOTP ============
  async isTotpEnabled() {
    const actor = await getActor();
    try {
      return await actor.isTotpEnabled();
    } catch (e) {
      console.error('isTotpEnabled failed:', e);
      return false;
    }
  },

  async enableTotp(secretBase32, backupCodesHashed, skew = 1) {
    const actor = await getActor();
    return await actor.enableTotp(secretBase32, backupCodesHashed, BigInt(skew));
  },

  async disableTotp() {
    const actor = await getActor();
    return await actor.disableTotp();
  },

  async consumeTotpBackup(codeHash) {
    const actor = await getActor();
    return await actor.consumeTotpBackup(codeHash);
  },

  async generateTotpSecret() {
    const actor = await getActor();
    return await actor.generateTotpSecret();
  },

  async getTotpSecretForVerification() {
    const actor = await getActor();
    const result = await actor.getTotpSecretForVerification();
    return result.length > 0 ? result[0] : null;
  },
};

export default userService;
