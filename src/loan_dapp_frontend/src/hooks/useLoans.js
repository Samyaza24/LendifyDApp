// src/loan_dapp_frontend/src/hooks/useLoans.js
/**
 * Loans hook - manages loan data fetching and operations
 */
import { useState, useEffect, useCallback } from 'react';
import { loanService } from '../services/loanService';

export const useLoans = (principal, refreshTrigger = 0) => {
  const [loans, setLoans] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchLoans = useCallback(async () => {
    if (!principal) return;

    setIsLoading(true);
    setError(null);

    try {
      const loanIds = await loanService.listLoansFor(principal);
      const loansData = await Promise.all(
        loanIds.map(id => loanService.getLoan(id))
      );
      setLoans(loansData.filter(Boolean));
    } catch (err) {
      console.error('Failed to fetch loans:', err);
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  }, [principal]);

  useEffect(() => {
    fetchLoans();
  }, [fetchLoans, refreshTrigger]);

  const refresh = () => {
    fetchLoans();
  };

  return {
    loans,
    isLoading,
    error,
    refresh,
  };
};

export const useLoanDetail = (loanId) => {
  const [loan, setLoan] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchLoan = useCallback(async () => {
    if (!loanId && loanId !== 0) return;

    setIsLoading(true);
    setError(null);

    try {
      const loanData = await loanService.getLoan(BigInt(loanId));
      setLoan(loanData);
    } catch (err) {
      console.error('Failed to fetch loan:', err);
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  }, [loanId]);

  useEffect(() => {
    fetchLoan();
  }, [fetchLoan]);

  return {
    loan,
    isLoading,
    error,
    refresh: fetchLoan,
  };
};

export default useLoans;
