import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Contrast,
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
  const [appearance, setAppearance] = useState<'paper' | 'crisp'>(() => {
    if (typeof window === 'undefined') return 'paper';
    return window.localStorage.getItem('es_appearance') === 'crisp' ? 'crisp' : 'paper';
  });

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance;
    window.localStorage.setItem('es_appearance', appearance);
  }, [appearance]);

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
    <header className="sticky top-0 z-30 border-b-2 border-[#25282C] bg-[#F5F0E6]/95 backdrop-blur-sm print:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-2.5">
          <Link
            to="/sos"
            aria-label="EventShield home"
            className="flex items-center gap-2.5 text-[#25282C] no-underline"
          >
            <span className="ink-btn flex h-9 w-9 items-center justify-center rounded-xl bg-[#4667E8] text-white">
              <Shield className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-base font-extrabold tracking-tight sm:text-lg">
              {t('brand')}
            </span>
          </Link>

          <span className="font-mono-dm hidden rounded-md border border-[#25282C] bg-[#FFFDF8] px-2 py-0.5 text-[11px] font-medium text-[#25282C] md:inline-block">
            Spec v3
          </span>

          <span
            title={
              authorityHealthy
                ? 'Connected to EventShield Authority Node (FastAPI) — offline-ready'
                : 'Authority Node unreachable — outbox queues locally'
            }
            className={`font-mono-dm hidden rounded-full border border-[#25282C] px-2.5 py-0.5 text-[11px] font-medium tracking-wide sm:inline-block ${
              authorityHealthy
                ? 'bg-[#B7D6C4] text-[#25282C]'
                : 'bg-[#F6D96F] text-[#25282C]'
            }`}
          >
            {authorityHealthy ? t('demoData') : 'LOCAL QUEUE'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <Link
            to="/track"
            aria-label="Track Ticket"
            className="ink-btn hidden min-h-[36px] items-center gap-1.5 rounded-lg bg-[#FFFDF8] px-2.5 py-1.5 text-xs font-semibold text-[#25282C] sm:inline-flex"
          >
            <Search className="h-3.5 w-3.5 text-[#4667E8]" aria-hidden="true" />
            <span>{t('trackTicket')}</span>
          </Link>

          <Link
            to="/posters"
            aria-label="Printable QR Posters"
            className="ink-btn hidden min-h-[36px] items-center gap-1.5 rounded-lg bg-[#FFFDF8] px-2.5 py-1.5 text-xs font-semibold text-[#25282C] md:inline-flex"
          >
            <QrCode className="h-3.5 w-3.5 text-[#7057D9]" aria-hidden="true" />
            <span>Posters</span>
          </Link>

          <button
            type="button"
            onClick={toggleOfflineSimulated}
            aria-label={isOnline ? 'Network online, click to simulate offline' : 'Network offline, click to go online'}
            title="Click to simulate offline/online network"
            className={`ink-btn font-mono-dm inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
              isOnline
                ? 'bg-[#FFFDF8] text-[#25282C]'
                : 'bg-[#F6D96F] text-[#25282C]'
            }`}
          >
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5 text-[#368564]" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-[#25282C]" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {isOnline ? t('online') : t('offline')}
              {offlineSimulated ? ' (Sim)' : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setAppearance((prev) => (prev === 'paper' ? 'crisp' : 'paper'))}
            aria-label={`Switch paper appearance (current: ${appearance})`}
            title={`Paper appearance: ${appearance}`}
            className="ink-btn inline-flex min-h-[36px] items-center justify-center rounded-lg bg-[#FFFDF8] px-2 text-[#25282C]"
          >
            <Contrast className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
            aria-label="Switch language"
            className="ink-btn font-mono-dm inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#FFFDF8] px-2.5 py-1.5 text-xs font-medium text-[#25282C]"
          >
            <Languages className="h-3.5 w-3.5 text-[#4667E8]" aria-hidden="true" />
            <span>{lang === 'en' ? 'EN' : 'हिन्दी'}</span>
          </button>

          {isStaff ? (
            <div className="flex items-center gap-1.5">
              <Link
                to={homeTarget}
                className="ink-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#B7D6C4] px-2.5 py-1.5 text-xs font-bold text-[#25282C]"
              >
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{session.name}</span>
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                aria-label="Sign out"
                title="Sign out"
                className="ink-btn inline-flex min-h-[36px] items-center justify-center rounded-lg bg-[#FFFDF8] px-2 text-[#25282C]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            location.pathname !== '/login' && (
              <Link
                to="/login"
                className="ink-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#4667E8] px-3 py-1.5 text-xs font-bold text-white"
              >
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('volunteerLogin')}</span>
              </Link>
            )
          )}
        </div>
      </div>
    </header>
  );
}
