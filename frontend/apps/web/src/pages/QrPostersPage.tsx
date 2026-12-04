import { Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useIncidents } from '../hooks/useIncidents';

export function QrPostersPage() {
  const { zones } = useIncidents();
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8000';

  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-extrabold text-[#25282C]">
            <span className="hand-underline">Printable QR Zone Posters</span>
          </h1>
          <p className="mt-1 text-xs text-[#565B63]">
            Post in each venue zone so attendees report with zero GPS required
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="ink-btn inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#4667E8] px-4 py-2 text-xs font-bold text-white"
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          Print Posters
        </button>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {zones.map((zone, idx) => {
          const url = `${origin}/sos?zone=${encodeURIComponent(zone.id)}`;
          return (
            <div
              key={zone.id}
              className={`ink-card flex break-inside-avoid flex-col items-center p-5 text-center ${
                idx % 2 === 0 ? 'tilt-left' : 'tilt-right'
              }`}
            >
              <span className="font-mono-dm rounded-full border border-[#25282C] bg-[#7057D9] px-3 py-1 text-[11px] font-medium text-white">
                EventShield Emergency SOS
              </span>
              <h2 className="mt-2.5 text-lg font-extrabold text-[#25282C]">
                {zone.name}
              </h2>
              <p className="font-mono-dm text-xs text-[#565B63]">
                Zone ID: {zone.id} • Sector: {zone.sector}
              </p>
              <div className="my-4 rounded-xl border-2 border-[#25282C] bg-white p-3">
                <QRCodeSVG value={url} size={148} />
              </div>
              <p className="text-xs font-bold text-[#25282C]">
                Scan to report Medical, Fire, or Security
              </p>
              <p className="font-mono-dm mt-1 break-all text-[10px] text-[#565B63]">
                {url}
              </p>
            </div>
          );
        })}
      </div>
    </main>
  );
}
