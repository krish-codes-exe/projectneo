import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  PhoneCall,
  RefreshCw,
  Search,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import {
  authorityClient,
  type FeedbackChoice,
  type TicketTrackingView,
} from '../lib/authorityClient';

export function TrackTicketPage() {
  const { ticketId: paramTicketId } = useParams<{ ticketId: string }>();
  const navigate = useNavigate();

  const [inputId, setInputId] = useState(paramTicketId ?? '');
  const [view, setView] = useState<TicketTrackingView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);

  const fetchStatus = useCallback(async (id: string) => {
    if (!id.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authorityClient.trackTicket(id.trim());
      setView(res);
    } catch (err) {
      setView(null);
      setError(err instanceof Error ? err.message : 'Ticket not found');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (paramTicketId) {
      setInputId(paramTicketId);
      void fetchStatus(paramTicketId);
      const timer = window.setInterval(() => {
        void fetchStatus(paramTicketId);
      }, 5000);
      return () => window.clearInterval(timer);
    }
    return undefined;
  }, [paramTicketId, fetchStatus]);

  function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    if (!inputId.trim()) return;
    navigate(`/track/${encodeURIComponent(inputId.trim())}`);
  }

  async function handleFeedback(choice: FeedbackChoice) {
    if (!view) return;
    setFeedbackBusy(true);
    setError(null);
    try {
      await authorityClient.submitFeedback(view.ticket_id, choice, comment.trim() || undefined);
      await fetchStatus(view.ticket_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit feedback');
    } finally {
      setFeedbackBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-6">
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="font-mono-dm rounded-full border border-[#25282C] bg-[#368564] px-2.5 py-0.5 text-[11px] font-medium text-white">
          PUBLIC TRACKER
        </span>
        <span className="font-hand text-lg font-semibold text-[#25282C]">
          No login required
        </span>
      </div>

      <div className="ink-card p-5 sm:p-6">
        <h1 className="text-xl font-extrabold text-[#25282C]">
          Public Ticket Tracker (No Login)
        </h1>
        <p className="mt-0.5 text-xs text-[#565B63]">
          Privacy-preserving status view. Personal details and responder identities
          are never exposed.
        </p>

        <form onSubmit={handleLookup} className="mt-4 flex gap-2">
          <input
            type="text"
            aria-label="Ticket ID"
            value={inputId}
            onChange={(e) => setInputId(e.target.value)}
            placeholder="Enter Ticket ID..."
            className="ink-input font-mono-dm flex-1 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="ink-btn inline-flex items-center gap-1.5 rounded-xl bg-[#4667E8] px-4 py-2 text-xs font-bold text-white"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            Track
          </button>
        </form>

        {error && (
          <div
            role="alert"
            className="ink-card-sm mt-4 flex items-start gap-2 bg-[#FDE4DF] p-3 text-xs font-semibold text-[#25282C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F06E57]" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {view && (
          <div className="mt-5 space-y-4">
            <div className="ink-card-sm bg-[#EEF2FD] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-dm text-xs font-medium uppercase tracking-wide text-[#2F70D8]">
                  {view.zone} • {view.type.replace(/_/g, ' ')}
                </span>
                <button
                  type="button"
                  onClick={() => void fetchStatus(view.ticket_id)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#4667E8] hover:underline"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
              </div>
              <div className="mt-2 text-2xl font-extrabold text-[#25282C]">
                {view.status_label}
              </div>
              <div className="mt-1 text-xs text-[#565B63]">
                State:{' '}
                <code className="font-mono-dm rounded border border-[#25282C]/30 bg-white px-1.5 py-0.5 text-[#25282C]">
                  {view.status}
                </code>{' '}
                • Received:{' '}
                <span className="font-mono-dm">
                  {new Date(view.ts_authority).toLocaleTimeString()}
                </span>
              </div>
            </div>

            {view.call_112_nudge && (
              <div className="ink-card-sm flex items-start gap-2.5 bg-[#FDE4DF] p-3 text-xs text-[#25282C]">
                <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-[#F06E57]" aria-hidden="true" />
                <div>
                  <strong>Life-threatening emergency?</strong> Call <strong>112</strong>{' '}
                  directly if immediate ambulance, police, or fire assistance is needed.
                </div>
              </div>
            )}

            {view.awaiting_feedback && !view.feedback_submitted && (
              <div className="ink-card-sm bg-[#FAF5EA] p-4">
                <h2 className="text-sm font-extrabold text-[#25282C]">
                  Was your issue resolved?
                </h2>
                <p className="mt-0.5 text-xs text-[#565B63]">
                  Your advisory feedback helps the commander verify before closing.
                </p>
                <input
                  type="text"
                  aria-label="Optional feedback comment"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Optional comment..."
                  className="ink-input mt-2.5 w-full px-3 py-2 text-xs"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={feedbackBusy}
                    onClick={() => void handleFeedback('YES_RESOLVED')}
                    className="ink-btn inline-flex items-center gap-1.5 rounded-xl bg-[#368564] px-3.5 py-2 text-xs font-bold text-white"
                  >
                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                    Yes, resolved
                  </button>
                  <button
                    type="button"
                    disabled={feedbackBusy}
                    onClick={() => void handleFeedback('NO_STILL_NEED_HELP')}
                    className="ink-btn inline-flex items-center gap-1.5 rounded-xl bg-[#F06E57] px-3.5 py-2 text-xs font-bold text-white"
                  >
                    <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                    No, still need help
                  </button>
                  <button
                    type="button"
                    disabled={feedbackBusy}
                    onClick={() => void handleFeedback('SKIP')}
                    className="ink-btn rounded-xl bg-[#FFFDF8] px-3 py-2 text-xs font-bold text-[#25282C]"
                  >
                    Skip
                  </button>
                </div>
              </div>
            )}

            {view.feedback_submitted && (
              <div className="ink-card-sage flex items-center gap-2 p-3 text-xs font-bold text-[#25282C]">
                <CheckCircle2 className="h-4 w-4 text-[#368564]" aria-hidden="true" />
                Feedback recorded: <span className="font-mono-dm">{view.feedback_submitted}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
