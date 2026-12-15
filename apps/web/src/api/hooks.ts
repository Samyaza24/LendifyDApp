// Data access hooks. Polling and cache invalidation are decided here.

import type { MeDto, NotificationDto, Page } from '@lendify/api/dto';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../components/ui/Toast';
import { api, errorMessage } from '../lib/api';

const POLL_MS = 30_000;

export function useMe() {
  return useQuery({ queryKey: ['/me'], queryFn: () => api.get<MeDto>('/me'), refetchInterval: POLL_MS });
}

/** GET `path` (relative to /api); pass null to skip */
export function useApi<T>(path: string | null, options: { poll?: boolean } = {}) {
  return useQuery({
    queryKey: [path],
    enabled: path !== null,
    queryFn: () => api.get<T>(path!),
    refetchInterval: options.poll ? POLL_MS : false,
  });
}

export function useNotifications() {
  return useApi<Page<NotificationDto>>('/notifications?limit=50', { poll: true });
}

/** A server mutation: on success shows `success` and refreshes all queries; on failure shows the error. */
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
