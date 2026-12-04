import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  MessageSquare,
  Phone,
  ShieldAlert,
  StickyNote,
  ThumbsDown,
  UserCheck,
} from 'lucide-react';
import type { Department, VolunteerStatus } from '../lib/authorityClient';
import { useEventShield } from '../hooks/useEventShield';
import { useIncidents } from '../hooks/useIncidents';
import { WarRoomModal } from '../components/WarRoomModal';

export function ResponderTasksPage() {
  const { session, t } = useEventShield();
  const {
    zones,
    tickets,
    volunteers,
    loading,
    error,
    acceptTicket,
    declineTicket,
    addOnsiteNote,
    confirmDepartment,
    resolveTicket,
    updateMyVolunteerStatus,
  } = useIncidents();

  const [noteInput, setNoteInput] = useState<Record<string, string>>({});
  const [resolveInput, setResolveInput] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [warRoomTicketId, setWarRoomTicketId] = useState<string | null>(null);

  if (
    !session ||
    (session.role !== 'VOLUNTEER' &&
      session.role !== 'INTERNAL_DEPT' &&
      session.role !== 'COMMANDER')
  ) {
    return (
      <main className="mx-auto max-w-lg px-4 py-10">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-blue-600" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Responder Login Required
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Sign in as a Volunteer (<code>vol_1</code> / <code>2222</code>) or Internal Department (<code>dept_med</code> / <code>3333</code>).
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

  const isVolunteer = session.role === 'VOLUNTEER';
  const isInternalDept = session.role === 'INTERNAL_DEPT';
  const myVol = volunteers.find((v) => v.id === session.actorId);

  const visibleTickets = tickets.filter((tk) => {
    if (tk.status === 'CLOSED') return false;
    if (isVolunteer) {
      return tk.assigned_to === session.actorId || tk.status === 'TRIAGED';
    }
    if (isInternalDept) {
      return Object.keys(tk.dept_status).length > 0;
    }
    return true;
  });

  async function runAction(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {t('responderTasks')}
          </h1>
          <p className="text-xs text-slate-500">
            Signed in as <strong>{session.name}</strong> ({session.role})
          </p>
        </div>

        {isVolunteer && myVol && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
            <span className="font-semibold text-slate-600">Status:</span>
            {(['FREE', 'BUSY', 'OFFLINE'] as VolunteerStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => void updateMyVolunteerStatus(st, myVol.zone)}
                className={`rounded-lg px-2.5 py-1 font-bold ${
                  myVol.status === st
                    ? st === 'FREE'
                      ? 'bg-emerald-600 text-white'
                      : st === 'BUSY'
                        ? 'bg-amber-500 text-white'
                        : 'bg-slate-700 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {st}
              </button>
            ))}
            <select
              aria-label="My current zone"
              value={myVol.zone}
              onChange={(e) =>
                void updateMyVolunteerStatus(myVol.status, e.target.value)
              }
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
            >
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.id}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {(error || actionError) && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {actionError || error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading responder tasks...
        </div>
      ) : visibleTickets.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No active tasks assigned to you right now.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleTickets.map((tk) => {
            const isBusy = busyId === tk.id;
            return (
              <div
                key={tk.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                      {tk.zone}
                    </span>
                    <span className="rounded bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-800">
                      {tk.priority} • {tk.type.replace(/_/g, ' ')}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      {tk.status}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    {new Date(tk.ts_authority).toLocaleTimeString()}
                  </span>
                </div>

                {(tk.landmark || tk.description) && (
                  <p className="mt-2 text-sm text-slate-800">
                    {tk.landmark ? `${tk.landmark}: ` : ''}
                    {tk.description}
                  </p>
                )}

                {tk.contact_ref && (
                  <div className="mt-2 inline-flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
                    <Phone className="h-3.5 w-3.5" />
                    <span>Reporter phone: {tk.contact_ref}</span>
                  </div>
                )}

                {tk.status === 'ASSIGNED' && tk.assigned_to === session.actorId && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void runAction(tk.id, () => acceptTicket(tk.id))}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <UserCheck className="h-4 w-4" />
                      Accept Assignment
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void runAction(tk.id, () =>
                          declineTicket(tk.id, 'Volunteer unavailable')
                        )
                      }
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <ThumbsDown className="h-4 w-4" />
                      Decline
                    </button>
                  </div>
                )}

                {isInternalDept &&
                  tk.status === 'DISPATCHED' &&
                  Object.entries(tk.dept_status).map(([dept, entry]) =>
                    !entry.external && entry.status !== 'CONFIRMED' ? (
                      <div key={dept} className="mt-3">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runAction(tk.id, () =>
                              confirmDepartment(
                                tk.id,
                                dept as Department,
                                'MANUAL',
                                `${session.actorId}-ACK`,
                                'Confirmed by internal department'
                              )
                            )
                          }
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Confirm {dept} Dispatch
                        </button>
                      </div>
                    ) : null
                  )}

                {!tk.locked && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <input
                      type="text"
                      placeholder="Add on-site note..."
                      value={noteInput[tk.id] ?? ''}
                      onChange={(e) =>
                        setNoteInput((prev) => ({ ...prev, [tk.id]: e.target.value }))
                      }
                      className="min-h-[36px] flex-1 rounded-xl border border-slate-300 px-3 text-xs"
                    />
                    <button
                      type="button"
                      disabled={isBusy || !(noteInput[tk.id] ?? '').trim()}
                      onClick={() => {
                        const txt = (noteInput[tk.id] ?? '').trim();
                        if (!txt) return;
                        void runAction(tk.id, async () => {
                          await addOnsiteNote(tk.id, txt);
                          setNoteInput((prev) => ({ ...prev, [tk.id]: '' }));
                        });
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <StickyNote className="h-3.5 w-3.5" />
                      Save Note
                    </button>
                    <button
                      type="button"
                      onClick={() => setWarRoomTicketId(tk.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      War Room
                    </button>
                  </div>
                )}

                {tk.status === 'DEPT_CONFIRMED' &&
                  (tk.assigned_to === session.actorId ||
                    session.role === 'COMMANDER') && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="Resolution notes..."
                        value={resolveInput[tk.id] ?? ''}
                        onChange={(e) =>
                          setResolveInput((prev) => ({
                            ...prev,
                            [tk.id]: e.target.value,
                          }))
                        }
                        className="min-h-[38px] flex-1 rounded-xl border border-slate-300 px-3 text-xs"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void runAction(tk.id, () =>
                            resolveTicket(
                              tk.id,
                              (resolveInput[tk.id] ?? '').trim() ||
                                'Resolved on-site by responder'
                            )
                          )
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Submit Resolution
                      </button>
                    </div>
                  )}
              </div>
            );
          })}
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
