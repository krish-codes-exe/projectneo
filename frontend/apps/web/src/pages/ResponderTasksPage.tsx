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
        <div className="ink-card p-6 text-center">
          <span className="ink-btn mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#4667E8] text-white">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="mt-3 text-lg font-extrabold text-[#25282C]">
            Responder Login Required
          </h1>
          <p className="mt-1 text-xs text-[#565B63]">
            Sign in as a Volunteer (<code className="font-mono-dm">vol_1</code> /{' '}
            <code className="font-mono-dm">2222</code>) or Internal Department (
            <code className="font-mono-dm">dept_med</code> /{' '}
            <code className="font-mono-dm">3333</code>).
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
          <h1 className="text-2xl font-extrabold text-[#25282C]">
            <span className="hand-underline">{t('responderTasks')}</span>
          </h1>
          <p className="font-mono-dm mt-1 text-xs text-[#565B63]">
            Signed in as <strong className="text-[#25282C]">{session.name}</strong> ({session.role})
          </p>
        </div>

        {isVolunteer && myVol && (
          <div className="ink-card-sm flex flex-wrap items-center gap-2 bg-[#FFFDF8] px-3 py-2 text-xs">
            <span className="font-bold text-[#25282C]">Status:</span>
            {(['FREE', 'BUSY', 'OFFLINE'] as VolunteerStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => void updateMyVolunteerStatus(st, myVol.zone)}
                className={`font-mono-dm rounded-lg border border-[#25282C] px-2.5 py-1 text-[11px] font-medium ${
                  myVol.status === st
                    ? st === 'FREE'
                      ? 'bg-[#368564] text-white'
                      : st === 'BUSY'
                        ? 'bg-[#F6D96F] text-[#25282C]'
                        : 'bg-[#25282C] text-white'
                    : 'bg-[#FAF5EA] text-[#25282C]'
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
              className="ink-input font-mono-dm px-2 py-1 text-xs font-medium"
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
        <div
          role="alert"
          className="ink-card-sm bg-[#FDE4DF] p-3 text-xs font-bold text-[#25282C]"
        >
          {actionError || error}
        </div>
      )}

      {loading ? (
        <div className="ink-card p-8 text-center text-sm text-[#565B63]">
          Loading responder tasks...
        </div>
      ) : visibleTickets.length === 0 ? (
        <div className="ink-card p-8 text-center text-sm font-medium text-[#565B63]">
          No active tasks assigned to you right now.
        </div>
      ) : (
        <div className="space-y-3.5">
          {visibleTickets.map((tk) => {
            const isBusy = busyId === tk.id;
            return (
              <div key={tk.id} className="ink-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-dm rounded-lg border border-[#25282C] bg-[#25282C] px-2 py-0.5 text-xs font-medium text-white">
                      {tk.zone}
                    </span>
                    <span className="font-mono-dm rounded border border-[#25282C] bg-[#DBEAFE] px-2 py-0.5 text-xs font-medium text-[#25282C]">
                      {tk.priority} • {tk.type.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono-dm rounded-full border border-[#25282C] bg-[#FAF5EA] px-2.5 py-0.5 text-xs font-medium text-[#25282C]">
                      {tk.status}
                    </span>
                  </div>
                  <span className="font-mono-dm text-xs text-[#565B63]">
                    {new Date(tk.ts_authority).toLocaleTimeString()}
                  </span>
                </div>

                {(tk.landmark || tk.description) && (
                  <p className="mt-2.5 text-sm text-[#25282C]">
                    {tk.landmark ? <strong>{tk.landmark}: </strong> : ''}
                    {tk.description}
                  </p>
                )}

                {tk.contact_ref && (
                  <div className="font-mono-dm mt-2 inline-flex items-center gap-2 rounded-lg border border-[#25282C] bg-[#B7D6C4] px-3 py-1.5 text-xs font-medium text-[#25282C]">
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reporter phone: {tk.contact_ref}</span>
                  </div>
                )}

                {tk.status === 'ASSIGNED' && tk.assigned_to === session.actorId && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void runAction(tk.id, () => acceptTicket(tk.id))}
                      className="ink-btn inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#2F70D8] px-4 py-2 text-xs font-bold text-white"
                    >
                      <UserCheck className="h-4 w-4" aria-hidden="true" />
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
                      className="ink-btn inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#FFFDF8] px-4 py-2 text-xs font-bold text-[#25282C]"
                    >
                      <ThumbsDown className="h-4 w-4 text-[#F06E57]" aria-hidden="true" />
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
                          className="ink-btn inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#368564] px-4 py-2 text-xs font-bold text-white"
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Confirm {dept} Dispatch
                        </button>
                      </div>
                    ) : null
                  )}

                {!tk.locked && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t-2 border-dashed border-[#25282C]/20 pt-3">
                    <input
                      type="text"
                      aria-label="On-site note"
                      placeholder="Add on-site note..."
                      value={noteInput[tk.id] ?? ''}
                      onChange={(e) =>
                        setNoteInput((prev) => ({ ...prev, [tk.id]: e.target.value }))
                      }
                      className="ink-input min-h-[36px] flex-1 px-3 text-xs"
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
                      className="ink-btn inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#FFFDF8] px-3 text-xs font-bold text-[#25282C]"
                    >
                      <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
                      Save Note
                    </button>
                    <button
                      type="button"
                      onClick={() => setWarRoomTicketId(tk.id)}
                      className="ink-btn inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#F6D96F] px-3 text-xs font-bold text-[#25282C]"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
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
                        aria-label="Resolution notes"
                        placeholder="Resolution notes..."
                        value={resolveInput[tk.id] ?? ''}
                        onChange={(e) =>
                          setResolveInput((prev) => ({
                            ...prev,
                            [tk.id]: e.target.value,
                          }))
                        }
                        className="ink-input min-h-[38px] flex-1 px-3 text-xs"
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
                        className="ink-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#368564] px-4 py-2 text-xs font-bold text-white"
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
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
