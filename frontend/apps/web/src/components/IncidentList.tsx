import { useEffect, useRef, useState } from 'react';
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
  X,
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

function statusPhasePill(status: string): string {
  if (status === 'DRAFT_LOCAL' || status === 'REPORTED' || status === 'TRIAGED') {
    return 'bg-[#7057D9] text-white';
  }
  if (
    status === 'ASSIGNED' ||
    status === 'ACCEPTED' ||
    status === 'VERIFIED' ||
    status === 'DISPATCHED' ||
    status === 'DEPT_CONFIRMED'
  ) {
    return 'bg-[#2F70D8] text-white';
  }
  if (status === 'RESOLVED' || status === 'AWAITING_REVIEW' || status === 'CLOSED') {
    return 'bg-[#368564] text-white';
  }
  return 'bg-[#F06E57] text-white';
}

function TypeBadge({ type }: { type: ProblemType }) {
  if (type === 'MEDICAL') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#25282C] bg-[#FDE4DF] px-2.5 py-0.5 text-xs font-bold text-[#25282C]">
        <HeartPulse className="h-3.5 w-3.5 text-[#F06E57]" aria-hidden="true" />
        Medical
      </span>
    );
  }
  if (type === 'FIRE_SMOKE') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#25282C] bg-[#F06E57] px-2.5 py-0.5 text-xs font-bold text-white">
        <Flame className="h-3.5 w-3.5" aria-hidden="true" />
        Fire / Smoke
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#25282C] bg-[#F6D96F] px-2.5 py-0.5 text-xs font-bold text-[#25282C]">
      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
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
  const handoffDialogRef = useRef<HTMLDialogElement | null>(null);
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

  useEffect(() => {
    const dialog = handoffDialogRef.current;
    if (!dialog) return;
    if (handoffModal && !dialog.open) {
      dialog.showModal();
    } else if (!handoffModal && dialog.open) {
      dialog.close();
    }
  }, [handoffModal]);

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
      <div className="ink-card p-8 text-center text-sm font-medium text-[#565B63]">
        No incidents match the current filter.
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {actionError && (
        <div
          role="alert"
          className="ink-card-sm bg-[#FDE4DF] p-3 text-xs font-bold text-[#25282C]"
        >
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
            className={`ink-card p-4 ${
              tk.needs_attention
                ? 'bg-[#FFF5F3]'
                : tk.critical
                  ? 'bg-[#FFFBEF]'
                  : 'bg-[#FFFDF8]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono-dm rounded-lg border border-[#25282C] bg-[#25282C] px-2 py-0.5 text-xs font-medium text-white">
                  {tk.zone}
                </span>
                <TypeBadge type={tk.type} />
                <span
                  className={`font-mono-dm rounded border border-[#25282C] px-2 py-0.5 text-xs font-medium ${
                    tk.priority === 'P1'
                      ? 'bg-[#F06E57] text-white'
                      : tk.priority === 'P2'
                        ? 'bg-[#F6D96F] text-[#25282C]'
                        : 'bg-[#FAF5EA] text-[#25282C]'
                  }`}
                >
                  {tk.priority} ({tk.priority_score})
                </span>
                <span
                  className={`font-mono-dm rounded-full border border-[#25282C] px-2.5 py-0.5 text-[11px] font-medium ${statusPhasePill(
                    tk.status
                  )}`}
                >
                  {tk.status}
                </span>
                {tk.level > 0 && (
                  <span className="font-mono-dm rounded-full border border-[#25282C] bg-[#7057D9] px-2 py-0.5 text-[11px] font-medium text-white">
                    L{tk.level}
                  </span>
                )}
                {tk.possible_duplicates.length > 0 && !tk.duplicate_of && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#25282C] bg-[#F6D96F] px-2 py-0.5 text-[11px] font-bold text-[#25282C]">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Possible dup ({tk.possible_duplicates.length})
                  </span>
                )}
                {tk.duplicate_of && (
                  <span className="font-mono-dm rounded-full border border-[#25282C] bg-[#FAF5EA] px-2 py-0.5 text-[11px] text-[#25282C]">
                    Merged → {tk.duplicate_of.slice(0, 10)}
                  </span>
                )}
                {tk.received_late && (
                  <span className="font-mono-dm inline-flex items-center gap-1 rounded-full border border-[#25282C] bg-[#FAF5EA] px-2 py-0.5 text-[11px] text-[#25282C]">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    Received late
                  </span>
                )}
                {tk.needs_attention && (
                  <span className="rounded-full border border-[#25282C] bg-[#F06E57] px-2 py-0.5 text-[11px] font-bold text-white">
                    Reporter Needs Help
                  </span>
                )}
              </div>

              <div className="font-mono-dm text-right text-[11px] text-[#565B63]">
                <div>{new Date(tk.ts_authority).toLocaleTimeString()}</div>
                <code className="text-[10px] text-[#565B63]">{tk.id.slice(0, 14)}</code>
              </div>
            </div>

            {(tk.landmark || tk.description) && (
              <div className="mt-2.5 text-sm text-[#25282C]">
                {tk.landmark && (
                  <span className="font-extrabold text-[#25282C]">{tk.landmark}: </span>
                )}
                {tk.description}
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#565B63]">
              <span>
                Source: <strong className="font-mono-dm text-[#25282C]">{tk.source}</strong>
              </span>
              <span>
                Volunteer:{' '}
                <strong className="text-[#25282C]">
                  {assignedVol ? `${assignedVol.name} (${assignedVol.zone})` : tk.assigned_to ?? 'Unassigned'}
                </strong>
              </span>
              {tk.contact_ref && (
                <span className="font-mono-dm inline-flex items-center gap-1 rounded-md border border-[#25282C] bg-[#B7D6C4] px-2 py-0.5 font-medium text-[#25282C]">
                  <Phone className="h-3 w-3" aria-hidden="true" />
                  {tk.contact_ref}
                </span>
              )}
              {tk.feedback_choice && (
                <span className="font-mono-dm rounded border border-[#25282C]/40 bg-[#FAF5EA] px-2 py-0.5 text-[11px] text-[#25282C]">
                  Feedback: {tk.feedback_choice}
                </span>
              )}
            </div>

            {Object.keys(tk.dept_status).length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {Object.entries(tk.dept_status).map(([deptName, entry]) => (
                  <div
                    key={deptName}
                    className="flex items-center gap-2 rounded-lg border border-[#25282C] bg-[#FAF5EA] px-2.5 py-1 text-xs"
                  >
                    <span className="font-extrabold text-[#25282C]">{deptName}</span>
                    <span
                      className={`font-mono-dm rounded border border-[#25282C]/50 px-1.5 py-0.5 text-[10px] font-medium ${
                        entry.status === 'CONFIRMED'
                          ? 'bg-[#B7D6C4] text-[#25282C]'
                          : entry.status === 'REQUEST_SENT'
                            ? 'bg-[#F6D96F] text-[#25282C]'
                            : 'bg-white text-[#25282C]'
                      }`}
                    >
                      {entry.status}
                    </span>
                    {entry.external && (
                      <span className="font-mono-dm text-[10px] font-bold text-[#F06E57]">EXT</span>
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
                        className="ink-btn rounded bg-[#4667E8] px-2 py-0.5 text-[11px] font-bold text-white"
                      >
                        Confirm
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Commander Controls */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t-2 border-dashed border-[#25282C]/20 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                {(tk.status === 'ASSIGNED' || tk.status === 'TRIAGED') && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void runAction(tk.id, () => onAccept(tk.id))}
                    className="ink-btn inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#DBEAFE] px-2.5 py-1 text-xs font-bold text-[#25282C]"
                  >
                    <UserCheck className="h-3.5 w-3.5 text-[#2F70D8]" aria-hidden="true" />
                    Accept
                  </button>
                )}

                {canFastVerify && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#25282C] bg-[#FAF5EA] px-2 py-1">
                    {ALL_DEPARTMENTS.map((d) => {
                      const checked = pickedDepts.includes(d);
                      return (
                        <label
                          key={d}
                          className="font-mono-dm inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-[#25282C]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            className="accent-[#4667E8]"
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
                      className="ink-btn inline-flex min-h-[30px] items-center gap-1 rounded-md bg-[#4667E8] px-2.5 py-1 text-xs font-bold text-white"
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
                      className="ink-input font-mono-dm min-h-[34px] px-2 text-xs font-medium"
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
                      className="ink-btn inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#2F70D8] px-3 py-1 text-xs font-bold text-white"
                    >
                      <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                      Dispatch
                    </button>
                  </div>
                )}

                {tk.status === 'DISPATCHED' && hasExternalDept && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void openHandoff(tk)}
                    className="ink-btn inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#F06E57] px-3 py-1 text-xs font-bold text-white"
                  >
                    <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                    112 Hand-off
                  </button>
                )}

                {tk.status === 'DEPT_CONFIRMED' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="Resolution proof notes"
                      placeholder="Resolution proof notes..."
                      value={resolveNotes[tk.id] ?? ''}
                      onChange={(e) =>
                        setResolveNotes((prev) => ({ ...prev, [tk.id]: e.target.value }))
                      }
                      className="ink-input min-h-[34px] px-2.5 text-xs"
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
                      className="ink-btn inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#368564] px-3 py-1 text-xs font-bold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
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
                    className="ink-btn inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#368564] px-3 py-1 text-xs font-bold text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Close Ticket
                  </button>
                )}

                {(tk.status === 'AWAITING_REVIEW' || tk.status === 'CLOSED') && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      const reason = window.prompt('Reason for re-opening ticket:');
                      if (reason && reason.trim()) {
                        void runAction(tk.id, () => onReopen(tk.id, reason.trim()));
                      }
                    }}
                    className="ink-btn inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#F6D96F] px-3 py-1 text-xs font-bold text-[#25282C]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Re-open (+1 Level)
                  </button>
                )}

                {tk.possible_duplicates.length > 0 && !tk.duplicate_of && !tk.locked && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void runAction(tk.id, () =>
                        onMergeDuplicate(
                          tk.id,
                          tk.possible_duplicates[0],
                          'Confirmed duplicate in commander dashboard'
                        )
                      )
                    }
                    className="ink-btn inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#FAF5EA] px-2.5 py-1 text-xs font-bold text-[#25282C]"
                  >
                    <GitMerge className="h-3.5 w-3.5 text-[#7057D9]" aria-hidden="true" />
                    Merge into {tk.possible_duplicates[0].slice(0, 8)}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {!tk.locked && (
                  <select
                    aria-label="Override priority"
                    value={tk.priority}
                    onChange={(e) => {
                      const nextP = e.target.value as Priority;
                      const reason = window.prompt(
                        `Reason to change priority from ${tk.priority} to ${nextP}:`
                      );
                      if (reason && reason.trim()) {
                        void runAction(tk.id, () =>
                          onOverridePriority(tk.id, nextP, reason.trim())
                        );
                      }
                    }}
                    className="ink-input font-mono-dm min-h-[32px] px-2 text-[11px] font-medium"
                  >
                    <option value="P1">P1</option>
                    <option value="P2">P2</option>
                    <option value="P3">P3</option>
                  </select>
                )}

                {!tk.locked && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      const reason = window.prompt('False alarm reason (required):');
                      if (reason && reason.trim()) {
                        void runAction(tk.id, () =>
                          onClose(tk.id, 'FALSE_ALARM', reason.trim())
                        );
                      }
                    }}
                    className="ink-btn inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#FFFDF8] px-2.5 py-1 text-[11px] font-bold text-[#25282C]"
                  >
                    <XCircle className="h-3.5 w-3.5 text-[#F06E57]" aria-hidden="true" />
                    False Alarm
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenWarRoom(tk.id)}
                  className="ink-btn inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#F6D96F] px-2.5 py-1 text-[11px] font-bold text-[#25282C]"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  War Room
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {/* 112 Hand-off Native Top-Layer Modal */}
      <dialog
        ref={handoffDialogRef}
        aria-labelledby="handoff-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          setHandoffModal(null);
        }}
        className="es-dialog w-full max-w-lg"
      >
        {handoffModal && (
          <div className="ink-card bg-[#FFFDF8] p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h1 id="handoff-dialog-title" className="text-base font-extrabold text-[#25282C]">
                  112 Emergency Hand-off Script
                </h1>
                <p className="mt-0.5 text-xs text-[#565B63]">
                  Read this script when calling 112, then log the manual confirmation.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close 112 hand-off dialog"
                onClick={() => setHandoffModal(null)}
                className="ink-btn rounded-lg bg-[#FAF5EA] p-1.5 text-[#25282C]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {handoffModal.card && (
              <div className="ink-card-sm font-mono-dm mt-3 bg-[#FDE4DF] p-3 text-xs text-[#25282C]">
                {handoffModal.card.script}
              </div>
            )}

            <div className="mt-3 space-y-2.5 text-xs">
              <div>
                <label htmlFor="handoff-caller" className="font-bold text-[#25282C]">
                  Caller Name
                </label>
                <input
                  id="handoff-caller"
                  type="text"
                  value={handoffCaller}
                  onChange={(e) => setHandoffCaller(e.target.value)}
                  className="ink-input mt-1 w-full px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="handoff-ref" className="font-bold text-[#25282C]">
                  112 Reference Number
                </label>
                <input
                  id="handoff-ref"
                  type="text"
                  placeholder="e.g. CAD-112-904"
                  value={handoffRef}
                  onChange={(e) => setHandoffRef(e.target.value)}
                  className="ink-input font-mono-dm mt-1 w-full px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="handoff-outcome" className="font-bold text-[#25282C]">
                  Call Outcome
                </label>
                <input
                  id="handoff-outcome"
                  type="text"
                  value={handoffOutcome}
                  onChange={(e) => setHandoffOutcome(e.target.value)}
                  className="ink-input mt-1 w-full px-3 py-2"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHandoffModal(null)}
                className="ink-btn rounded-xl bg-[#FFFDF8] px-3.5 py-2 text-xs font-bold text-[#25282C]"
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
                className="ink-btn rounded-xl bg-[#F06E57] px-4 py-2 text-xs font-bold text-white"
              >
                Log 112 Confirmation
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
