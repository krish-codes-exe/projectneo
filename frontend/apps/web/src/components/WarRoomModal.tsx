import { useCallback, useEffect, useState } from 'react';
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

  const [room, setRoom] = useState<WarRoomView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [observerToken, setObserverToken] = useState<string | null>(null);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-blue-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                War Room • {ticketId.slice(0, 14)}
              </h2>
              <p className="text-[11px] text-slate-500">
                Side-channel coordination & immutable event timeline
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {loading ? (
            <p className="text-center text-sm text-slate-500">Loading War Room...</p>
          ) : !room ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center">
              <p className="text-sm text-slate-700">
                {error || 'War Room has not been opened for this ticket.'}
              </p>
              {isCommander && (
                <button
                  type="button"
                  onClick={() => void handleOpenRoom()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Open War Room
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-800">Room:</span>{' '}
                  <code>{room.room_id}</code>{' '}
                  <span
                    className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      room.status === 'OPEN'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {room.status}
                  </span>
                </div>
                {isCommander && room.status === 'OPEN' && (
                  <button
                    type="button"
                    onClick={() => void handleCreateObserverLink()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Generate Observer Token
                  </button>
                )}
              </div>

              {observerToken && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-2.5 text-xs text-blue-900">
                  <div className="font-semibold">
                    Observer Timeline-Only API Link (1h TTL):
                  </div>
                  <code className="mt-1 block break-all text-[11px]">
                    {`${window.location.origin}/api/tickets/${encodeURIComponent(ticketId)}/war-room?observer_token=${encodeURIComponent(observerToken)}`}
                  </code>
                </div>
              )}

              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                  <MessageSquare className="h-3.5 w-3.5" />
                  Room Messages ({room.messages?.length ?? 0})
                </h3>
                <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {!room.messages || room.messages.length === 0 ? (
                    <p className="text-xs text-slate-500">No messages yet.</p>
                  ) : (
                    room.messages.map((m) => (
                      <div
                        key={m.message_id}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-800">
                            {m.sender_id} ({m.sender_role})
                          </span>
                          <span>{new Date(m.ts_authority).toLocaleTimeString()}</span>
                        </div>
                        <p className="mt-1 text-slate-800">{m.ciphertext}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {room.status === 'OPEN' && (
                <form onSubmit={handleSend} className="flex gap-2">
                  <input
                    type="text"
                    value={messageText}
                    onChange={(e) => setMessageText(e.target.value)}
                    placeholder="Post coordination update..."
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !messageText.trim()}
                    className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                </form>
              )}

              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Immutable Audit Timeline ({room.timeline.length})
                </h3>
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3">
                  {room.timeline.map((ev) => (
                    <div
                      key={ev.seq}
                      className="flex items-start justify-between gap-2 border-b border-slate-100 pb-1.5 text-xs last:border-b-0"
                    >
                      <div>
                        <span className="font-mono text-[11px] text-slate-400">
                          #{ev.seq}
                        </span>{' '}
                        <span className="font-semibold text-slate-800">{ev.action}</span>{' '}
                        {ev.to_state && (
                          <span className="text-slate-600">
                            ({ev.from_state ?? '—'} → {ev.to_state})
                          </span>
                        )}
                        {ev.reason && (
                          <div className="text-[11px] text-slate-500">{ev.reason}</div>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] text-slate-400">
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
    </div>
  );
}
