import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  GitMerge,
  HeartPulse,
  MessageSquare,
  Phone,
  PhoneCall,
  RotateCcw,
  ShieldAlert,
  Truck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  authorityClient,
  type CloseReason,
  type Department,
  type DispatchLabel,
  type HandoffCard,
  type Priority,
  type ProblemType,
  type TicketApiRecord,
  type VolunteerApiRecord,
} from '../lib/authorityClient';
import { useEventShield } from '../hooks/useEventShield';

interface IncidentListProps {
  tickets: TicketApiRecord[];
  volunteers: VolunteerApiRecord[];
  onAccept: (ticketId: string) => Promise<void>;
  onVerify: (ticketId: string, departments: Department[], notes?: string) => Promise<void>;
  onDispatch: (ticketId: string, mode: DispatchLabel, notes?: string) => Promise<void>;
  onConfirmDept: (
    ticketId: string,
    department: Department,
    label: DispatchLabel,
    reference?: string
  ) => Promise<void>;
  onHandoff112: (
    ticketId: string,
    body: {
      caller: string;
      reference_number?: string;
      outcome: string;
      confirm_departments: Department[];
    }
  ) => Promise<void>;
  onResolve: (ticketId: string, notes: string) => Promise<void>;
  onClose: (ticketId: string, closeReason: CloseReason, reason?: string) => Promise<void>;
  onReopen: (ticketId: string, reason: string) => Promise<void>;
  onOverridePriority: (ticketId: string, priority: Priority, reason: string) => Promise<void>;
  onMergeDuplicate: (childId: string, parentId: string, reason: string) => Promise<void>;
  onOpenWarRoom: (ticketId: string) => void;
}

const SUGGESTED_DEPTS: Record<ProblemType, Department[]> = {
  MEDICAL: ['MEDICAL'],
  FIRE_SMOKE: ['FIRE'],
  SECURITY: ['POLICE'],
  FIGHT: ['POLICE'],
  CROWD: ['POLICE', 'MEDICAL'],
  STAMPEDE_RISK: ['POLICE', 'MEDICAL'],
  LOST_PERSON: ['OTHER'],
  TECH_POWER_FAILURE: ['OTHER'],
};

const ALL_DEPARTMENTS: Department[] = ['MEDICAL', 'FIRE', 'POLICE', 'OTHER'];

function TypeBadge({ type }: { type: ProblemType }) {
  if (type === 'MEDICAL') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
        <HeartPulse className="h-3.5 w-3.5" />
        Medical
      </span>
    );
  }
  if (type === 'FIRE_SMOKE') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800">
        <Flame className="h-3.5 w-3.5" />
        Fire / Smoke
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
      <ShieldAlert className="h-3.5 w-3.5" />
      {type.replace(/_/g, ' ')}
    </span>
  );
}

export function IncidentList({
  tickets,
  volunteers,
  onAccept,
  onVerify,
  onDispatch,
  onConfirmDept,
  onHandoff112,
  onResolve,
  onClose,
  onReopen,
  onOverridePriority,
  onMergeDuplicate,
  onOpenWarRoom,
}: IncidentListProps) {
  const { session } = useEventShield();
  const [selectedDepts, setSelectedDepts] = useState<Record<string, Department[]>>({});
  const [dispatchModes, setDispatchModes] = useState<Record<string, DispatchLabel>>({});
  const [resolveNotes, setResolveNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [handoffModal, setHandoffModal] = useState<{
    ticket: TicketApiRecord;
    card: HandoffCard | null;
  } | null>(null);
  const [handoffCaller, setHandoffCaller] = useState(session?.name ?? 'Commander Lead');
  const [handoffRef, setHandoffRef] = useState('');
  const [handoffOutcome, setHandoffOutcome] = useState('112 operator confirmed dispatch');

  async function runAction(ticketId: string, fn: () => Promise<void>) {
    setBusyId(ticketId);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  }

  async function openHandoff(ticket: TicketApiRecord) {
    if (!session?.accessToken) return;
    setActionError(null);
    try {
      const card = await authorityClient.getHandoffCard(ticket.id, session.accessToken);
      setHandoffModal({ ticket, card });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load 112 hand-off card');
    }
  }

  if (tickets.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        No incidents match the current filter.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {actionError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
          {actionError}
        </div>
      )}

      {tickets.map((tk) => {
        const isBusy = busyId === tk.id;
        const canFastVerify =
          tk.status === 'ACCEPTED' ||
          (tk.priority === 'P1' &&
            (tk.status === 'TRIAGED' || tk.status === 'ASSIGNED'));
        const pickedDepts = selectedDepts[tk.id] ?? SUGGESTED_DEPTS[tk.type];
        const dispatchMode = dispatchModes[tk.id] ?? 'DEMO';
        const assignedVol = volunteers.find((v) => v.id === tk.assigned_to);
        const hasExternalDept = tk.external_departments.length > 0;

        return (
          <div
            key={tk.id}
            className={`rounded-2xl border bg-white p-4 shadow-sm ${
              tk.needs_attention
                ? 'border-red-300 ring-1 ring-red-200'
                : tk.critical
                  ? 'border-amber-300'
                  : 'border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-lg bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                  {tk.zone}
                </span>
                <TypeBadge type={tk.type} />
                <span
                  className={`rounded px-2 py-0.5 text-xs font-bold ${
                    tk.priority === 'P1'
                      ? 'bg-red-600 text-white'
                      : tk.priority === 'P2'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {tk.priority} ({tk.priority_score})
                </span>
                <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                  {tk.status}
                </span>
                {tk.level > 0 && (
                  <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-bold text-purple-800">
                    L{tk.level}
                  </span>
                )}
                {tk.possible_duplicates.length > 0 && !tk.duplicate_of && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                    <AlertTriangle className="h-3 w-3" />
                    Possible dup ({tk.possible_duplicates.length})
                  </span>
                )}
                {tk.duplicate_of && (
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                    Merged → {tk.duplicate_of.slice(0, 10)}
                  </span>
                )}
                {tk.received_late && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                    <Clock className="h-3 w-3" />
                    Received late
                  </span>
                )}
                {tk.needs_attention && (
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
                    Reporter Needs Help
                  </span>
                )}
              </div>

              <div className="text-right text-[11px] text-slate-500">
                <div>{new Date(tk.ts_authority).toLocaleTimeString()}</div>
                <code className="text-[10px] text-slate-400">{tk.id.slice(0, 14)}</code>
              </div>
            </div>

            {(tk.landmark || tk.description) && (
              <div className="mt-2 text-sm text-slate-800">
                {tk.landmark && (
                  <span className="font-semibold text-slate-900">{tk.landmark}: </span>
                )}
                {tk.description}
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span>
                Source: <strong>{tk.source}</strong>
              </span>
              <span>
                Volunteer:{' '}
                <strong>
                  {assignedVol ? `${assignedVol.name} (${assignedVol.zone})` : tk.assigned_to ?? 'Unassigned'}
                </strong>
              </span>
              {tk.contact_ref && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
                  <Phone className="h-3 w-3" />
                  {tk.contact_ref}
                </span>
              )}
              {tk.feedback_choice && (
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px]">
                  Feedback: {tk.feedback_choice}
                </span>
              )}
            </div>

            {Object.keys(tk.dept_status).length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {Object.entries(tk.dept_status).map(([deptName, entry]) => (
                  <div
                    key={deptName}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs"
                  >
                    <span className="font-bold text-slate-800">{deptName}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        entry.status === 'CONFIRMED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : entry.status === 'REQUEST_SENT'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {entry.status}
                    </span>
                    {entry.external && (
                      <span className="text-[10px] font-semibold text-red-700">EXT</span>
                    )}
                    {tk.status === 'DISPATCHED' && entry.status !== 'CONFIRMED' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void runAction(tk.id, () =>
                            onConfirmDept(tk.id, deptName as Department, 'MANUAL')
                          )
                        }
                        className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                      >
                        Confirm
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Commander Controls */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                {(tk.status === 'ASSIGNED' || tk.status === 'TRIAGED') && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void runAction(tk.id, () => onAccept(tk.id))}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    Accept
                  </button>
                )}

                {canFastVerify && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                    {ALL_DEPARTMENTS.map((d) => {
                      const checked = pickedDepts.includes(d);
                      return (
                        <label
                          key={d}
                          className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...pickedDepts, d]
                                : pickedDepts.filter((x) => x !== d);
                              setSelectedDepts((prev) => ({ ...prev, [tk.id]: next }));
                            }}
                          />
                          {d}
                        </label>
                      );
                    })}
                    <button
                      type="button"
                      disabled={isBusy || pickedDepts.length === 0}
                      onClick={() =>
                        void runAction(tk.id, () => onVerify(tk.id, pickedDepts))
                      }
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      Verify
                    </button>
                  </div>
                )}

                {tk.status === 'VERIFIED' && (
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Dispatch mode"
                      value={dispatchMode}
                      onChange={(e) =>
                        setDispatchModes((prev) => ({
                          ...prev,
                          [tk.id]: e.target.value as DispatchLabel,
                        }))
                      }
                      className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs"
                    >
                      <option value="DEMO">DEMO</option>
                      <option value="MANUAL">MANUAL</option>
                      <option value="REAL">REAL</option>
                    </select>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void runAction(tk.id, () => onDispatch(tk.id, dispatchMode))
                      }
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Truck className="h-3.5 w-3.5" />
                      Dispatch
                    </button>
                  </div>
                )}

                {tk.status === 'DISPATCHED' && hasExternalDept && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void openHandoff(tk)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    112 Hand-off
                  </button>
                )}

                {tk.status === 'DEPT_CONFIRMED' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      placeholder="Resolution proof notes..."
                      value={resolveNotes[tk.id] ?? ''}
                      onChange={(e) =>
                        setResolveNotes((prev) => ({ ...prev, [tk.id]: e.target.value }))
                      }
                      className="min-h-[34px] rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void runAction(tk.id, () =>
                          onResolve(
                            tk.id,
                            resolveNotes[tk.id]?.trim() || 'Resolved by commander'
                          )
                        )
                      }
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Resolved
                    </button>
                  </div>
                )}

                {(tk.status === 'AWAITING_REVIEW' || tk.status === 'RESOLVED') && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void runAction(tk.id, () =>
                        onClose(tk.id, 'RESOLVED', 'Verified closed by commander')
                      )
                    }
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Close Ticket
                  </button>
                )}

                {(tk.status === 'AWAITING_REVIEW' || tk.status === 'CLOSED') && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      const reason = window.prompt('Reason to re-open ticket:', 'Reporter still needs help');
                      if (reason && reason.trim()) {
                        void runAction(tk.id, () => onReopen(tk.id, reason.trim()));
                      }
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reopen
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!tk.locked && tk.possible_duplicates.length > 0 && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void runAction(tk.id, () =>
                        onMergeDuplicate(
                          tk.id,
                          tk.possible_duplicates[0],
                          'Merged duplicate via dashboard'
                        )
                      )
                    }
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    Merge Dup
                  </button>
                )}

                {!tk.locked && tk.priority !== 'P1' && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void runAction(tk.id, () =>
                        onOverridePriority(tk.id, 'P1', 'Escalated to P1 by commander')
                      )
                    }
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                  >
                    Escalate P1
                  </button>
                )}

                {!tk.locked && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      const reason = window.prompt('False alarm reason:', 'Verified false alarm');
                      if (reason && reason.trim()) {
                        void runAction(tk.id, () =>
                          onClose(tk.id, 'FALSE_ALARM', reason.trim())
                        );
                      }
                    }}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    False Alarm
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenWarRoom(tk.id)}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-blue-600" />
                  War Room
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {/* 112 Hand-off Modal */}
      {handoffModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              112 Emergency Hand-off Script
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Read this script when calling 112, then log the manual confirmation.
            </p>

            {handoffModal.card && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-950">
                {handoffModal.card.script}
              </div>
            )}

            <div className="mt-3 space-y-2.5 text-xs">
              <div>
                <label className="font-semibold text-slate-700">Caller Name</label>
                <input
                  type="text"
                  value={handoffCaller}
                  onChange={(e) => setHandoffCaller(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">112 Reference Number</label>
                <input
                  type="text"
                  placeholder="e.g. CAD-112-904"
                  value={handoffRef}
                  onChange={(e) => setHandoffRef(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700">Call Outcome</label>
                <input
                  type="text"
                  value={handoffOutcome}
                  onChange={(e) => setHandoffOutcome(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHandoffModal(null)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const tk = handoffModal.ticket;
                  setHandoffModal(null);
                  void runAction(tk.id, () =>
                    onHandoff112(tk.id, {
                      caller: handoffCaller.trim() || 'Commander',
                      reference_number: handoffRef.trim() || undefined,
                      outcome: handoffOutcome.trim() || '112 dispatch confirmed',
                      confirm_departments: tk.external_departments,
                    })
                  );
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Log 112 Confirmation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
