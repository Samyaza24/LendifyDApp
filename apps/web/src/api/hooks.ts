// Data access. Every screen reads through these hooks, so polling and cache
// refreshes are decided in one place.

import type {
  AdminUserDto,
  AuditEntryDto,
  ContestDto,
  LoanDetailDto,
  LoanSummaryDto,
  MeDto,
  NotificationDto,
  Page,
  PrivateProfileDto,
  PublicProfileDto,
  VerificationDto,
} from '@lendify/api/dto';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../components/ui/Toast';
import { api, errorMessage } from '../lib/api';

const POLL_MS = 30_000;

export type LoanView = 'open' | 'borrowing' | 'lending' | 'closed' | 'all';

export function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: () => api.get<MeDto>('/me'), refetchInterval: POLL_MS });
}

export function usePrivateProfile() {
  return useQuery({ queryKey: ['me', 'private'], queryFn: () => api.get<PrivateProfileDto>('/me/private') });
}

export function useLoans(view: LoanView = 'all') {
  return useQuery({
    queryKey: ['loans', view],
    queryFn: () => api.get<Page<LoanSummaryDto>>(`/loans?view=${view}&limit=100`),
    refetchInterval: POLL_MS,
  });
}

export function useLoan(id: string) {
  return useQuery({ queryKey: ['loan', id], queryFn: () => api.get<LoanDetailDto>(`/loans/${id}`), refetchInterval: POLL_MS });
}

export function useNotifications() {
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<Page<NotificationDto>>('/notifications?limit=50'),
    refetchInterval: POLL_MS,
  });
}

export function usePublicProfile(handle: string | null) {
  return useQuery({
    queryKey: ['profile', handle],
    enabled: !!handle,
    queryFn: () => api.get<PublicProfileDto>(`/users/${encodeURIComponent(handle!)}`),
    retry: false,
  });
}

export function useAdminUsers(enabled: boolean, q: string) {
  return useQuery({
    queryKey: ['admin', 'users', q],
    enabled,
    queryFn: () => api.get<Page<AdminUserDto>>(`/admin/users?limit=100&q=${encodeURIComponent(q)}`),
  });
}

export function useVerifications(userId: string | null) {
  return useQuery({
    queryKey: ['admin', 'verifications', userId],
    enabled: !!userId,
    queryFn: () => api.get<VerificationDto[]>(`/admin/users/${userId}/verifications`),
  });
}

export function useContests(enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'contests'],
    enabled,
    queryFn: () => api.get<ContestDto[]>('/admin/contests'),
    refetchInterval: POLL_MS,
  });
}

export function useAudit(enabled: boolean, entityId: string) {
  return useQuery({
    queryKey: ['admin', 'audit', entityId],
    enabled,
    queryFn: () => api.get<Page<AuditEntryDto>>(`/admin/audit?limit=100${entityId ? `&entityId=${encodeURIComponent(entityId)}` : ''}`),
  });
}

/**
 * A change on the server. On success it shows `success` (if any) and refreshes
 * every query, since one action can move loans, limits and notifications at
 * once. Failures show the server's reason as a toast.
 */
export function useAction<Args, Out>(
  run: (args: Args) => Promise<Out>,
  options: { success?: string | ((out: Out) => string); onSuccess?: (out: Out) => void } = {},
) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: run,
    onSuccess: async (out) => {
      await queryClient.invalidateQueries();
      const msg = typeof options.success === 'function' ? options.success(out) : options.success;
      if (msg) toast.show({ tone: 'ok', message: msg });
      options.onSuccess?.(out);
    },
    onError: (err) => toast.show({ tone: 'bad', message: errorMessage(err) }),
  });
}
