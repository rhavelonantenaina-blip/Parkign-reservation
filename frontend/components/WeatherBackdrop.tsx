import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Droplets,
  Moon,
  RefreshCw,
  Sun,
  Wind,
} from 'lucide-react';
import { Lang, WeatherTelemetry } from '@backend';

export type WeatherMood =
  | 'clear_day'
  | 'clear_night'
  | 'partly_cloudy'
  | 'overcast_fog'
  | 'rain'
  | 'storm';

export function resolveWeatherMood(weather: WeatherTelemetry | null): WeatherMood {
  if (!weather) return 'partly_cloudy';
  const code = weather.weatherCode;
  if (code >= 95) return 'storm';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || weather.precipitationMm > 0.2) {
    return 'rain';
  }
  if (!weather.isDay && code <= 2) return 'clear_night';
  if (code === 0) return 'clear_day';
  if (code === 1 || code === 2) return 'partly_cloudy';
  return 'overcast_fog';
}

export function WeatherSceneIcon({
  weather,
  className = 'w-5 h-5',
  tone = 'dark',
}: {
  weather: WeatherTelemetry | null;
  className?: string;
  tone?: 'light' | 'dark';
}) {
  if (!weather) {
    return (
      <CloudSun
        className={`${className} ${tone === 'light' ? 'text-amber-300' : 'text-amber-500'}`}
      />
    );
  }
  const code = weather.weatherCode;
  if (code >= 95) {
    return (
      <CloudLightning
        className={`${className} ${tone === 'light' ? 'text-amber-300' : 'text-amber-600'}`}
      />
    );
  }
  if (code >= 61 && code <= 82) {
    return (
      <CloudRain
        className={`${className} ${tone === 'light' ? 'text-sky-300' : 'text-sky-600'}`}
      />
    );
  }
  if (code >= 51 && code <= 57) {
    return (
      <CloudDrizzle
        className={`${className} ${tone === 'light' ? 'text-sky-300' : 'text-sky-500'}`}
      />
    );
  }
  if (code === 45 || code === 48) {
    return (
      <CloudFog
        className={`${className} ${tone === 'light' ? 'text-slate-200' : 'text-slate-500'}`}
      />
    );
  }
  if (code === 3) {
    return (
      <Cloud
        className={`${className} ${tone === 'light' ? 'text-slate-200' : 'text-slate-500'}`}
      />
    );
  }
  if (!weather.isDay) {
    return (
      <Moon
        className={`${className} ${tone === 'light' ? 'text-amber-200' : 'text-slate-700'}`}
      />
    );
  }
  if (code === 0) {
    return (
      <Sun
        className={`${className} ${tone === 'light' ? 'text-amber-300' : 'text-amber-500'}`}
      />
    );
  }
  return (
    <CloudSun
      className={`${className} ${tone === 'light' ? 'text-amber-300' : 'text-amber-500'}`}
    />
  );
}

const MODAL_GRADIENT_BY_MOOD: Record<WeatherMood, string> = {
  clear_day:
    'bg-gradient-to-br from-sky-950/74 via-slate-900/72 to-amber-950/70 backdrop-blur-[2px]',
  clear_night:
    'bg-gradient-to-br from-slate-950/84 via-zinc-900/80 to-sky-950/80 backdrop-blur-[2px]',
  partly_cloudy:
    'bg-gradient-to-br from-slate-900/76 via-sky-950/74 to-zinc-900/78 backdrop-blur-[2px]',
  overcast_fog:
    'bg-gradient-to-br from-slate-900/78 via-zinc-800/76 to-slate-900/82 backdrop-blur-[2px]',
  rain:
    'bg-gradient-to-br from-slate-950/80 via-sky-950/78 to-zinc-900/82 backdrop-blur-[2px]',
  storm:
    'bg-gradient-to-br from-zinc-950/86 via-slate-900/82 to-sky-950/84 backdrop-blur-[2px]',
};

const WORKSPACE_GRADIENT_BY_MOOD: Record<WeatherMood, string> = {
  clear_day:
    'bg-gradient-to-br from-sky-100/85 via-[#f4f7fb] to-amber-50/90 text-zinc-900 border-sky-200/70',
  clear_night:
    'bg-gradient-to-br from-slate-900 via-zinc-900 to-sky-950 text-white border-slate-800',
  partly_cloudy:
    'bg-gradient-to-br from-sky-100/75 via-slate-100 to-stone-100 text-zinc-900 border-zinc-200/90',
  overcast_fog:
    'bg-gradient-to-br from-slate-200/90 via-zinc-200/75 to-stone-200/80 text-zinc-900 border-zinc-300/80',
  rain:
    'bg-gradient-to-br from-slate-800 via-sky-950 to-slate-900 text-white border-slate-700',
  storm:
    'bg-gradient-to-br from-zinc-950 via-slate-900 to-sky-950 text-white border-slate-800',
};

const RAIN_STREAKS = [
  { left: '6%', delay: '0s', height: '72px', opacity: 0.35 },
  { left: '14%', delay: '0.45s', height: '58px', opacity: 0.25 },
  { left: '23%', delay: '0.18s', height: '84px', opacity: 0.4 },
  { left: '32%', delay: '0.72s', height: '64px', opacity: 0.3 },
  { left: '41%', delay: '0.33s', height: '76px', opacity: 0.32 },
  { left: '52%', delay: '0.9s', height: '62px', opacity: 0.28 },
  { left: '63%', delay: '0.12s', height: '88px', opacity: 0.38 },
  { left: '72%', delay: '0.58s', height: '68px', opacity: 0.26 },
  { left: '83%', delay: '0.26s', height: '78px', opacity: 0.34 },
  { left: '92%', delay: '0.81s', height: '60px', opacity: 0.24 },
];

const NIGHT_STARS = [
  { top: '12%', left: '14%', size: 2 },
  { top: '18%', left: '34%', size: 1.5 },
  { top: '10%', left: '56%', size: 2 },
  { top: '22%', left: '78%', size: 1.5 },
  { top: '34%', left: '88%', size: 2 },
  { top: '28%', left: '22%', size: 1.5 },
  { top: '42%', left: '8%', size: 1.5 },
  { top: '16%', left: '91%', size: 2 },
];

export function isDarkWeatherMood(mood: WeatherMood): boolean {
  return mood === 'clear_night' || mood === 'rain' || mood === 'storm';
}

interface WeatherBackdropLayerProps {
  weather: WeatherTelemetry | null;
  variant: 'modal' | 'workspace';
  lang: Lang;
  cityLabel?: string;
  showSkyBadge?: boolean;
}

export function WeatherBackdropLayer({
  weather,
  variant,
  lang,
  cityLabel = 'Antananarivo',
  showSkyBadge = true,
}: WeatherBackdropLayerProps) {
  const isFr = lang === 'fr';
  const mood = resolveWeatherMood(weather);
  const darkSurface = variant === 'modal' || isDarkWeatherMood(mood);

  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 overflow-hidden pointer-events-none select-none ${
        variant === 'modal' ? MODAL_GRADIENT_BY_MOOD[mood] : ''
      }`}
    >
      {/* Solar or Lunar Horizon Glow */}
      {(mood === 'clear_day' || mood === 'partly_cloudy') && (
        <div
          className={`weather-solar-glow absolute -top-24 -right-16 w-[380px] h-[380px] rounded-full blur-3xl ${
            variant === 'modal'
              ? 'bg-amber-300/20'
              : 'bg-amber-300/45'
          }`}
        />
      )}

      {mood === 'clear_night' && (
        <>
          <div className="weather-solar-glow absolute -top-20 right-12 w-72 h-72 rounded-full blur-3xl bg-sky-300/15" />
          {NIGHT_STARS.map((star, idx) => (
            <span
              key={idx}
              className="absolute rounded-full bg-white/75"
              style={{
                top: star.top,
                left: star.left,
                width: `${star.size}px`,
                height: `${star.size}px`,
              }}
            />
          ))}
        </>
      )}

      {mood === 'storm' && (
        <div className="weather-solar-glow absolute -top-20 left-1/3 w-96 h-72 rounded-full blur-3xl bg-sky-400/15" />
      )}

      {/* Drifting Architectural Cloud Bands */}
      {mood !== 'clear_day' && mood !== 'clear_night' && (
        <>
          <div
            className={`weather-cloud-slow absolute -top-12 -left-16 w-[55%] h-52 rounded-full blur-3xl ${
              darkSurface ? 'bg-sky-200/10' : 'bg-white/75'
            }`}
          />
          <div
            className={`weather-cloud-reverse absolute top-16 -right-16 w-[52%] h-56 rounded-full blur-3xl ${
              darkSurface ? 'bg-slate-300/10' : 'bg-white/65'
            }`}
          />
        </>
      )}

      {mood === 'overcast_fog' && (
        <div
          className={`weather-cloud-slow absolute bottom-0 inset-x-0 h-44 blur-2xl ${
            darkSurface ? 'bg-slate-400/10' : 'bg-white/60'
          }`}
        />
      )}

      {/* Animated Rain Streaks for Rain / Drizzle / Storm */}
      {(mood === 'rain' || mood === 'storm') && (
        <div className="absolute inset-0 overflow-hidden opacity-85">
          {RAIN_STREAKS.map((drop, index) => (
            <span
              key={drop.left}
              className={`${
                index % 2 === 0 ? 'weather-rain-layer' : 'weather-rain-layer-slow'
              } absolute -top-20 w-[1.5px] rounded-full bg-gradient-to-b from-transparent via-sky-200/80 to-sky-100/20`}
              style={{
                left: drop.left,
                height: drop.height,
                opacity: drop.opacity,
                animationDelay: drop.delay,
              }}
            />
          ))}
        </div>
      )}

      {/* Discreet Live Sky Readout in Background Corner (Modal Overlay) */}
      {variant === 'modal' && showSkyBadge && weather && (
        <div className="hidden md:flex fixed bottom-6 left-7 z-0 items-center gap-3.5 text-white/90 drop-shadow-xs">
          <div className="w-10 h-10 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 flex items-center justify-center shrink-0">
            <WeatherSceneIcon weather={weather} tone="light" className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-medium text-white/95">
              <span className="font-mono tabular-nums text-base font-bold">
                {weather.temperatureC}°C
              </span>
              <span aria-hidden="true" className="text-white/40">
                ·
              </span>
              <span>{isFr ? weather.conditionFr : weather.conditionEn}</span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-white/70 font-mono tabular-nums">
              <span>{cityLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{weather.windKmh} km/h</span>
              <span aria-hidden="true">·</span>
              <span>{weather.precipitationMm} mm</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface SpotWeatherCanvasProps {
  lang: Lang;
  weather: WeatherTelemetry | null;
  weatherLoading: boolean;
  onRefreshWeather?: () => void;
  garageName: string;
  isCoveredGarage: boolean;
  children: React.ReactNode;
}

export function SpotWeatherCanvas({
  lang,
  weather,
  weatherLoading,
  onRefreshWeather,
  garageName,
  isCoveredGarage,
  children,
}: SpotWeatherCanvasProps) {
  const isFr = lang === 'fr';
  const mood = resolveWeatherMood(weather);
  const isDark = isDarkWeatherMood(mood);

  return (
    <div
      className={`relative rounded-[28px] border overflow-hidden p-3.5 sm:p-5 lg:p-6 transition-colors duration-500 ${WORKSPACE_GRADIENT_BY_MOOD[mood]}`}
    >
      <WeatherBackdropLayer
        weather={weather}
        variant="workspace"
        lang={lang}
        cityLabel={garageName}
        showSkyBadge={false}
      />

      {/* Ambient Weather Strip Embedded in the Sky Canvas Above Reservation Cards */}
      <div
        className={`relative z-10 mb-4 px-1 flex flex-wrap items-center justify-between gap-2 text-xs ${
          isDark ? 'text-white/90' : 'text-zinc-700'
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <WeatherSceneIcon
              weather={weather}
              tone={isDark ? 'light' : 'dark'}
              className="w-4 h-4"
            />
            <span>
              {isFr ? 'Météo sur place' : 'Site weather'}
            </span>
          </span>

          {weather ? (
            <>
              <span aria-hidden="true" className="opacity-40">
                ·
              </span>
              <span className="font-mono tabular-nums font-bold">
                {weather.temperatureC}°C
              </span>
              <span aria-hidden="true" className="opacity-40">
                ·
              </span>
              <span>{isFr ? weather.conditionFr : weather.conditionEn}</span>
              <span aria-hidden="true" className="hidden sm:inline opacity-40">
                ·
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 font-mono tabular-nums opacity-85">
                <Wind className="w-3.5 h-3.5" />
                {weather.windKmh} km/h
              </span>
              <span aria-hidden="true" className="hidden sm:inline opacity-40">
                ·
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 font-mono tabular-nums opacity-85">
                <Droplets className="w-3.5 h-3.5" />
                {weather.precipitationMm} mm
              </span>
              {(mood === 'rain' || mood === 'storm') && isCoveredGarage && (
                <>
                  <span aria-hidden="true" className="hidden md:inline opacity-40">
                    ·
                  </span>
                  <span className="hidden md:inline font-medium text-lime-300">
                    {isFr
                      ? 'Parking couvert recommandé'
                      : 'Covered bays ideal for rain'}
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="opacity-70">
              {isFr ? 'Synchronisation météo Antananarivo…' : 'Syncing Antananarivo weather…'}
            </span>
          )}
        </div>

        {onRefreshWeather && (
          <button
            type="button"
            onClick={onRefreshWeather}
            disabled={weatherLoading}
            aria-label={isFr ? 'Actualiser la météo' : 'Refresh weather'}
            className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-lg transition-colors min-h-[32px] ${
              isDark
                ? 'hover:bg-white/10 text-white/80 hover:text-white'
                : 'hover:bg-black/5 text-zinc-600 hover:text-zinc-950'
            }`}
          >
            <RefreshCw
              className={`w-3 h-3 ${weatherLoading ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">
              {isFr ? 'Actualiser' : 'Refresh'}
            </span>
          </button>
        )}
      </div>

      <div className="relative z-10">{children}</div>
    </div>
  );
}
