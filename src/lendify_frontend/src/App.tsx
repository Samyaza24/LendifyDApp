import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { Admin } from './features/admin/Admin';
import { SignIn } from './features/auth/SignIn';
import { RequestLoan } from './features/borrow/RequestLoan';
import { Dashboard } from './features/dashboard/Dashboard';
import { Lend } from './features/lend/Lend';
import { LoanDetailPage } from './features/loans/LoanDetail';
import { Loans } from './features/loans/Loans';
import { Notifications } from './features/notifications/Notifications';
import { Profile } from './features/profile/Profile';
import { useAuth } from './lib/auth';

export function App() {
  const { state } = useAuth();
  const queryClient = useQueryClient();

  // Nothing cached for one account may be shown to the next
  useEffect(() => {
    if (state.status === 'signed-out') queryClient.clear();
  }, [state.status, queryClient]);

  if (state.status === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center text-muted">
        <Loader2 className="size-6 animate-spin" aria-label="Loading" />
      </div>
    );
  }
  if (state.status === 'signed-out') return <SignIn notice={state.notice} />;

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Dashboard />} />
        <Route path="borrow" element={<RequestLoan />} />
        <Route path="lend" element={<Lend />} />
        <Route path="loans" element={<Loans />} />
        <Route path="loans/:id" element={<LoanDetailPage />} />
        <Route path="profile" element={<Profile />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
