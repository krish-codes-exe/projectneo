import { Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useIncidents } from '../hooks/useIncidents';

export function QrPostersPage() {
  const { zones } = useIncidents();
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8000';

  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-5 flex items-center justify-between print:hidden">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Printable QR Zone Posters
          </h1>
          <p className="text-xs text-slate-500">
            Post in each venue zone so attendees report with zero GPS required
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Printer className="h-4 w-4" />
          Print Posters
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {zones.map((zone) => {
          const url = `${origin}/sos?zone=${encodeURIComponent(zone.id)}`;
          return (
            <div
              key={zone.id}
              className="flex break-inside-avoid flex-col items-center rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm"
            >
              <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
                EventShield Emergency SOS
              </span>
              <h2 className="mt-2 text-lg font-extrabold text-slate-900">
                {zone.name}
              </h2>
              <p className="text-xs text-slate-500">
                Zone ID: {zone.id} • Sector: {zone.sector}
              </p>
              <div className="my-4 rounded-xl border border-slate-200 bg-white p-3">
                <QRCodeSVG value={url} size={148} />
              </div>
              <p className="text-xs font-semibold text-slate-700">
                Scan to report Medical, Fire, or Security
              </p>
              <p className="mt-1 break-all font-mono text-[10px] text-slate-400">
                {url}
              </p>
            </div>
          );
        })}
      </div>
    </main>
  );
}
