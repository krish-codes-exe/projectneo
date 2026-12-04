import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, KeyRound, Shield } from 'lucide-react';
import { useEventShield } from '../hooks/useEventShield';

const DEMO_ACTORS = [
  { actorId: 'cmd_lead', pin: '1111', label: 'Commander Lead (cmd_lead • PIN 1111)', role: 'COMMANDER' },
  { actorId: 'vol_1', pin: '2222', label: 'Volunteer Asha — GATE_3 (vol_1 • PIN 2222)', role: 'VOLUNTEER' },
  { actorId: 'vol_2', pin: '2222', label: 'Volunteer Kabir — MAIN_STAGE (vol_2 • PIN 2222)', role: 'VOLUNTEER' },
  { actorId: 'vol_3', pin: '2222', label: 'Volunteer Meera — FOOD_COURT (vol_3 • PIN 2222)', role: 'VOLUNTEER' },
  { actorId: 'dept_med', pin: '3333', label: 'Medical Team — MEDICAL_TENT (dept_med • PIN 3333)', role: 'INTERNAL_DEPT' },
  { actorId: 'dept_sec', pin: '3333', label: 'Security/IT — BACKSTAGE (dept_sec • PIN 3333)', role: 'INTERNAL_DEPT' },
];

export function LoginPage() {
  const { signInActor } = useEventShield();
  const navigate = useNavigate();
  const [actorId, setActorId] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function routeByRole(role: string) {
    if (role === 'COMMANDER') navigate('/dashboard');
    else if (role === 'VOLUNTEER' || role === 'INTERNAL_DEPT') navigate('/responder');
    else navigate('/sos');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const sess = await signInActor(actorId, pin);
      routeByRole(sess.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleQuickLogin(demoActorId: string, demoPin: string) {
    setLoading(true);
    setError(null);
    try {
      const sess = await signInActor(demoActorId, demoPin);
      routeByRole(sess.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <KeyRound className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Authority Staff Login</h1>
            <p className="text-xs text-slate-500">
              Commander, Volunteer, or Internal Department PIN login
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Actor ID
            </label>
            <input
              type="text"
              required
              value={actorId}
              onChange={(e) => setActorId(e.target.value)}
              placeholder="cmd_lead, vol_1, dept_med..."
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              PIN
            </label>
            <input
              type="password"
              required
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="••••"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign in to Authority Node'}
          </button>
        </form>

        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <Shield className="h-3.5 w-3.5 text-blue-600" />
            <span>Seeded Demo Actors (1-Click Login)</span>
          </div>
          <div className="grid gap-2">
            {DEMO_ACTORS.map((actor) => (
              <button
                key={actor.actorId}
                type="button"
                disabled={loading}
                onClick={() => void handleQuickLogin(actor.actorId, actor.pin)}
                className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
              >
                {actor.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
