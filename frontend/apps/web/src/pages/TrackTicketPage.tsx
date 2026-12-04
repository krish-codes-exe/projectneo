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
    <main className="mx-auto max-w-lg px-4 py-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-lg font-bold text-slate-900">
          Public Ticket Tracker (No Login)
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Privacy-preserving status view. Personal details and responder identities
          are never exposed.
        </p>

        <form onSubmit={handleLookup} className="mt-4 flex gap-2">
          <input
            type="text"
            value={inputId}
            onChange={(e) => setInputId(e.target.value)}
            placeholder="Enter Ticket ID..."
            className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Search className="h-4 w-4" />
            Track
          </button>
        </form>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {view && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-blue-700">
                  {view.zone} • {view.type.replace(/_/g, ' ')}
                </span>
                <button
                  type="button"
                  onClick={() => void fetchStatus(view.ticket_id)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
              <div className="mt-2 text-xl font-extrabold text-slate-900">
                {view.status_label}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                State: <code>{view.status}</code> • Received:{' '}
                {new Date(view.ts_authority).toLocaleTimeString()}
              </div>
            </div>

            {view.call_112_nudge && (
              <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <div>
                  <strong>Life-threatening emergency?</strong> Call <strong>112</strong>{' '}
                  directly if immediate ambulance, police, or fire assistance is needed.
                </div>
              </div>
            )}

            {view.awaiting_feedback && !view.feedback_submitted && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h2 className="text-sm font-bold text-slate-900">
                  Was your issue resolved?
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Your advisory feedback helps the commander verify before closing.
                </p>
                <input
                  type="text"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Optional comment..."
                  className="mt-2.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={feedbackBusy}
                    onClick={() => void handleFeedback('YES_RESOLVED')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    Yes, resolved
                  </button>
                  <button
                    type="button"
                    disabled={feedbackBusy}
                    onClick={() => void handleFeedback('NO_STILL_NEED_HELP')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                    No, still need help
                  </button>
                  <button
                    type="button"
                    disabled={feedbackBusy}
                    onClick={() => void handleFeedback('SKIP')}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                  >
                    Skip
                  </button>
                </div>
              </div>
            )}

            {view.feedback_submitted && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                Feedback recorded: {view.feedback_submitted}
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
