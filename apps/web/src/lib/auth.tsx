// Who is signed in. The session lives in an httpOnly cookie the app never sees;
// the app only knows the result of GET /api/me.

import type { MeDto } from '@lendify/api/dto';
import type { ContactBody } from '@lendify/domain';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { SESSION_ENDED, api } from './api';

type AuthState = { status: 'loading' } | { status: 'signed-out'; notice?: string } | { status: 'signed-in'; me: MeDto };

type AuthContextValue = {
  state: AuthState;
  requestCode: (contact: ContactBody) => Promise<void>;
  verify: (contact: ContactBody, code: string) => Promise<void>;
  signOut: (notice?: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const queryClient = useQueryClient();

  useEffect(() => {
    api
      .get<MeDto>('/me')
      .then((me) => setState({ status: 'signed-in', me }))
      .catch(() => setState({ status: 'signed-out' }));
    const onEnded = () => {
      queryClient.clear();
      setState({ status: 'signed-out', notice: 'Your session ended. Please sign in again.' });
    };
    window.addEventListener(SESSION_ENDED, onEnded);
    return () => window.removeEventListener(SESSION_ENDED, onEnded);
  }, [queryClient]);

  const requestCode = useCallback((contact: ContactBody) => api.post<void>('/auth/code', contact), []);

  const verify = useCallback(async (contact: ContactBody, code: string) => {
    const me = await api.post<MeDto>('/auth/verify', { contact, code });
    setState({ status: 'signed-in', me });
  }, []);

  const signOut = useCallback(
    async (notice?: string) => {
      await api.post('/auth/logout').catch(() => undefined);
      queryClient.clear();
      setState({ status: 'signed-out', notice });
    },
    [queryClient],
  );

  const value = useMemo(() => ({ state, requestCode, verify, signOut }), [state, requestCode, verify, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** The person signed in when the page loaded. Live values come from useMe(). */
export function useSignedIn(): MeDto {
  const { state } = useAuth();
  if (state.status !== 'signed-in') throw new Error('Not signed in');
  return state.me;
}
