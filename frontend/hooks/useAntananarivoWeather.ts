import { useCallback, useEffect, useState } from 'react';
import { fetchAntananarivoWeather, WeatherTelemetry } from '@backend';

export function useAntananarivoWeather(latitude: number, longitude: number) {
  const [weather, setWeather] = useState<WeatherTelemetry | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAntananarivoWeather(latitude, longitude);
      setWeather(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Weather service unavailable',
      );
    } finally {
      setLoading(false);
    }
  }, [latitude, longitude]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return { weather, loading, error, refresh };
}
