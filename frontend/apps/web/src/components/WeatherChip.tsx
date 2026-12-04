import { CloudSun, Wind } from 'lucide-react';
import type { WeatherInfo } from '../lib/weather';

export function WeatherChip({ weather }: { weather: WeatherInfo | null }) {
  if (!weather) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-500">
        <CloudSun className="h-3.5 w-3.5" />
        Loading weather...
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 shadow-xs">
      <CloudSun className="h-4 w-4 text-blue-600" />
      <span>
        {weather.temperatureC}°C • {weather.label}
      </span>
      <span className="inline-flex items-center gap-1 text-slate-500">
        <Wind className="h-3 w-3" />
        {weather.windSpeedKmh} km/h
      </span>
    </span>
  );
}
