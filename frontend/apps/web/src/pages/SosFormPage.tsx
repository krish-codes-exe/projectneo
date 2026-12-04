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
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        {t('delivered')}
      </span>
    );
  }
  if (entry.state === 'SENT') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
        <Send className="h-3.5 w-3.5" />
        {t('sent')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
      <Clock className="h-3.5 w-3.5" />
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
    <main className="mx-auto max-w-lg px-4 py-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
            <MapPin className="h-3.5 w-3.5" />
            <span>{activeZoneName}</span>
          </div>

          <Link
            to={`/register?zone=${encodeURIComponent(zone)}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {session?.profile ? session.profile.name : 'Add Contact Info'}
          </Link>
        </div>

        <h1 className="mt-3 text-xl font-bold text-slate-900">
          {t('sosTitle')}
        </h1>
        <p className="text-xs text-slate-500">{t('sosSubtitle')}</p>

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSend} className="mt-4 space-y-4">
          {/* Zone selector (populated from /api/zones) */}
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Venue Zone
            </label>
            <select
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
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
              className={`flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 p-3 text-xs font-bold transition ${
                selectedType === 'MEDICAL' && !isOtherSelected
                  ? 'border-red-600 bg-red-50 text-red-800 shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <HeartPulse className="h-6 w-6 text-red-600" />
              <span>{t('medical')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedType('FIRE_SMOKE');
                setIsOtherSelected(false);
              }}
              className={`flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 p-3 text-xs font-bold transition ${
                selectedType === 'FIRE_SMOKE' && !isOtherSelected
                  ? 'border-red-600 bg-red-50 text-red-800 shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Flame className="h-6 w-6 text-red-600" />
              <span>{t('fire')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedType('SECURITY');
                setIsOtherSelected(false);
              }}
              className={`flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 p-3 text-xs font-bold transition ${
                selectedType === 'SECURITY' && !isOtherSelected
                  ? 'border-amber-600 bg-amber-50 text-amber-900 shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <ShieldAlert className="h-6 w-6 text-amber-600" />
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
                  onClick={() => {
                    setSelectedType(item.type);
                    setIsOtherSelected(Boolean(item.isOther));
                  }}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Your Name
              </label>
              <input
                type="text"
                maxLength={80}
                value={reporterName}
                onChange={(e) => setReporterName(e.target.value)}
                placeholder="Enter your full name"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Callback Phone <span className="text-red-600">*</span>
              </label>
              <input
                type="tel"
                required
                maxLength={32}
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-500">
              Landmark (optional)
            </label>
            <input
              type="text"
              maxLength={120}
              value={landmark}
              onChange={(e) => setLandmark(e.target.value)}
              placeholder="Near water kiosk..."
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className={isOtherSelected ? 'font-semibold text-slate-700' : ''}>
                {isOtherSelected ? (
                  <>
                    Describe your issue <span className="text-red-600">*</span>
                  </>
                ) : (
                  'Optional details (no names or phone numbers)'
                )}
              </span>
              <span>
                {note.length}/{MAX_PAYLOAD_CHARS}
              </span>
            </div>
            <textarea
              rows={isOtherSelected ? 3 : 2}
              required={isOtherSelected}
              maxLength={MAX_PAYLOAD_CHARS}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                isOtherSelected
                  ? 'Please describe your issue clearly...'
                  : t('notePlaceholder')
              }
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={sending}
            className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-red-600 px-5 py-3.5 text-base font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-60"
          >
            <Send className="h-5 w-5" />
            {sending ? 'Saving...' : t('sendSos')}
          </button>
        </form>

        {lastEntry && (
          <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-700">
                Ticket <code className="font-mono">{lastEntry.packet.id.slice(0, 12)}</code>
              </div>
              <DeliveryBadge entry={lastEntry} t={t} />
            </div>

            {lastAck && (
              <div className="space-y-1 text-xs text-slate-700">
                <div>
                  <strong>Priority:</strong> {lastAck.priority} (score{' '}
                  {lastAck.priority_score}) • <strong>Status:</strong>{' '}
                  {lastAck.reporter_message}
                </div>
                <Link
                  to={`/track/${encodeURIComponent(lastAck.ticket_id)}`}
                  className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                >
                  Open Live Ticket Tracker
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
          </div>
        )}

        {outboxEntries.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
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
                      className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-slate-700">
                          {entry.packet.zone} •{' '}
                          {entry.packet.type.replace('SOS_', '')}
                        </span>
                        {ack && (
                          <Link
                            to={`/track/${encodeURIComponent(ack.ticket_id)}`}
                            className="ml-2 text-[11px] font-semibold text-blue-600 hover:underline"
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
