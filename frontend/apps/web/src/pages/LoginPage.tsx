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

const ROLE_CHIP: Record<string, string> = {
  COMMANDER: 'bg-[#2F70D8] text-white',
  VOLUNTEER: 'bg-[#7057D9] text-white',
  INTERNAL_DEPT: 'bg-[#368564] text-white',
};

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
    <main className="mx-auto max-w-3xl px-4 py-6">
      <div className="ink-card p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="ink-btn flex h-10 w-10 items-center justify-center rounded-xl bg-[#4667E8] text-white">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-lg font-extrabold text-[#25282C]">Authority Staff Login</h1>
            <p className="text-xs text-[#565B63]">
              Commander, Volunteer, or Internal Department PIN login
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="ink-card-sm mt-4 flex items-start gap-2 bg-[#FDE4DF] p-3 text-xs font-semibold text-[#25282C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F06E57]" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-4 grid gap-6 md:grid-cols-12">
          <form onSubmit={handleSubmit} className="space-y-3.5 md:col-span-5">
            <div>
              <label htmlFor="login-actor" className="block text-xs font-bold text-[#25282C]">
                Actor ID
              </label>
              <input
                id="login-actor"
                type="text"
                required
                value={actorId}
                onChange={(e) => setActorId(e.target.value)}
                placeholder="cmd_lead, vol_1, dept_med..."
                className="ink-input font-mono-dm mt-1 w-full px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="login-pin" className="block text-xs font-bold text-[#25282C]">
                PIN
              </label>
              <input
                id="login-pin"
                type="password"
                required
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="••••"
                className="ink-input font-mono-dm mt-1 w-full px-3 py-2.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="ink-btn min-h-[44px] w-full rounded-xl bg-[#4667E8] px-4 py-2.5 text-sm font-bold text-white"
            >
              {loading ? 'Signing in...' : 'Sign in to Authority Node'}
            </button>
          </form>

          <div className="border-t-2 border-dashed border-[#25282C]/25 pt-4 md:col-span-7 md:border-l-2 md:border-t-0 md:pl-6 md:pt-0">
            <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-[#25282C]">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-[#4667E8]" aria-hidden="true" />
                Seeded Demo Actors (1-Click Login)
              </span>
              <span className="font-hand text-base text-[#565B63]">tap to enter</span>
            </div>
            <div className="grid gap-2">
              {DEMO_ACTORS.map((actor) => (
                <button
                  key={actor.actorId}
                  type="button"
                  disabled={loading}
                  onClick={() => void handleQuickLogin(actor.actorId, actor.pin)}
                  className="ink-btn flex min-h-[38px] items-center justify-between gap-2 rounded-xl bg-[#FAF5EA] px-3 py-2 text-left text-xs font-semibold text-[#25282C]"
                >
                  <span>{actor.label}</span>
                  <span
                    className={`font-mono-dm shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      ROLE_CHIP[actor.role] ?? 'bg-[#25282C] text-white'
                    }`}
                  >
                    {actor.role}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
