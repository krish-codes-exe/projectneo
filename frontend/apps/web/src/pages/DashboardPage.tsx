import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Check,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type { CrowdLevel } from '../lib/authorityClient';
import { useEventShield } from '../hooks/useEventShield';
import { useIncidents } from '../hooks/useIncidents';
import { useWeather } from '../hooks/useWeather';
import { VenueMap } from '../components/VenueMap';
import { IncidentList } from '../components/IncidentList';
import { WeatherChip } from '../components/WeatherChip';
import { WarRoomModal } from '../components/WarRoomModal';

const STATUS_FILTERS = [
  'ALL',
  'TRIAGED',
  'ASSIGNED',
  'ACCEPTED',
  'VERIFIED',
  'DISPATCHED',
  'DEPT_CONFIRMED',
  'AWAITING_REVIEW',
  'REOPENED',
  'CLOSED',
];

export function DashboardPage() {
  const { session, t } = useEventShield();
  const {
    zones,
    tickets,
    volunteers,
    notifications,
    analytics,
    zonePulses,
    loading,
    error,
    refresh,
    acceptTicket,
    verifyTicket,
    dispatchTicket,
    confirmDepartment,
    logHandoff112,
    resolveTicket,
    closeTicket,
    reopenTicket,
    overridePriority,
    mergeDuplicate,
    updateZoneCrowd,
    ackNotification,
  } = useIncidents();
  const weather = useWeather();

  const [selectedZone, setSelectedZone] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<'incidents' | 'volunteers' | 'alerts' | 'analytics'>('incidents');
  const [warRoomTicketId, setWarRoomTicketId] = useState<string | null>(null);

  if (session?.role !== 'COMMANDER') {
    return (
      <main className="mx-auto max-w-lg px-4 py-10">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-blue-600" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Commander Access Required
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Sign in as a Commander (e.g. <code>cmd_lead</code> / PIN <code>1111</code>) to access the Authority Control Dashboard.
          </p>
          <Link
            to="/login"
            className="mt-4 inline-flex items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Go to Staff Login
          </Link>
        </div>
      </main>
    );
  }

  const filtered = tickets
    .filter((tk) => (selectedZone ? tk.zone === selectedZone : true))
    .filter((tk) => (statusFilter === 'ALL' ? true : tk.status === statusFilter));

  const unreadNotifications = notifications.filter((n) => !n.acknowledged);
  const selectedZoneObj = zones.find((z) => z.id === selectedZone);

  return (
    <main className="mx-auto max-w-6xl space-y-5 px-3 py-5 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {t('controllerDashboard')}
          </h1>
          <p className="text-xs text-slate-500">
            Live Authority Node • WebSocket Relay • Human-in-the-loop verification & dispatch
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <WeatherChip weather={weather} />
          <Link
            to="/posters"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <QrCode className="h-3.5 w-3.5 text-blue-600" />
            {t('qrPosters')}
          </Link>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('incidents')}
          className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
            activeTab === 'incidents'
              ? 'bg-slate-900 text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          Incidents ({tickets.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('volunteers')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            activeTab === 'volunteers'
              ? 'bg-slate-900 text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          Volunteers ({volunteers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('alerts')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            activeTab === 'alerts'
              ? 'bg-slate-900 text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          <Bell className="h-3.5 w-3.5" />
          Alerts ({unreadNotifications.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            activeTab === 'analytics'
              ? 'bg-slate-900 text-white'
              : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          <BarChart3 className="h-3.5 w-3.5" />
          Analytics
        </button>
      </div>

      {activeTab === 'incidents' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <VenueMap
              zones={zones}
              pulses={zonePulses}
              selectedZone={selectedZone}
              onSelectZone={setSelectedZone}
            />

            {selectedZoneObj && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      {selectedZoneObj.name} ({selectedZoneObj.id})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Adjacent: {selectedZoneObj.adjacent_zones.join(', ') || 'None'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {(['GREEN', 'AMBER', 'RED'] as CrowdLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => void updateZoneCrowd(selectedZoneObj.id, lvl)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                          selectedZoneObj.crowd_level === lvl
                            ? lvl === 'RED'
                              ? 'bg-red-600 text-white'
                              : lvl === 'AMBER'
                                ? 'bg-amber-500 text-white'
                                : 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {STATUS_FILTERS.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      statusFilter === st
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>

              {selectedZone && (
                <button
                  type="button"
                  onClick={() => setSelectedZone(null)}
                  className="text-xs font-semibold text-blue-600 underline"
                >
                  Clear Zone {selectedZone}
                </button>
              )}
            </div>

            {loading ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Loading incidents...
              </div>
            ) : (
              <IncidentList
                tickets={filtered}
                volunteers={volunteers}
                onAccept={acceptTicket}
                onVerify={(id, depts, notes) => verifyTicket(id, depts, notes)}
                onDispatch={(id, mode, notes) => dispatchTicket(id, mode, notes)}
                onConfirmDept={(id, dept, label, ref) =>
                  confirmDepartment(id, dept, label, ref)
                }
                onHandoff112={logHandoff112}
                onResolve={resolveTicket}
                onClose={closeTicket}
                onReopen={reopenTicket}
                onOverridePriority={overridePriority}
                onMergeDuplicate={mergeDuplicate}
                onOpenWarRoom={(id) => setWarRoomTicketId(id)}
              />
            )}
          </div>
        </div>
      )}

      {activeTab === 'volunteers' && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">
              Volunteer Roster & Availability
            </h2>
            <div className="mt-3 space-y-2">
              {volunteers.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      {v.name} (<code>{v.id}</code>)
                    </div>
                    <div className="text-slate-500">Zone: {v.zone}</div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      v.status === 'FREE'
                        ? 'bg-emerald-100 text-emerald-800'
                        : v.status === 'BUSY'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {v.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">
              Zone Crowd Controls
            </h2>
            <div className="mt-3 space-y-2">
              {zones.map((z) => (
                <div
                  key={z.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">{z.name}</div>
                    <div className="text-[11px] text-slate-500">{z.id}</div>
                  </div>
                  <div className="flex gap-1">
                    {(['GREEN', 'AMBER', 'RED'] as CrowdLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => void updateZoneCrowd(z.id, lvl)}
                        className={`rounded px-2 py-1 text-[11px] font-bold ${
                          z.crowd_level === lvl
                            ? lvl === 'RED'
                              ? 'bg-red-600 text-white'
                              : lvl === 'AMBER'
                                ? 'bg-amber-500 text-white'
                                : 'bg-emerald-600 text-white'
                            : 'bg-white text-slate-600 border border-slate-200'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'alerts' && (
        <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">
            Commander Notifications
          </h2>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500">No notifications yet.</p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs ${
                  n.acknowledged
                    ? 'border-slate-200 bg-slate-50 text-slate-500'
                    : 'border-amber-200 bg-amber-50 text-slate-900'
                }`}
              >
                <div>
                  <div className="font-bold">{n.title}</div>
                  <div>{n.body}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Ticket: <code>{n.ticket_id}</code> •{' '}
                    {new Date(n.created_at).toLocaleTimeString()}
                  </div>
                </div>
                {!n.acknowledged && (
                  <button
                    type="button"
                    onClick={() => void ackNotification(n.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Acknowledge
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'analytics' && analytics && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">Total Tickets</div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">
              {analytics.totals.total_tickets}
            </div>
            <div className="mt-1 text-xs text-slate-600">
              Open: {analytics.totals.open_tickets} • Closed:{' '}
              {analytics.totals.closed_tickets}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">
              Median Time to Acknowledge
            </div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">
              {analytics.timings.time_to_acknowledge.median_seconds !== null
                ? `${analytics.timings.time_to_acknowledge.median_seconds}s`
                : '—'}
            </div>
            <div className="mt-1 text-xs text-slate-600">
              Median resolve:{' '}
              {analytics.timings.time_to_resolve.median_seconds !== null
                ? `${analytics.timings.time_to_resolve.median_seconds}s`
                : '—'}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">Escalations</div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">
              {analytics.escalations.total_escalations}
            </div>
            <div className="mt-1 text-xs text-slate-600">
              False alarms: {analytics.rates.false_alarm_count} • Re-opens:{' '}
              {analytics.rates.reopen_count}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-semibold text-slate-500">
              Late Packets & Merges
            </div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">
              {analytics.totals.received_late_tickets} / {analytics.duplicates.total_merged}
            </div>
            <div className="mt-1 text-xs text-slate-600">
              Received late / Duplicate merged
            </div>
          </div>
        </div>
      )}

      {warRoomTicketId && (
        <WarRoomModal
          ticketId={warRoomTicketId}
          onClose={() => setWarRoomTicketId(null)}
        />
      )}
    </main>
  );
}
