import { Loader2 } from 'lucide-react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { Admin } from './features/admin/Admin';
import { SignIn } from './features/auth/SignIn';
import { ClientDetail, ClientForm, Clients } from './features/clients/Clients';
import { Collections, Remittances } from './features/collections/Collections';
import { Home } from './features/home/Home';
import { Privacy, Terms } from './features/legal/Legal';
import { LoanDetailPage } from './features/loans/LoanDetail';
import { Loans } from './features/loans/Loans';
import { NewLoan } from './features/loans/NewLoan';
import { Notifications } from './features/notifications/Notifications';
import { Portal } from './features/portal/Portal';
import { Reports } from './features/reports/Reports';
import { Verify } from './features/verify/Verify';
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
      <Route path="verify/:hash" element={<Verify />} />
      <Route path="portal/*" element={<Portal />} />

      {state.status === 'signed-out' ? (
        <Route path="*" element={<SignIn notice={state.notice} returnTo={location.pathname + location.search} />} />
      ) : (
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="clients" element={<Clients />} />
          <Route path="clients/new" element={<ClientForm />} />
          <Route path="clients/:id" element={<ClientDetail />} />
          <Route path="clients/:id/edit" element={<ClientForm />} />
          <Route path="loans" element={<Loans />} />
          <Route path="loans/new" element={<NewLoan />} />
          <Route path="loans/:id" element={<LoanDetailPage />} />
          <Route path="collections" element={<Collections />} />
          <Route path="remittances" element={<Remittances />} />
          <Route path="reports" element={<Reports />} />
          <Route path="admin" element={<Admin />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      )}
    </Routes>
  );
}
