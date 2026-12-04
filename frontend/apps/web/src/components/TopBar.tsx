import { Link, useLocation } from 'react-router-dom';
import {
  Languages,
  LogOut,
  QrCode,
  Search,
  Shield,
  UserCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useEventShield } from '../hooks/useEventShield';

export function TopBar() {
  const {
    authorityHealthy,
    session,
    lang,
    setLang,
    t,
    isOnline,
    offlineSimulated,
    toggleOfflineSimulated,
    signOut,
  } = useEventShield();
  const location = useLocation();

  const isStaff =
    session &&
    (session.role === 'COMMANDER' ||
      session.role === 'VOLUNTEER' ||
      session.role === 'INTERNAL_DEPT');

  const homeTarget =
    session?.role === 'COMMANDER'
      ? '/dashboard'
      : session?.role === 'VOLUNTEER' || session?.role === 'INTERNAL_DEPT'
        ? '/responder'
        : '/sos';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-2.5">
          <Link
            to="/sos"
            className="flex items-center gap-2 text-slate-900 no-underline"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
              <Shield className="h-5 w-5" />
            </span>
            <span className="text-base font-bold tracking-tight sm:text-lg">
              {t('brand')}
            </span>
          </Link>

          <span
            title={
              authorityHealthy
                ? 'Connected to EventShield Authority Node (FastAPI)'
                : 'Authority Node unreachable — outbox queues locally'
            }
            className={`hidden rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-wide sm:inline-block ${authorityHealthy
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
          >
            {authorityHealthy ? t('demoData') : 'LOCAL QUEUE'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <Link
            to="/track"
            className="hidden min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:inline-flex"
          >
            <Search className="h-3.5 w-3.5 text-blue-600" />
            <span>{t('trackTicket')}</span>
          </Link>

          <Link
            to="/posters"
            className="hidden min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 md:inline-flex"
          >
            <QrCode className="h-3.5 w-3.5 text-blue-600" />
            <span>Posters</span>
          </Link>

          <button
            type="button"
            onClick={toggleOfflineSimulated}
            title="Click to simulate offline/online network"
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${isOnline
                ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
          >
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5 text-blue-600" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-amber-600" />
            )}
            <span className="hidden sm:inline">
              {isOnline ? t('online') : t('offline')}
              {offlineSimulated ? ' (Sim)' : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Languages className="h-3.5 w-3.5 text-blue-600" />
            <span>{lang === 'en' ? 'EN' : 'हिन्दी'}</span>
          </button>

          {isStaff ? (
            <div className="flex items-center gap-1.5">
              <Link
                to={homeTarget}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>{session.name}</span>
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                title="Sign out"
                className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-slate-600 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            location.pathname !== '/login' && (
              <Link
                to="/login"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>{t('volunteerLogin')}</span>
              </Link>
            )
          )}
        </div>
      </div>
    </header>
  );
}
