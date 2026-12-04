import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  HeartPulse,
  MapPin,
  Send,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { MAX_PAYLOAD_CHARS, type OutboxEntry } from '@eventshield/core';
import type { ProblemType } from '../lib/authorityClient';
import { useEventShield } from '../hooks/useEventShield';
import { useIncidents } from '../hooks/useIncidents';

const PHONE_PATTERN = /^[+]?[\d\s-]{7,15}$/;

const SECONDARY_TYPES: Array<{ id: string; type: ProblemType; label: string; isOther?: boolean }> = [
  { id: 'CROWD', type: 'CROWD', label: 'Crowd Surge' },
  { id: 'STAMPEDE_RISK', type: 'STAMPEDE_RISK', label: 'Stampede Risk' },
  { id: 'LOST_PERSON', type: 'LOST_PERSON', label: 'Lost Person' },
  { id: 'TECH_POWER_FAILURE', type: 'TECH_POWER_FAILURE', label: 'Power / Tech' },
  { id: 'OTHER', type: 'SECURITY', label: 'Other', isOther: true },
];

function DeliveryBadge({
  entry,
  t,
}: {
  entry: OutboxEntry;
  t: (k: string) => string;
}) {
  if (entry.state === 'ACKED') {
    return (
      <span className="font-mono-dm inline-flex items-center gap-1 rounded-full border border-[#25282C] bg-[#B7D6C4] px-2.5 py-0.5 text-[11px] font-medium text-[#25282C]">
        <CheckCircle2 className="h-3.5 w-3.5 text-[#368564]" aria-hidden="true" />
        {t('delivered')}
      </span>
    );
  }
  if (entry.state === 'SENT') {
    return (
      <span className="font-mono-dm inline-flex items-center gap-1 rounded-full border border-[#25282C] bg-[#DBEAFE] px-2.5 py-0.5 text-[11px] font-medium text-[#25282C]">
        <Send className="h-3.5 w-3.5 text-[#2F70D8]" aria-hidden="true" />
        {t('sent')}
      </span>
    );
  }
  return (
    <span className="font-mono-dm inline-flex items-center gap-1 rounded-full border border-[#25282C] bg-[#F6D96F] px-2.5 py-0.5 text-[11px] font-medium text-[#25282C]">
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      {t('savedOnPhone')}
    </span>
  );
}

export function SosFormPage() {
  const { session, outboxEntries, ticketAcks, sendSosPacket, registerAttendee, t } =
    useEventShield();
  const { zones } = useIncidents();
  const [searchParams] = useSearchParams();
  const urlZone = searchParams.get('zone');

  const [zone, setZone] = useState(urlZone || 'GATE_1');
  const [selectedType, setSelectedType] = useState<ProblemType>('MEDICAL');
  const [isOtherSelected, setIsOtherSelected] = useState(false);
  const [reporterName, setReporterName] = useState(session?.profile?.name ?? '');
  const [landmark, setLandmark] = useState('');
  const [note, setNote] = useState('');
  const [contactPhone, setContactPhone] = useState(session?.profile?.phone ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastEntry, setLastEntry] = useState<OutboxEntry | null>(null);

  useEffect(() => {
    if (urlZone) {
      setZone(urlZone);
    } else if (zones.length > 0 && !zones.some((z) => z.id === zone)) {
      setZone(zones[0].id);
    }
  }, [urlZone, zones, zone]);

  useEffect(() => {
    if (session?.profile?.name && !reporterName) {
      setReporterName(session.profile.name);
    }
    if (session?.profile?.phone && !contactPhone) {
      setContactPhone(session.profile.phone);
    }
  }, [session?.profile?.name, session?.profile?.phone, reporterName, contactPhone]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const cleanedPhone = contactPhone.trim();
    if (!PHONE_PATTERN.test(cleanedPhone)) {
      setError('Please enter a valid callback phone number (7–15 digits).');
      return;
    }

    if (isOtherSelected && !note.trim()) {
      setError('Please describe your issue.');
      return;
    }

    setSending(true);
    try {
      if (
        reporterName.trim().length >= 2 &&
        (!session || session.role === 'REPORTER') &&
        !session?.profile
      ) {
        await registerAttendee({
          name: reporterName.trim(),
          phone: cleanedPhone,
          consentGiven: true,
        });
      }

      const entry = await sendSosPacket({
        problemType: selectedType,
        severity: 'URGENT',
        zone,
        landmark,
        description: isOtherSelected ? `[Other] ${note.trim()}` : note,
        contactPhone: cleanedPhone,
      });
      setLastEntry(entry);
      setNote('');
      setLandmark('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save SOS packet'
      );
    } finally {
      setSending(false);
    }
  }

  const lastAck = lastEntry ? ticketAcks[lastEntry.packet.id] : undefined;
  const activeZoneName = zones.find((z) => z.id === zone)?.name ?? zone;

  return (
    <main className="mx-auto max-w-4xl px-4 py-4">
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="font-mono-dm inline-flex items-center gap-1.5 rounded-full border border-[#25282C] bg-[#7057D9] px-2.5 py-0.5 text-[11px] font-medium text-white">
          01 • CAPTURE
        </span>
        <span className="font-hand text-lg font-semibold text-[#25282C]">
          Built for the messy moments.
        </span>
      </div>

      <div className="ink-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-xl font-extrabold tracking-tight text-[#25282C] sm:text-2xl">
              <span className="hand-underline">{t('sosTitle')}</span>
            </h1>
            <p className="text-xs text-[#565B63]">{t('sosSubtitle')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="font-mono-dm inline-flex items-center gap-1.5 rounded-full border border-[#25282C] bg-[#FAF5EA] px-3 py-1 text-xs font-medium text-[#25282C]">
              <MapPin className="h-3.5 w-3.5 text-[#7057D9]" aria-hidden="true" />
              <span>{activeZoneName}</span>
            </div>

            <Link
              to={`/register?zone=${encodeURIComponent(zone)}`}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#4667E8] hover:underline"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              {session?.profile ? session.profile.name : 'Add Contact Info'}
            </Link>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="ink-card-sm mt-3 flex items-start gap-2 bg-[#FDE4DF] p-2.5 text-xs font-semibold text-[#25282C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F06E57]" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSend} className="mt-4 grid gap-4 md:grid-cols-12">
          {/* Left column: Zone & Incident Type */}
          <div className="space-y-3 md:col-span-6">
            <div>
              <label htmlFor="sos-zone" className="block text-xs font-bold text-[#25282C]">
                Venue Zone
              </label>
              <select
                id="sos-zone"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
                className="ink-input mt-1 w-full px-3 py-2 text-sm font-semibold"
              >
                {zones.length > 0 ? (
                  zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} ({z.id})
                    </option>
                  ))
                ) : (
                  <option value={zone}>{zone}</option>
                )}
              </select>
            </div>

            {/* Three large tap-target primary buttons */}
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedType('MEDICAL');
                  setIsOtherSelected(false);
                }}
                aria-pressed={selectedType === 'MEDICAL' && !isOtherSelected}
                className={`ink-btn flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl p-2.5 text-xs font-extrabold ${
                  selectedType === 'MEDICAL' && !isOtherSelected
                    ? 'bg-[#F06E57] text-white'
                    : 'bg-[#FAF5EA] text-[#25282C]'
                }`}
              >
                <HeartPulse
                  className={`h-6 w-6 ${
                    selectedType === 'MEDICAL' && !isOtherSelected ? 'text-white' : 'text-[#F06E57]'
                  }`}
                  aria-hidden="true"
                />
                <span>{t('medical')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedType('FIRE_SMOKE');
                  setIsOtherSelected(false);
                }}
                aria-pressed={selectedType === 'FIRE_SMOKE' && !isOtherSelected}
                className={`ink-btn flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl p-2.5 text-xs font-extrabold ${
                  selectedType === 'FIRE_SMOKE' && !isOtherSelected
                    ? 'bg-[#F06E57] text-white'
                    : 'bg-[#FAF5EA] text-[#25282C]'
                }`}
              >
                <Flame
                  className={`h-6 w-6 ${
                    selectedType === 'FIRE_SMOKE' && !isOtherSelected ? 'text-white' : 'text-[#F06E57]'
                  }`}
                  aria-hidden="true"
                />
                <span>{t('fire')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedType('SECURITY');
                  setIsOtherSelected(false);
                }}
                aria-pressed={selectedType === 'SECURITY' && !isOtherSelected}
                className={`ink-btn flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl p-2.5 text-xs font-extrabold ${
                  selectedType === 'SECURITY' && !isOtherSelected
                    ? 'bg-[#F6D96F] text-[#25282C]'
                    : 'bg-[#FAF5EA] text-[#25282C]'
                }`}
              >
                <ShieldAlert className="h-6 w-6 text-[#25282C]" aria-hidden="true" />
                <span>{t('security')}</span>
              </button>
            </div>

            {/* Secondary Problem Types */}
            <div className="flex flex-wrap gap-1.5">
              {SECONDARY_TYPES.map((item) => {
                const active = item.isOther
                  ? isOtherSelected
                  : selectedType === item.type && !isOtherSelected;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedType(item.type);
                      setIsOtherSelected(Boolean(item.isOther));
                    }}
                    className={`ink-btn font-mono-dm rounded-full px-3 py-1 text-[11px] font-medium ${
                      active
                        ? 'bg-[#7057D9] text-white'
                        : 'bg-[#FFFDF8] text-[#25282C]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right column: Reporter Contact, Location Details & Send */}
          <div className="flex flex-col justify-between space-y-3 md:col-span-6">
            <div className="space-y-3">
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="sos-name" className="block text-xs font-bold text-[#25282C]">
                    Your Name
                  </label>
                  <input
                    id="sos-name"
                    type="text"
                    maxLength={80}
                    value={reporterName}
                    onChange={(e) => setReporterName(e.target.value)}
                    placeholder="Enter your full name"
                    className="ink-input mt-1 w-full px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sos-phone" className="block text-xs font-bold text-[#25282C]">
                    Callback Phone <span className="text-[#F06E57]">*</span>
                  </label>
                  <input
                    id="sos-phone"
                    type="tel"
                    required
                    maxLength={32}
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="ink-input mt-1 w-full px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="sos-landmark" className="block text-xs font-semibold text-[#565B63]">
                  Landmark (optional)
                </label>
                <input
                  id="sos-landmark"
                  type="text"
                  maxLength={120}
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="Near water kiosk..."
                  className="ink-input mt-1 w-full px-3 py-2 text-sm"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-[#565B63]">
                  <label
                    htmlFor="sos-note"
                    className={isOtherSelected ? 'font-bold text-[#25282C]' : 'font-medium'}
                  >
                    {isOtherSelected ? (
                      <>
                        Describe your issue <span className="text-[#F06E57]">*</span>
                      </>
                    ) : (
                      'Optional details (no names or phone numbers)'
                    )}
                  </label>
                  <span className="font-mono-dm">
                    {note.length}/{MAX_PAYLOAD_CHARS}
                  </span>
                </div>
                <textarea
                  id="sos-note"
                  rows={2}
                  required={isOtherSelected}
                  maxLength={MAX_PAYLOAD_CHARS}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    isOtherSelected
                      ? 'Please describe your issue clearly...'
                      : t('notePlaceholder')
                  }
                  className="ink-input mt-1 w-full px-3 py-2 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={sending}
              className="ink-btn flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#F06E57] px-5 py-3 text-base font-extrabold text-white"
            >
              <Send className="h-5 w-5" aria-hidden="true" />
              {sending ? 'Saving...' : t('sendSos')}
            </button>
          </div>
        </form>

        {lastEntry && (
          <div className="ink-card-sm mt-4 space-y-2 bg-[#FAF5EA] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#25282C]">
                Ticket <code className="font-mono-dm">{lastEntry.packet.id.slice(0, 12)}</code>
              </div>
              <DeliveryBadge entry={lastEntry} t={t} />
            </div>

            {lastAck && (
              <div className="space-y-1 text-xs text-[#25282C]">
                <div>
                  <strong>Priority:</strong>{' '}
                  <span className="font-mono-dm">{lastAck.priority}</span> (score{' '}
                  <span className="font-mono-dm">{lastAck.priority_score}</span>) •{' '}
                  <strong>Status:</strong> {lastAck.reporter_message}
                </div>
                <Link
                  to={`/track/${encodeURIComponent(lastAck.ticket_id)}`}
                  className="inline-flex items-center gap-1 font-bold text-[#4667E8] hover:underline"
                >
                  Open Live Ticket Tracker
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>
        )}

        {outboxEntries.length > 0 && (
          <div className="mt-4 border-t-2 border-dashed border-[#25282C]/25 pt-3">
            <h2 className="font-mono-dm text-xs font-medium uppercase tracking-wide text-[#565B63]">
              Local Outbox ({outboxEntries.length})
            </h2>
            <div className="mt-2 space-y-1.5">
              {outboxEntries
                .slice()
                .reverse()
                .slice(0, 5)
                .map((entry) => {
                  const ack = ticketAcks[entry.packet.id];
                  return (
                    <div
                      key={entry.packet.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#25282C]/30 bg-[#FAF5EA] px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono-dm font-medium text-[#25282C]">
                          {entry.packet.zone} • {entry.packet.type.replace('SOS_', '')}
                        </span>
                        {ack && (
                          <Link
                            to={`/track/${encodeURIComponent(ack.ticket_id)}`}
                            className="ml-2 text-[11px] font-bold text-[#4667E8] hover:underline"
                          >
                            Track
                          </Link>
                        )}
                      </div>
                      <DeliveryBadge entry={entry} t={t} />
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
