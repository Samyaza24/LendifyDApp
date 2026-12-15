import { Loader2 } from 'lucide-react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { SignIn } from './features/auth/SignIn';
import { Home } from './features/home/Home';
import { Privacy, Terms } from './features/legal/Legal';
import { Notifications } from './features/notifications/Notifications';
import { useAuth } from './lib/auth';

export function App() {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center text-muted">
        <Loader2 className="size-6 animate-spin" aria-label="Loading" />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="privacy" element={<Privacy />} />
      <Route path="terms" element={<Terms />} />

      {state.status === 'signed-out' ? (
        <Route path="*" element={<SignIn notice={state.notice} returnTo={location.pathname + location.search} />} />
      ) : (
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      )}
    </Routes>
  );
}
