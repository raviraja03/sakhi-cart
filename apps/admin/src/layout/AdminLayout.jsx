import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import logo from '../styles/logo.webp';
import { useAuth } from '../auth/authStore.js';
import { cn } from '../lib/format.js';
import { NAV, allowed } from './nav.js';

function NavItems({ onNavigate }) {
  const permissions = useAuth((s) => s.user?.permissions ?? []);
  return (
    <ul className="space-y-0.5">
      {NAV.filter((item) => allowed(item, permissions)).map(({ to, label, icon: Icon }) => (
        <li key={to}>
          <NavLink to={to} end={to === '/'} onClick={onNavigate}
            className={({ isActive }) => cn('flex items-center gap-2.5 rounded-md px-3 py-2 text-small font-medium transition-colors', isActive ? 'bg-pink text-white' : 'text-ivory/85 hover:bg-white/10 hover:text-white')}>
            <Icon className="size-4" aria-hidden="true" />{label}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2 px-3 py-4">
      <img src={logo} alt="" className="size-9 rounded bg-white object-contain p-0.5" />
      <div className="leading-tight"><p className="font-semibold text-white">Sakhi Cart</p><p className="text-caption text-ivory/70">Admin</p></div>
    </div>
  );
}

export default function AdminLayout() {
  const user = useAuth((s) => s.user);
  const signOut = useAuth((s) => s.signOut);
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">Skip to content</a>
      <aside className="hidden bg-brown lg:sticky lg:top-0 lg:block lg:h-dvh lg:overflow-y-auto" aria-label="Admin navigation">
        <Brand />
        <nav className="px-2 pb-6"><NavItems /></nav>
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-brown/50" onClick={() => setOpen(false)} />
          <aside className="relative h-full w-64 overflow-y-auto bg-brown" aria-label="Admin navigation">
            <div className="flex items-center justify-between pr-2"><Brand /><button type="button" onClick={() => setOpen(false)} className="rounded p-2 text-white hover:bg-white/10" aria-label="Close menu"><X className="size-5" aria-hidden="true" /></button></div>
            <nav className="px-2 pb-6"><NavItems onNavigate={() => setOpen(false)} /></nav>
          </aside>
        </div>
      )}

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-white/95 px-4 py-2.5 backdrop-blur">
          <button type="button" className="rounded p-2 text-brown hover:bg-brown-50 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="size-5" aria-hidden="true" /></button>
          <p className="hidden text-small text-brown-muted sm:block">Staff only. Actions are recorded in the audit log.</p>
          <div className="flex items-center gap-3">
            <div className="text-right leading-tight"><p className="text-small font-medium text-brown">{user?.fullName}</p><p className="text-caption text-brown-muted">{user?.roles?.map((r) => r.toLowerCase().replace(/_/g, ' ')).join(', ')}</p></div>
            <button type="button" onClick={() => signOut()} className="flex items-center gap-1.5 rounded-md border border-brown/25 px-3 py-1.5 text-small text-brown hover:bg-brown-50"><LogOut className="size-4" aria-hidden="true" />Sign out</button>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[90rem] px-4 py-6 md:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
