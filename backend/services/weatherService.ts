import { Lang } from '../domain/types';

export type RoadConditionLevel = 'optimal' | 'caution' | 'alert';

export interface WeatherTelemetry {
  temperatureC: number;
  windKmh: number;
  humidityPct: number;
  precipitationMm: number;
  weatherCode: number;
  isDay: boolean;
  conditionFr: string;
  conditionEn: string;
  roadLevel: RoadConditionLevel;
  advisoryFr: string;
  advisoryEn: string;
  fetchedAtIso: string;
}

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: number;
    relative_humidity_2m?: number;
    precipitation?: number;
    rain?: number;
    weather_code?: number;
    wind_speed_10m?: number;
    is_day?: number;
  };
}

function describeWmoCode(
  code: number,
  lang: Lang,
): string {
  const isFr = lang === 'fr';
  if (code === 0) return isFr ? 'Ciel dégagé' : 'Clear sky';
  if (code === 1 || code === 2) return isFr ? 'Peu nuageux' : 'Partly cloudy';
  if (code === 3) return isFr ? 'Ciel couvert' : 'Overcast';
  if (code === 45 || code === 48) return isFr ? 'Brouillard matinal' : 'Morning fog';
  if (code >= 51 && code <= 57) return isFr ? 'Bruine légère' : 'Light drizzle';
  if (code >= 61 && code <= 65) return isFr ? 'Pluie modérée' : 'Moderate rain';
  if (code >= 80 && code <= 82) return isFr ? 'Averses passagères' : 'Passing showers';
  if (code >= 95) return isFr ? 'Orage localisé' : 'Local thunderstorm';
  return isFr ? 'Temps variable' : 'Variable conditions';
}

function evaluateRoadAdvisory(
  code: number,
  precipitationMm: number,
  windKmh: number,
): { level: RoadConditionLevel; fr: string; en: string } {
  if (code >= 95 || precipitationMm >= 2.5 || code === 65 || code === 82) {
    return {
      level: 'alert',
      fr: 'Chaussée glissante · Trafic ralenti (parking couvert conseillé)',
      en: 'Slippery roads · Slow traffic (covered garage recommended)',
    };
  }
  if (
    precipitationMm > 0 ||
    (code >= 45 && code <= 81) ||
    windKmh >= 32
  ) {
    return {
      level: 'caution',
      fr: 'Humidité / visibilité réduite · Prévoyez +10 min',
      en: 'Damp roads / reduced visibility · Allow +10 min',
    };
  }
  return {
    level: 'optimal',
    fr: 'Chaussée sèche · Conditions de circulation fluides',
    en: 'Dry roads · Smooth driving conditions',
  };
}

export async function fetchAntananarivoWeather(
  latitude = -18.8792,
  longitude = 47.5079,
): Promise<WeatherTelemetry> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', latitude.toFixed(4));
  url.searchParams.set('longitude', longitude.toFixed(4));
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m,is_day',
  );
  url.searchParams.set('timezone', 'Indian/Antananarivo');

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Open-Meteo HTTP ${response.status}`);
  }

  const payload = (await response.json()) as OpenMeteoResponse;
  const cur = payload.current;
  if (!cur || typeof cur.temperature_2m !== 'number') {
    throw new Error('Weather payload incomplete');
  }

  const weatherCode = Number(cur.weather_code ?? 0);
  const precipitationMm = Number(cur.precipitation ?? cur.rain ?? 0);
  const windKmh = Math.round(Number(cur.wind_speed_10m ?? 0));
  const road = evaluateRoadAdvisory(weatherCode, precipitationMm, windKmh);

  return {
    temperatureC: Math.round(cur.temperature_2m),
    windKmh,
    humidityPct: Math.round(Number(cur.relative_humidity_2m ?? 0)),
    precipitationMm: Number(precipitationMm.toFixed(1)),
    weatherCode,
    isDay: Number(cur.is_day ?? 1) === 1,
    conditionFr: describeWmoCode(weatherCode, 'fr'),
    conditionEn: describeWmoCode(weatherCode, 'en'),
    roadLevel: road.level,
    advisoryFr: road.fr,
    advisoryEn: road.en,
    fetchedAtIso: new Date().toISOString(),
  };
}
