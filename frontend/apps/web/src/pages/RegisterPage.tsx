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
      <div className="ink-card p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <span className="ink-btn flex h-10 w-10 items-center justify-center rounded-xl bg-[#4667E8] text-white">
            <UserPlus className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-lg font-extrabold text-[#25282C]">
              Attendee Safety Check-In
            </h1>
            <p className="font-mono-dm text-[11px] text-[#565B63]">
              Zone {zone} • Phone attached privately for responders only
            </p>
          </div>
        </div>

        <div className="ink-card-sage mt-4 flex items-start gap-2.5 p-3 text-xs text-[#25282C]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#368564]" aria-hidden="true" />
          <p>
            <strong>Privacy guarantee:</strong> Your contact phone is stored separately
            from the core emergency packet and revealed only to the Commander and the
            assigned Volunteer.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="ink-card-sm mt-3 flex items-start gap-2 bg-[#FDE4DF] p-3 text-xs font-semibold text-[#25282C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F06E57]" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label htmlFor="reg-name" className="block text-xs font-bold text-[#25282C]">
              Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aarav Sharma"
              className="ink-input mt-1 w-full px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="reg-phone" className="block text-xs font-bold text-[#25282C]">
              Mobile Phone (for responder callback)
            </label>
            <input
              id="reg-phone"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="ink-input mt-1 w-full px-3 py-2.5 text-sm"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border-2 border-[#25282C]/35 bg-[#FAF5EA] p-3 text-xs text-[#25282C]">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#4667E8]"
            />
            <span>
              I consent to sharing my phone number with verified EventShield
              responders during an emergency, automatically purged after the event.
            </span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="ink-btn min-h-[46px] w-full rounded-xl bg-[#4667E8] px-4 py-2.5 text-sm font-bold text-white"
          >
            {submitting ? 'Saving...' : 'Save Contact & Continue to SOS'}
          </button>
        </form>

        <div className="mt-4 border-t-2 border-dashed border-[#25282C]/25 pt-3 text-center">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleAnonymous()}
            className="text-xs font-bold text-[#4667E8] underline hover:text-[#25282C]"
          >
            {t('reportAnon')}
          </button>
          <p className="font-hand mt-1 text-base text-[#565B63]">
            Registered reporters help responders reach you faster.
          </p>
        </div>
      </div>
    </main>
  );
}
