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

function filterActiveStyle(st: string): string {
  if (st === 'TRIAGED') return 'bg-[#7057D9] text-white';
  if (
    st === 'ASSIGNED' ||
    st === 'ACCEPTED' ||
    st === 'VERIFIED' ||
    st === 'DISPATCHED' ||
    st === 'DEPT_CONFIRMED'
  ) {
    return 'bg-[#2F70D8] text-white';
  }
  if (st === 'AWAITING_REVIEW' || st === 'CLOSED') return 'bg-[#368564] text-white';
  if (st === 'REOPENED') return 'bg-[#F06E57] text-white';
  return 'bg-[#4667E8] text-white';
}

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
        <div className="ink-card p-6 text-center">
          <span className="ink-btn mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#4667E8] text-white">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="mt-3 text-lg font-extrabold text-[#25282C]">
            Commander Access Required
          </h1>
          <p className="mt-1 text-xs text-[#565B63]">
            Sign in as a Commander (e.g. <code className="font-mono-dm">cmd_lead</code> / PIN{' '}
            <code className="font-mono-dm">1111</code>) to access the Authority Control Dashboard.
          </p>
          <Link
            to="/login"
            className="ink-btn mt-4 inline-flex items-center justify-center rounded-xl bg-[#4667E8] px-5 py-2.5 text-xs font-bold text-white"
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
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-2xl font-extrabold tracking-tight text-[#25282C]">
              <span className="hand-underline">{t('controllerDashboard')}</span>
            </h1>
            <span className="font-hand text-xl font-semibold text-[#565B63]">
              One incident. No dropped handoffs.
            </span>
          </div>
          <p className="font-mono-dm mt-1 text-xs text-[#565B63]">
            Live Authority Node • WebSocket Relay • Human-in-the-loop verification & dispatch
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <WeatherChip weather={weather} />
          <Link
            to="/posters"
            className="ink-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#FFFDF8] px-3 py-1.5 text-xs font-bold text-[#25282C]"
          >
            <QrCode className="h-3.5 w-3.5 text-[#7057D9]" aria-hidden="true" />
            {t('qrPosters')}
          </Link>
          <button
            type="button"
            onClick={() => void refresh()}
            className="ink-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#4667E8] px-3 py-1.5 text-xs font-bold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="ink-card-sm bg-[#FDE4DF] p-3 text-xs font-bold text-[#25282C]"
        >
          {error}
        </div>
      )}

      {/* Navigation Tabs */}
      <div role="tablist" aria-label="Dashboard sections" className="flex flex-wrap gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'incidents'}
          onClick={() => setActiveTab('incidents')}
          className={`ink-btn rounded-xl px-3.5 py-2 text-xs font-bold ${
            activeTab === 'incidents'
              ? 'bg-[#25282C] text-white'
              : 'bg-[#FFFDF8] text-[#25282C]'
          }`}
        >
          Incidents ({tickets.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'volunteers'}
          onClick={() => setActiveTab('volunteers')}
          className={`ink-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            activeTab === 'volunteers'
              ? 'bg-[#25282C] text-white'
              : 'bg-[#FFFDF8] text-[#25282C]'
          }`}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          Volunteers ({volunteers.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'alerts'}
          onClick={() => setActiveTab('alerts')}
          className={`ink-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            activeTab === 'alerts'
              ? 'bg-[#25282C] text-white'
              : 'bg-[#FFFDF8] text-[#25282C]'
          }`}
        >
          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
          Alerts ({unreadNotifications.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'analytics'}
          onClick={() => setActiveTab('analytics')}
          className={`ink-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            activeTab === 'analytics'
              ? 'bg-[#25282C] text-white'
              : 'bg-[#FFFDF8] text-[#25282C]'
          }`}
        >
          <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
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
              <div className="ink-card tilt-left p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-[#25282C]">
                      {selectedZoneObj.name} (
                      <span className="font-mono-dm">{selectedZoneObj.id}</span>)
                    </div>
                    <div className="font-mono-dm text-[11px] text-[#565B63]">
                      Adjacent: {selectedZoneObj.adjacent_zones.join(', ') || 'None'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {(['GREEN', 'AMBER', 'RED'] as CrowdLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => void updateZoneCrowd(selectedZoneObj.id, lvl)}
                        className={`ink-btn font-mono-dm rounded-lg px-2 py-1 text-[11px] font-medium ${
                          selectedZoneObj.crowd_level === lvl
                            ? lvl === 'RED'
                              ? 'bg-[#F06E57] text-white'
                              : lvl === 'AMBER'
                                ? 'bg-[#F6D96F] text-[#25282C]'
                                : 'bg-[#368564] text-white'
                            : 'bg-[#FAF5EA] text-[#25282C]'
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
            <div className="ink-card flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <div
                role="tablist"
                aria-label="Filter incidents by state"
                className="flex flex-wrap items-center gap-1.5"
              >
                {STATUS_FILTERS.map((st) => (
                  <button
                    key={st}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === st}
                    onClick={() => setStatusFilter(st)}
                    className={`font-mono-dm rounded-lg border border-[#25282C] px-2.5 py-1 text-[11px] font-medium transition ${
                      statusFilter === st
                        ? filterActiveStyle(st)
                        : 'bg-[#FAF5EA] text-[#25282C] hover:bg-[#EDE7D8]'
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
                  className="font-mono-dm text-xs font-bold text-[#4667E8] underline"
                >
                  Clear Zone {selectedZone}
                </button>
              )}
            </div>

            {loading ? (
              <div className="ink-card p-8 text-center text-sm text-[#565B63]">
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
          <div className="ink-card p-4">
            <h2 className="text-sm font-extrabold text-[#25282C]">
              Volunteer Roster & Availability
            </h2>
            <div className="mt-3 space-y-2">
              {volunteers.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between rounded-xl border border-[#25282C] bg-[#FAF5EA] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-[#25282C]">
                      {v.name} (<code className="font-mono-dm">{v.id}</code>)
                    </div>
                    <div className="font-mono-dm text-[11px] text-[#565B63]">
                      Zone: {v.zone}
                    </div>
                  </div>
                  <span
                    className={`font-mono-dm rounded-full border border-[#25282C] px-2.5 py-0.5 text-[11px] font-medium ${
                      v.status === 'FREE'
                        ? 'bg-[#B7D6C4] text-[#25282C]'
                        : v.status === 'BUSY'
                          ? 'bg-[#F6D96F] text-[#25282C]'
                          : 'bg-[#E5E7EB] text-[#25282C]'
                    }`}
                  >
                    {v.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="ink-card p-4">
            <h2 className="text-sm font-extrabold text-[#25282C]">
              Zone Crowd Controls
            </h2>
            <div className="mt-3 space-y-2">
              {zones.map((z) => (
                <div
                  key={z.id}
                  className="flex items-center justify-between rounded-xl border border-[#25282C] bg-[#FAF5EA] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-[#25282C]">{z.name}</div>
                    <div className="font-mono-dm text-[11px] text-[#565B63]">{z.id}</div>
                  </div>
                  <div className="flex gap-1">
                    {(['GREEN', 'AMBER', 'RED'] as CrowdLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => void updateZoneCrowd(z.id, lvl)}
                        className={`font-mono-dm rounded border border-[#25282C] px-2 py-1 text-[11px] font-medium ${
                          z.crowd_level === lvl
                            ? lvl === 'RED'
                              ? 'bg-[#F06E57] text-white'
                              : lvl === 'AMBER'
                                ? 'bg-[#F6D96F] text-[#25282C]'
                                : 'bg-[#368564] text-white'
                            : 'bg-[#FFFDF8] text-[#25282C]'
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
        <div className="ink-card space-y-2.5 p-4">
          <h2 className="text-sm font-extrabold text-[#25282C]">
            Commander Notifications
          </h2>
          {notifications.length === 0 ? (
            <p className="text-xs text-[#565B63]">No notifications yet.</p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[#25282C] p-3 text-xs ${
                  n.acknowledged
                    ? 'bg-[#FAF5EA] text-[#565B63]'
                    : 'bg-[#F6D96F] text-[#25282C]'
                }`}
              >
                <div>
                  <div className="font-extrabold">{n.title}</div>
                  <div>{n.body}</div>
                  <div className="font-mono-dm mt-0.5 text-[11px] text-[#565B63]">
                    Ticket: <code>{n.ticket_id}</code> •{' '}
                    {new Date(n.created_at).toLocaleTimeString()}
                  </div>
                </div>
                {!n.acknowledged && (
                  <button
                    type="button"
                    onClick={() => void ackNotification(n.id)}
                    className="ink-btn inline-flex items-center gap-1 rounded-lg bg-[#FFFDF8] px-3 py-1.5 text-[11px] font-bold text-[#25282C]"
                  >
                    <Check className="h-3.5 w-3.5 text-[#368564]" aria-hidden="true" />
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
          <div className="ink-card tilt-left p-4">
            <div className="font-mono-dm text-xs font-medium text-[#7057D9]">Total Tickets</div>
            <div className="font-mono-dm mt-1 text-3xl font-medium text-[#25282C]">
              {analytics.totals.total_tickets}
            </div>
            <div className="mt-1 text-xs text-[#565B63]">
              Open: {analytics.totals.open_tickets} • Closed:{' '}
              {analytics.totals.closed_tickets}
            </div>
          </div>

          <div className="ink-card tilt-right p-4">
            <div className="font-mono-dm text-xs font-medium text-[#2F70D8]">
              Median Time to Acknowledge
            </div>
            <div className="font-mono-dm mt-1 text-3xl font-medium text-[#25282C]">
              {analytics.timings.time_to_acknowledge.median_seconds !== null
                ? `${analytics.timings.time_to_acknowledge.median_seconds}s`
                : '—'}
            </div>
            <div className="mt-1 text-xs text-[#565B63]">
              Median resolve:{' '}
              {analytics.timings.time_to_resolve.median_seconds !== null
                ? `${analytics.timings.time_to_resolve.median_seconds}s`
                : '—'}
            </div>
          </div>

          <div className="ink-card tilt-left p-4">
            <div className="font-mono-dm text-xs font-medium text-[#F06E57]">Escalations</div>
            <div className="font-mono-dm mt-1 text-3xl font-medium text-[#25282C]">
              {analytics.escalations.total_escalations}
            </div>
            <div className="mt-1 text-xs text-[#565B63]">
              False alarms: {analytics.rates.false_alarm_count} • Re-opens:{' '}
              {analytics.rates.reopen_count}
            </div>
          </div>

          <div className="ink-card-sage tilt-right p-4">
            <div className="font-mono-dm text-xs font-medium text-[#368564]">
              Late Packets & Merges
            </div>
            <div className="font-mono-dm mt-1 text-3xl font-medium text-[#25282C]">
              {analytics.totals.received_late_tickets} / {analytics.duplicates.total_merged}
            </div>
            <div className="mt-1 text-xs text-[#565B63]">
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
