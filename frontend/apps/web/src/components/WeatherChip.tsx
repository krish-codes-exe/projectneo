import { CloudSun, Wind } from 'lucide-react';
import type { WeatherInfo } from '../lib/weather';

export function WeatherChip({ weather }: { weather: WeatherInfo | null }) {
  if (!weather) {
    return (
      <span className="font-mono-dm inline-flex items-center gap-1.5 rounded-full border border-[#25282C] bg-[#FFFDF8] px-3 py-1 text-xs text-[#565B63]">
        <CloudSun className="h-3.5 w-3.5" aria-hidden="true" />
        Loading weather...
      </span>
    );
  }

  return (
    <span className="ink-card-sm font-mono-dm inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium text-[#25282C]">
      <CloudSun className="h-4 w-4 text-[#4667E8]" aria-hidden="true" />
      <span>
        {weather.temperatureC}°C • {weather.label}
      </span>
      <span className="inline-flex items-center gap-1 text-[#565B63]">
        <Wind className="h-3 w-3" aria-hidden="true" />
        {weather.windSpeedKmh} km/h
      </span>
    </span>
  );
}
