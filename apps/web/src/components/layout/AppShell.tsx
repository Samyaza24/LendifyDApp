import { can } from '@lendify/domain';
import { Banknote, BarChart3, Bell, Home, LayoutList, LogOut, Moon, PhoneCall, Settings, Sun, Users } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { useMe } from '../../api/hooks';
import { useAuth, useSignedIn } from '../../lib/auth';
import { cx } from '../../lib/cx';
import { ROLE } from '../../lib/labels';
import { useTheme } from '../../lib/theme';
import { ConfirmDialog } from '../ui/Dialog';
import { Logo, LogoMark } from './Logo';

type NavItem = { to: string; label: string; icon: ComponentType<{ className?: string }>; badge?: number; end?: boolean };

function useNavItems(): NavItem[] {
  const me = useMe().data;
  if (!me) return [{ to: '/', label: 'Home', icon: Home, end: true }];
  const r = me.role;
  const items: (NavItem | false)[] = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/clients', label: 'Clients', icon: Users },
    { to: '/loans', label: 'Loans', icon: LayoutList },
    can(r, 'collections.work') && { to: '/collections', label: 'Collections', icon: PhoneCall },
    can(r, 'payment.remit') && { to: '/remittances', label: 'Remittances', icon: Banknote },
    can(r, 'reports.view') && { to: '/reports', label: 'Reports', icon: BarChart3 },
    can(r, 'staff.manage') && { to: '/admin', label: 'Admin', icon: Settings },
  ];
  return items.filter((i): i is NavItem => i !== false);
}

function CountBadge({ n, className }: { n?: number; className?: string }) {
  if (!n) return null;
  return (
    <span
      className={cx(
        'inline-flex min-w-5 items-center justify-center rounded-full bg-bad px-1.5 text-[11px] leading-5 font-semibold text-white',
        className,
      )}
    >
      {n > 9 ? '9+' : n}
    </span>
  );
}

export function AppShell() {
  const items = useNavItems();
  const signedIn = useSignedIn();
  const { signOut } = useAuth();
  const { dark, toggle } = useTheme();
  const me = useMe().data ?? signedIn;
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const name = me.name;

  return (
    <div className="min-h-dvh md:flex">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface px-3 py-5 md:flex">
        <Link to="/" className="px-3">
          <Logo />
        </Link>
        <nav className="mt-8 flex flex-1 flex-col gap-1" aria-label="Main">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-surface-muted hover:text-fg',
                )
              }
            >
              <item.icon className="size-4" />
              <span className="flex-1">{item.label}</span>
              <CountBadge n={item.badge} />
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-line px-3 pt-4">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="mt-1 truncate text-xs text-muted">{ROLE[me.role]}</p>
          <button onClick={() => setConfirmSignOut(true)} className="mt-3 flex items-center gap-2 text-sm text-muted hover:text-fg">
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-bg/85 px-4 backdrop-blur md:px-8">
          <Link to="/" className="md:hidden" aria-label="Lendify home">
            <LogoMark className="size-7" />
          </Link>
          <div className="hidden md:block" />
          <div className="flex items-center gap-1">
            <button
              onClick={toggle}
              className="rounded-lg p-2 text-muted hover:bg-surface-muted hover:text-fg"
              aria-label={dark ? 'Use light theme' : 'Use dark theme'}
            >
              {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
            </button>
            <NavLink
              to="/notifications"
              className={({ isActive }) =>
                cx('relative rounded-lg p-2 hover:bg-surface-muted hover:text-fg', isActive ? 'text-accent' : 'text-muted')
              }
              aria-label={`Notifications${me.unreadNotifications ? `, ${me.unreadNotifications} unread` : ''}`}
            >
              <Bell className="size-5" />
              <CountBadge n={me.unreadNotifications} className="absolute -top-0.5 -right-0.5" />
            </NavLink>
            <button
              onClick={() => setConfirmSignOut(true)}
              className="rounded-lg p-2 text-muted hover:bg-surface-muted hover:text-fg md:hidden"
              aria-label="Sign out"
            >
              <LogOut className="size-5" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-28 md:px-8 md:pt-8 md:pb-12">
          <Outlet />
        </main>
      </div>

      {/* Bottom nav (mobile) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
        aria-label="Main"
      >
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cx('relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-accent' : 'text-muted')
            }
          >
            <item.icon className="size-5" />
            {item.label}
            <CountBadge n={item.badge} className="absolute top-1 left-1/2 ml-2" />
          </NavLink>
        ))}
      </nav>

      <ConfirmDialog
        open={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        title="Sign out?"
        body="You will need a new sign-in code to come back."
        confirmLabel="Sign out"
        onConfirm={() => void signOut()}
      />
    </div>
  );
}
