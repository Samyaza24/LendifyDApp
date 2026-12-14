import { Loader2 } from 'lucide-react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { Admin } from './features/admin/Admin';
import { SignIn } from './features/auth/SignIn';
import { RequestLoan } from './features/borrow/RequestLoan';
import { Dashboard } from './features/dashboard/Dashboard';
import { Invite } from './features/invite/Invite';
import { Privacy, Terms } from './features/legal/Legal';
import { Lend } from './features/lend/Lend';
import { LoanDetailPage } from './features/loans/LoanDetail';
import { Loans } from './features/loans/Loans';
import { Notifications } from './features/notifications/Notifications';
import { Profile } from './features/profile/Profile';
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
      {/* Readable without an account */}
      <Route path="privacy" element={<Privacy />} />
      <Route path="terms" element={<Terms />} />

      {state.status === 'signed-out' ? (
        // Any other address shows sign-in, then returns there
        <Route path="*" element={<SignIn notice={state.notice} returnTo={location.pathname + location.search} />} />
      ) : (
        <Route element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="borrow" element={<RequestLoan />} />
          <Route path="lend" element={<Lend />} />
          <Route path="loans" element={<Loans />} />
          <Route path="loans/:id" element={<LoanDetailPage />} />
          <Route path="u/:handle" element={<Invite />} />
          <Route path="profile" element={<Profile />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="admin" element={<Admin />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      )}
    </Routes>
  );
}
