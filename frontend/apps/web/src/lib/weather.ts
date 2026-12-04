export interface WeatherInfo {
  temperatureC: number;
  windSpeedKmh: number;
  label: string;
  isFallback: boolean;
}

function weatherCodeToLabel(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code <= 3) return 'Partly cloudy';
  if (code <= 48) return 'Fog / Haze';
  if (code <= 67) return 'Rain';
  if (code <= 82) return 'Showers';
  return 'Storm alert';
}

/**
 * Fetches live campus weather from Open-Meteo (no API key required).
 * Falls back cleanly when offline.
 */
export async function fetchCampusWeather(
  lat = 28.6139,
  lon = 77.209
): Promise<WeatherInfo> {
  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,wind_speed_10m,weather_code`
    );
    if (!res.ok) throw new Error('Weather fetch failed');
    const data = await res.json();
    const cur = data.current;
    return {
      temperatureC: Math.round(cur.temperature_2m),
      windSpeedKmh: Math.round(cur.wind_speed_10m),
      label: weatherCodeToLabel(cur.weather_code),
      isFallback: false,
    };
  } catch {
    return {
      temperatureC: 27,
      windSpeedKmh: 9,
      label: 'Offline cached',
      isFallback: true,
    };
  }
}
