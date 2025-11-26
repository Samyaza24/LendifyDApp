// src/loan_dapp_frontend/src/hooks/useAuth.js
/**
 * Authentication hook - manages user authentication state
 */
import { useState, useEffect } from 'react';
import { initActor, login, logout, getPrincipal } from '../services/actor';

export const useAuth = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [principal, setPrincipal] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    checkAuth();
  }, []);

  const checkAuth = async () => {
    setIsLoading(true);
    try {
      const res = await initActor();
      if (res.authenticated) {
        setIsAuthenticated(true);
        setPrincipal(res.principal || getPrincipal());
      } else {
        setIsAuthenticated(false);
        setPrincipal(null);
      }
    } catch (error) {
      console.error('Auth check failed:', error);
      setIsAuthenticated(false);
      setPrincipal(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async () => {
    setIsLoading(true);
    try {
      const res = await login();
      if (res && res.authenticated) {
        setIsAuthenticated(true);
        setPrincipal(res.principal || getPrincipal());
        return { success: true };
      }
      return { success: false, error: 'Login failed' };
    } catch (error) {
      console.error('Login failed:', error);
      return { success: false, error: error.message };
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      setIsAuthenticated(false);
      setPrincipal(null);
      return { success: true };
    } catch (error) {
      console.error('Logout failed:', error);
      return { success: false, error: error.message };
    }
  };

  return {
    isAuthenticated,
    principal,
    isLoading,
    login: handleLogin,
    logout: handleLogout,
    refreshAuth: checkAuth,
  };
};

export default useAuth;
