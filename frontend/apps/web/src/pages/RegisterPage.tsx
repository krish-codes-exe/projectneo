import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, UserPlus, AlertCircle } from 'lucide-react';
import { useEventShield } from '../hooks/useEventShield';

const PHONE_PATTERN = /^[+]?[\d\s-]{7,15}$/;

export function RegisterPage() {
  const { registerAttendee, signInAnonymous, t } = useEventShield();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const zone = searchParams.get('zone') || 'GATE_1';

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!PHONE_PATTERN.test(phone.trim())) {
      setError('Please enter a valid phone number (7–15 digits).');
      return;
    }
    if (!consent) {
      setError('You must agree to the privacy notice before registering.');
      return;
    }

    setSubmitting(true);
    try {
      await registerAttendee({
        name: name.trim(),
        phone: phone.trim(),
        consentGiven: consent,
      });
      navigate(`/sos?zone=${encodeURIComponent(zone)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAnonymous() {
    setSubmitting(true);
    setError(null);
    try {
      await signInAnonymous();
      navigate(`/sos?zone=${encodeURIComponent(zone)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Anonymous sign-in failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-md px-4 py-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <UserPlus className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Attendee Safety Check-In
            </h1>
            <p className="text-xs text-slate-500">
              Zone {zone} • Phone is attached privately for responders only
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/70 p-3 text-xs text-blue-900">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
          <p>
            <strong>Privacy guarantee:</strong> Your contact phone is stored separately
            from the core emergency packet and revealed only to the Commander and the
            assigned Volunteer.
          </p>
        </div>

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Full Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aarav Sharma"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Mobile Phone (for responder callback)
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <span>
              I consent to sharing my phone number with verified EventShield
              responders during an emergency, automatically purged after the event.
            </span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[46px] w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
          >
            {submitting ? 'Saving...' : 'Save Contact & Continue to SOS'}
          </button>
        </form>

        <div className="mt-4 border-t border-slate-100 pt-3 text-center">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleAnonymous()}
            className="text-xs font-medium text-slate-500 underline hover:text-slate-700"
          >
            {t('reportAnon')}
          </button>
          <p className="mt-1 text-[11px] text-slate-400">
            Registered reporters help responders reach you faster.
          </p>
        </div>
      </div>
    </main>
  );
}
