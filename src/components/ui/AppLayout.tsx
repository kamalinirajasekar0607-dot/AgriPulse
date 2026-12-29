import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  Database,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage } from '../../context/LanguageContext';
import { AgriBotWidget } from '../agribot/AgriBotWidget';
import { LanguageSelector } from './LanguageSelector';
import { NotificationDrawer } from './NotificationDrawer';

interface AppLayoutProps {
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({ children }) => {
  const {
    currentUser,
    isAuthorizedAdmin,
    isFirebaseConfigured,
    unreadCount,
    mlStatus,
    logout,
  } = useApp();
  const mlLive = mlStatus.imageModelReady && mlStatus.shelfLifeModelReady;
  const { t } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
      isActive
        ? 'bg-brand-50 text-brand-700'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {/* Transparent System Mode Banner */}
      <div
        className={`border-b px-4 py-1.5 text-center text-xs font-medium ${
          isFirebaseConfigured && mlLive
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-2">
          <Database className="h-3.5 w-3.5 shrink-0" />
          <span>
            {isFirebaseConfigured
              ? mlLive
                ? t.common.firebaseConnectedMlBanner
                : t.common.firebaseConnectedBanner
              : mlLive
              ? t.common.demoModeMlBanner
              : t.common.demoModeBanner}
          </span>
        </div>
      </div>

      {/* Main Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:px-6 lg:px-8">
          <Link to="/" className="flex shrink-0 items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
              <Sprout className="h-5 w-5" />
            </div>
            <div>
              <span className="block text-base font-extrabold tracking-tight text-slate-900">
                {t.common.appName}
              </span>
              <span className="block text-[11px] font-medium text-slate-500">
                {t.common.appTagline}
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden items-center gap-1 lg:flex">
            <NavLink to="/" end className={navLinkClass}>
              {t.nav.home}
            </NavLink>
            {(!currentUser || currentUser.role === 'farmer') && (
              <NavLink to="/farmer" className={navLinkClass}>
                <LayoutDashboard className="h-4 w-4" />
                {t.nav.farmerPortal}
              </NavLink>
            )}
            {(!currentUser || currentUser.role === 'buyer') && (
              <NavLink to="/buyer" className={navLinkClass}>
                <ShoppingBag className="h-4 w-4" />
                {t.nav.buyerMarketplace}
              </NavLink>
            )}
            {isAuthorizedAdmin && (
              <NavLink to="/admin" className={navLinkClass}>
                <ShieldCheck className="h-4 w-4" />
                {t.nav.adminOversight}
              </NavLink>
            )}
          </nav>

          {/* Right Controls (Language Selector + Notifications + Auth) */}
          <div className="hidden items-center gap-2.5 lg:flex">
            <LanguageSelector />

            {currentUser ? (
              <>
                {(currentUser.role === 'buyer' || isAuthorizedAdmin) && (
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(true)}
                    className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                    aria-label={t.nav.notifications}
                  >
                    <Bell className="h-5 w-5" />
                    {unreadCount > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                )}

                <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
                  <div className="text-right">
                    <p className="text-xs font-bold text-slate-900">
                      {currentUser.name}
                    </p>
                    <p className="text-[11px] font-medium text-brand-700">
                      {t.nav.roles[currentUser.role]}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="rounded-lg p-1.5 text-slate-500 transition hover:bg-white hover:text-rose-600"
                    title={t.nav.signOut}
                    aria-label={t.nav.signOut}
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  to="/auth?mode=login"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogIn className="h-4 w-4" />
                  {t.nav.signIn}
                </Link>
                <Link
                  to="/auth?mode=register"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
                >
                  <UserPlus className="h-4 w-4" />
                  {t.nav.register}
                </Link>
              </div>
            )}
          </div>

          {/* Mobile / Tablet Controls */}
          <div className="flex items-center gap-2 lg:hidden">
            <LanguageSelector compact />
            {currentUser &&
              (currentUser.role === 'buyer' || isAuthorizedAdmin) && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="relative rounded-lg border border-slate-200 p-2 text-slate-600"
                  aria-label={t.nav.notifications}
                >
                  <Bell className="h-5 w-5" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>
              )}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded-lg border border-slate-200 p-2 text-slate-700"
              aria-label="Menu"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 lg:hidden">
            <div className="flex flex-col gap-1">
              <NavLink
                to="/"
                end
                className={navLinkClass}
                onClick={() => setMobileMenuOpen(false)}
              >
                {t.nav.home}
              </NavLink>
              {(!currentUser || currentUser.role === 'farmer') && (
                <NavLink
                  to="/farmer"
                  className={navLinkClass}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {t.nav.farmerPortal}
                </NavLink>
              )}
              {(!currentUser || currentUser.role === 'buyer') && (
                <NavLink
                  to="/buyer"
                  className={navLinkClass}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {t.nav.buyerMarketplace}
                </NavLink>
              )}
              {isAuthorizedAdmin && (
                <NavLink
                  to="/admin"
                  className={navLinkClass}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {t.nav.adminOversight}
                </NavLink>
              )}

              <div className="mt-2 border-t border-slate-100 pt-2">
                {currentUser ? (
                  <div className="flex items-center justify-between px-2 py-1">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {currentUser.name}
                      </p>
                      <p className="text-xs text-brand-700">
                        {t.nav.roles[currentUser.role]}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        void handleLogout();
                      }}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700"
                    >
                      {t.nav.signOut}
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Link
                      to="/auth?mode=login"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex-1 rounded-lg border border-slate-200 py-2 text-center text-sm font-semibold text-slate-700"
                    >
                      {t.nav.signIn}
                    </Link>
                    <Link
                      to="/auth?mode=register"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex-1 rounded-lg bg-brand-600 py-2 text-center text-sm font-semibold text-white"
                    >
                      {t.nav.register}
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-8">
        {children}
      </main>

      <footer className="border-t border-slate-200 bg-white py-5">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8">
          <p>
            <strong>{t.common.footerTitle}</strong>
          </p>
          <p>{t.common.footerTech}</p>
        </div>
      </footer>

      <NotificationDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onSelectLot={(lotId) => navigate(`/buyer?lot=${lotId}`)}
      />

      <AgriBotWidget />
    </div>
  );
};
