import { useCallback, useEffect, useRef, useState } from 'react';
import { Link2, MessageSquare, Send, ShieldAlert, X } from 'lucide-react';
import {
  authorityClient,
  getWsUrl,
  type WarRoomView,
} from '../lib/authorityClient';
import { useEventShield } from '../hooks/useEventShield';

interface WarRoomModalProps {
  ticketId: string;
  onClose: () => void;
}

export function WarRoomModal({ ticketId, onClose }: WarRoomModalProps) {
  const { session } = useEventShield();
  const token = session?.accessToken;
  const isCommander = session?.role === 'COMMANDER';

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [room, setRoom] = useState<WarRoomView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [observerToken, setObserverToken] = useState<string | null>(null);

  // Open as native top-layer modal dialog with light dismiss and Esc support
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        onClose();
      }
      pressedOutside = false;
    };
    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
      dialog.removeEventListener('cancel', handleCancel);
      if (dialog.open) dialog.close();
    };
  }, [onClose]);

  const loadRoom = useCallback(async () => {
    if (!token) return;
    try {
      const data = await authorityClient.getWarRoom(ticketId, token);
      setRoom(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'War Room is not open yet');
    } finally {
      setLoading(false);
    }
  }, [ticketId, token]);

  useEffect(() => {
    void loadRoom();
  }, [loadRoom]);

  useEffect(() => {
    if (!token || !room?.room_id) return;
    const ws = new WebSocket(getWsUrl(`/ws/war-room/${room.room_id}`, token));
    ws.onmessage = () => {
      void loadRoom();
    };
    return () => {
      ws.close();
    };
  }, [token, room?.room_id, loadRoom]);

  async function handleOpenRoom() {
    if (!token) return;
    setLoading(true);
    try {
      await authorityClient.openWarRoom(ticketId, token);
      await loadRoom();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open War Room');
      setLoading(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !messageText.trim()) return;
    setSending(true);
    try {
      await authorityClient.postWarRoomMessage(ticketId, messageText.trim(), token);
      setMessageText('');
      await loadRoom();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  }

  async function handleCreateObserverLink() {
    if (!token) return;
    try {
      const res = await authorityClient.createObserverLink(
        ticketId,
        'External Liaison',
        3600,
        token
      );
      setObserverToken(res.observer_token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create observer link');
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="war-room-dialog-title"
      className="es-dialog w-full max-w-2xl"
    >
      <div className="ink-card flex max-h-[90vh] w-full flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b-2 border-[#25282C] bg-[#F6D96F] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#25282C] bg-[#FFFDF8]">
              <ShieldAlert className="h-4 w-4 text-[#25282C]" aria-hidden="true" />
            </span>
            <div>
              <h1
                id="war-room-dialog-title"
                className="text-sm font-extrabold text-[#25282C]"
              >
                War Room • <span className="font-mono-dm">{ticketId.slice(0, 14)}</span>
              </h1>
              <p className="font-hand text-base leading-tight text-[#25282C]">
                Side-channel coordination — never changes ticket state
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close War Room dialog"
            className="ink-btn rounded-lg bg-[#FFFDF8] p-1.5 text-[#25282C]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto bg-[#FFFDF8] p-4">
          {loading ? (
            <p className="text-center text-sm text-[#565B63]">Loading War Room...</p>
          ) : !room ? (
            <div className="ink-card-sm bg-[#FAF5EA] p-5 text-center">
              <p className="text-sm font-semibold text-[#25282C]">
                {error || 'War Room has not been opened for this ticket.'}
              </p>
              {isCommander && (
                <button
                  type="button"
                  onClick={() => void handleOpenRoom()}
                  className="ink-btn mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#F6D96F] px-4 py-2 text-xs font-extrabold text-[#25282C]"
                >
                  Open War Room
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="ink-card-sm flex flex-wrap items-center justify-between gap-2 bg-[#FAF5EA] px-3 py-2 text-xs">
                <div>
                  <span className="font-bold text-[#25282C]">Room:</span>{' '}
                  <code className="font-mono-dm">{room.room_id}</code>{' '}
                  <span
                    className={`font-mono-dm ml-2 rounded-full border border-[#25282C] px-2 py-0.5 text-[10px] font-medium ${
                      room.status === 'OPEN'
                        ? 'bg-[#B7D6C4] text-[#25282C]'
                        : 'bg-[#E5E7EB] text-[#25282C]'
                    }`}
                  >
                    {room.status}
                  </span>
                </div>
                {isCommander && room.status === 'OPEN' && (
                  <button
                    type="button"
                    onClick={() => void handleCreateObserverLink()}
                    className="ink-btn inline-flex items-center gap-1 rounded-lg bg-[#FFFDF8] px-2.5 py-1 text-[11px] font-bold text-[#25282C]"
                  >
                    <Link2 className="h-3.5 w-3.5 text-[#4667E8]" aria-hidden="true" />
                    Generate Observer Token
                  </button>
                )}
              </div>

              {observerToken && (
                <div className="ink-card-sm bg-[#EEF2FD] p-2.5 text-xs text-[#25282C]">
                  <div className="font-bold">
                    Observer Timeline-Only API Link (1h TTL):
                  </div>
                  <code className="font-mono-dm mt-1 block break-all text-[11px]">
                    {`${window.location.origin}/api/tickets/${encodeURIComponent(ticketId)}/war-room?observer_token=${encodeURIComponent(observerToken)}`}
                  </code>
                </div>
              )}

              <div>
                <h2 className="font-mono-dm mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-[#565B63]">
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  Room Messages ({room.messages?.length ?? 0})
                </h2>
                <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border-2 border-[#25282C] bg-[#FAF5EA] p-3">
                  {!room.messages || room.messages.length === 0 ? (
                    <p className="text-xs text-[#565B63]">No messages yet.</p>
                  ) : (
                    room.messages.map((m) => (
                      <div
                        key={m.message_id}
                        className="rounded-lg border border-[#25282C]/40 bg-[#FFFDF8] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between text-[11px] text-[#565B63]">
                          <span className="font-bold text-[#25282C]">
                            {m.sender_id} ({m.sender_role})
                          </span>
                          <span className="font-mono-dm">
                            {new Date(m.ts_authority).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="mt-1 text-[#25282C]">{m.ciphertext}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {room.status === 'OPEN' && (
                <form onSubmit={handleSend} className="flex gap-2">
                  <input
                    type="text"
                    aria-label="War Room message"
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="Post coordination update..."
                    className="ink-input flex-1 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={sending || !messageText.trim()}
                    className="ink-btn inline-flex items-center gap-1 rounded-xl bg-[#4667E8] px-3.5 py-2 text-xs font-bold text-white"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    Send
                  </button>
                </form>
              )}

              <div>
                <h2 className="font-mono-dm mb-2 text-xs font-medium uppercase tracking-wide text-[#565B63]">
                  Immutable Audit Timeline ({room.timeline.length})
                </h2>
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border-2 border-[#25282C] bg-[#FFFDF8] p-3">
                  {room.timeline.map((ev) => (
                    <div
                      key={ev.seq}
                      className="flex items-start justify-between gap-2 border-b border-dashed border-[#25282C]/20 pb-1.5 text-xs last:border-b-0"
                    >
                      <div>
                        <span className="font-mono-dm text-[11px] text-[#565B63]">
                          #{ev.seq}
                        </span>{' '}
                        <span className="font-mono-dm font-medium text-[#25282C]">
                          {ev.action}
                        </span>{' '}
                        {ev.to_state && (
                          <span className="font-mono-dm text-[11px] text-[#565B63]">
                            ({ev.from_state ?? '—'} → {ev.to_state})
                          </span>
                        )}
                        {ev.reason && (
                          <div className="text-[11px] text-[#565B63]">{ev.reason}</div>
                        )}
                      </div>
                      <span className="font-mono-dm shrink-0 text-[11px] text-[#565B63]">
                        {ev.actor_id} • {new Date(ev.ts_authority).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
