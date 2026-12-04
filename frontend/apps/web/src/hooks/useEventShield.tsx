import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ConnectivityManager,
  createPacket,
  DEMO_EVENT_PRIVKEY_HEX,
  DEMO_EVENT_PUBKEY_HEX,
  generateUuidV4,
  type OutboxEntry,
  type PacketPriority,
} from '@eventshield/core';
import {
  authorityClient,
  type ProblemType,
  type Severity,
  type TicketAckResponse,
} from '../lib/authorityClient';
import {
  backend,
  loadTicketAcks,
  mapProblemTypeToPacketType,
  savePacketMetadata,
  type AuthSession,
} from '../lib/backend';
import { IndexedDBStorage } from '../lib/dexieStorage';
import { HttpTransport } from '../lib/httpTransport';
import { COPY, type Lang } from '../lib/i18n';

export interface SendSosInput {
  problemType: ProblemType;
  severity: Severity;
  zone: string;
  landmark?: string;
  description?: string;
  contactPhone?: string;
}

interface EventShieldContextValue {
  authorityHealthy: boolean;
  session: AuthSession | null;
  authLoading: boolean;
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string) => string;
  isOnline: boolean;
  offlineSimulated: boolean;
  toggleOfflineSimulated: () => void;
  outboxEntries: OutboxEntry[];
  ticketAcks: Record<string, TicketAckResponse>;
  sendSosPacket: (input: SendSosInput) => Promise<OutboxEntry>;
  flushOutbox: () => Promise<void>;
  registerAttendee: (input: {
    email?: string;
    password?: string;
    name: string;
    phone: string;
    consentGiven: boolean;
  }) => Promise<AuthSession>;
  signInAnonymous: () => Promise<AuthSession>;
  signInActor: (actorId: string, pin: string) => Promise<AuthSession>;
  signOut: () => Promise<void>;
}

const EventShieldContext = createContext<EventShieldContextValue | null>(null);

const EVENT_PRIVKEY =
  (import.meta.env.VITE_EVENT_PRIVKEY as string | undefined) ||
  DEMO_EVENT_PRIVKEY_HEX;
const EVENT_PUBKEY =
  (import.meta.env.VITE_EVENT_PUBKEY as string | undefined) ||
  DEMO_EVENT_PUBKEY_HEX;

function severityToPacketPriority(severity: Severity): PacketPriority {
  if (severity === 'URGENT') return 'P1';
  if (severity === 'MEDIUM') return 'P2';
  return 'P3';
}

export function EventShieldProvider({ children }: { children: React.ReactNode }) {
  const storageRef = useRef<IndexedDBStorage | null>(null);
  const httpRef = useRef<HttpTransport | null>(null);
  const cmRef = useRef<ConnectivityManager | null>(null);

  if (!storageRef.current) {
    storageRef.current = new IndexedDBStorage();
    httpRef.current = new HttpTransport(backend);
    cmRef.current = new ConnectivityManager({
      storage: storageRef.current,
      transports: [httpRef.current],
      publicKeyHex: EVENT_PUBKEY,
    });
  }

  const [authorityHealthy, setAuthorityHealthy] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [lang, setLang] = useState<Lang>('en');
  const [browserOnline, setBrowserOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineSimulated, setOfflineSimulated] = useState(false);
  const [outboxEntries, setOutboxEntries] = useState<OutboxEntry[]>([]);
  const [ticketAcks, setTicketAcks] = useState<Record<string, TicketAckResponse>>(() =>
    loadTicketAcks()
  );

  const refreshOutbox = useCallback(async () => {
    if (!cmRef.current) return;
    const entries = await cmRef.current.outbox.listAll();
    setOutboxEntries(entries);
    setTicketAcks(loadTicketAcks());
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [s, health] = await Promise.allSettled([
          backend.getSession(),
          authorityClient.health(),
        ]);
        if (s.status === 'fulfilled') setSession(s.value);
        if (health.status === 'fulfilled') {
          setAuthorityHealthy(health.value.status === 'ok');
        }
      } finally {
        setAuthLoading(false);
      }
      await refreshOutbox();
    })();
  }, [refreshOutbox]);

  useEffect(() => {
    const onOnline = () => {
      setBrowserOnline(true);
      void cmRef.current?.flushOutbox().then(refreshOutbox);
    };
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshOutbox]);

  // Background retry timer for outbox
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!offlineSimulated && browserOnline && cmRef.current) {
        void cmRef.current.flushOutbox().then((sent) => {
          if (sent > 0) void refreshOutbox();
        });
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [offlineSimulated, browserOnline, refreshOutbox]);

  const toggleOfflineSimulated = useCallback(() => {
    setOfflineSimulated((prev) => {
      const next = !prev;
      httpRef.current?.setOfflineSimulated(next);
      if (!next) {
        void cmRef.current?.flushOutbox().then(refreshOutbox);
      }
      return next;
    });
  }, [refreshOutbox]);

  const flushOutbox = useCallback(async () => {
    if (!cmRef.current) return;
    await cmRef.current.flushOutbox();
    await refreshOutbox();
  }, [refreshOutbox]);

  const sendSosPacket = useCallback(
    async (input: SendSosInput) => {
      if (!cmRef.current) {
        throw new Error('ConnectivityManager not initialized');
      }
      const devId = session?.anonDevId ?? 'qr-reporter';
      const packetId = generateUuidV4();
      const packet = createPacket(
        {
          id: packetId,
          type: mapProblemTypeToPacketType(input.problemType),
          zone: input.zone,
          prio: severityToPacketPriority(input.severity),
          dev: devId,
          payload: input.description?.trim().slice(0, 140) || undefined,
        },
        EVENT_PRIVKEY
      );

      savePacketMetadata(packet.id, {
        problemType: input.problemType,
        severity: input.severity,
        landmark: input.landmark?.trim() || undefined,
        contactPhone: input.contactPhone?.trim() || session?.profile?.phone,
      });

      const entry = await cmRef.current.sendLocalFirst(packet);
      await refreshOutbox();
      return entry;
    },
    [session, refreshOutbox]
  );

  const registerAttendee = useCallback(
    async (input: {
      email?: string;
      password?: string;
      name: string;
      phone: string;
      consentGiven: boolean;
    }) => {
      const s = await backend.registerAttendee(input);
      setSession(s);
      return s;
    },
    []
  );

  const signInAnonymous = useCallback(async () => {
    const s = await backend.signInAnonymous();
    setSession(s);
    return s;
  }, []);

  const signInActor = useCallback(async (actorId: string, pin: string) => {
    const s = await backend.signInActor(actorId, pin);
    setSession(s);
    return s;
  }, []);

  const signOut = useCallback(async () => {
    await backend.signOut();
    setSession(null);
  }, []);

  const t = useCallback((key: string) => COPY[lang][key] ?? key, [lang]);

  const value = useMemo<EventShieldContextValue>(
    () => ({
      authorityHealthy,
      session,
      authLoading,
      lang,
      setLang,
      t,
      isOnline: browserOnline && !offlineSimulated,
      offlineSimulated,
      toggleOfflineSimulated,
      outboxEntries,
      ticketAcks,
      sendSosPacket,
      flushOutbox,
      registerAttendee,
      signInAnonymous,
      signInActor,
      signOut,
    }),
    [
      authorityHealthy,
      session,
      authLoading,
      lang,
      t,
      browserOnline,
      offlineSimulated,
      toggleOfflineSimulated,
      outboxEntries,
      ticketAcks,
      sendSosPacket,
      flushOutbox,
      registerAttendee,
      signInAnonymous,
      signInActor,
      signOut,
    ]
  );

  return (
    <EventShieldContext.Provider value={value}>
      {children}
    </EventShieldContext.Provider>
  );
}

export function useEventShield(): EventShieldContextValue {
  const ctx = useContext(EventShieldContext);
  if (!ctx) {
    throw new Error('useEventShield must be used inside EventShieldProvider');
  }
  return ctx;
}
