import { useEffect, useState } from 'react';
import { fetchCampusWeather, type WeatherInfo } from '../lib/weather';

export function useWeather() {
  const [weather, setWeather] = useState<WeatherInfo | null>(null);

  useEffect(() => {
    let active = true;
    void fetchCampusWeather().then((data) => {
      if (active) setWeather(data);
    });
    return () => {
      active = false;
    };
  }, []);

  return weather;
}
