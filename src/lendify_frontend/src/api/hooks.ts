// Data access. Every screen reads through these hooks, so polling and cache
// invalidation are decided in one place.

import { Principal } from '@icp-sdk/core/principal';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession, type Backend } from '../lib/auth';
import { call, errorMessage } from '../lib/result';
import { useToast } from '../components/ui/Toast';

const POLL_MS = 30_000;

export function useMe() {
  const { backend } = useSession();
  return useQuery({ queryKey: ['me'], queryFn: () => call(backend.me()), refetchInterval: POLL_MS });
}

export function useMyLoans() {
  const { backend } = useSession();
  return useQuery({ queryKey: ['loans'], queryFn: () => call(backend.my_loans()), refetchInterval: POLL_MS });
}

export function useLoan(id: bigint) {
  const { backend } = useSession();
  return useQuery({ queryKey: ['loan', id.toString()], queryFn: () => call(backend.get_loan(id)), refetchInterval: POLL_MS });
}

export function useNotifications() {
  const { backend } = useSession();
  return useQuery({ queryKey: ['notifications'], queryFn: () => call(backend.notifications()), refetchInterval: POLL_MS });
}

export function usePublicProfile(principalText: string | null) {
  const { backend } = useSession();
  return useQuery({
    queryKey: ['profile', principalText],
    enabled: principalText !== null,
    queryFn: () => call(backend.public_profile(Principal.fromText(principalText!))),
    retry: false,
  });
}

export function useAdminUsers(enabled: boolean) {
  const { backend } = useSession();
  return useQuery({ queryKey: ['admin-users'], enabled, queryFn: () => call(backend.admin_list_users()) });
}

/**
 * A change to canister state. On success it shows `success` (if any) and
 * refreshes every query, since one action can move loans, limits and
 * notifications at once. Failures are shown as a toast with the canister's reason.
 */
export function useAction<Args, Out>(
  run: (backend: Backend, args: Args) => Promise<Out>,
  options: { success?: string | ((out: Out) => string); onSuccess?: (out: Out) => void } = {},
) {
  const { backend } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (args: Args) => run(backend, args),
    onSuccess: async (out) => {
      await queryClient.invalidateQueries();
      const msg = typeof options.success === 'function' ? options.success(out) : options.success;
      if (msg) toast.show({ tone: 'ok', message: msg });
      options.onSuccess?.(out);
    },
    onError: (err) => toast.show({ tone: 'bad', message: errorMessage(err) }),
  });
}
