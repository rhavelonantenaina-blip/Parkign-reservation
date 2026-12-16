import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildHourlyOccupancySeries,
  buildOccupancyPeakSummary,
  buildSiteComparisonSeries,
  Lang,
  ParkingGarage,
  SpotLockRecord,
  TOTAL_SPOTS_PER_GARAGE,
} from '@backend';

interface OccupancyStatsChartProps {
  lang: Lang;
  garages?: ParkingGarage[];
  selectedGarage: ParkingGarage;
  reservationDate: string;
  activeLocks: SpotLockRecord[];
  mode?: 'site' | 'comparison';
  onModeChange?: (mode: 'site' | 'comparison') => void;
}

export function OccupancyStatsChart({
  lang,
  garages,
  selectedGarage,
  reservationDate,
  activeLocks,
  mode,
  onModeChange,
}: OccupancyStatsChartProps) {
  const [internalMode, setInternalMode] = useState<'site' | 'comparison'>('site');
  const chartMode = mode ?? internalMode;
  const setChartMode = (next: 'site' | 'comparison') => {
    setInternalMode(next);
    onModeChange?.(next);
  };
  const isFr = lang === 'fr';

  const hourlyData = useMemo(
    () => buildHourlyOccupancySeries(selectedGarage.id, activeLocks),
    [selectedGarage.id, activeLocks],
  );

  const peakSummary = useMemo(
    () => buildOccupancyPeakSummary(hourlyData, activeLocks),
    [hourlyData, activeLocks],
  );

  const comparisonData = useMemo(
    () => buildSiteComparisonSeries(garages),
    [garages],
  );

  return (
    <div className="bg-white border border-zinc-200/80 rounded-[28px] p-5 sm:p-6 space-y-6 shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-zinc-900">
            {isFr
              ? 'Statistiques d’occupation et heures de pointe à Antananarivo'
              : 'Antananarivo Occupancy & Peak-Hour Statistics'}
          </h2>
          <p className="text-xs text-zinc-500 mt-1">
            {chartMode === 'site'
              ? isFr
                ? `${selectedGarage.name} · Profil horaire typique et réservations en direct du ${reservationDate}`
                : `${selectedGarage.name} · Typical hourly curve and live bookings for ${reservationDate}`
              : isFr
                ? `Comparaison des taux moyens d’occupation sur les ${comparisonData.length} sites actifs`
                : `Comparison of average occupancy rates across all ${comparisonData.length} active sites`}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-full self-start">
          <button
            type="button"
            onClick={() => setChartMode('site')}
            className={`px-4 py-2 min-h-[36px] text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'site'
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            {isFr ? 'Site sélectionné' : 'Selected site'}
          </button>
          <button
            type="button"
            onClick={() => setChartMode('comparison')}
            className={`px-4 py-2 min-h-[36px] text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'comparison'
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            {isFr ? 'Comparatif des 5 sites' : '5-site comparison'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 border border-zinc-200/80 rounded-2xl bg-[#f6f6f4]">
        <div className="px-4 py-3">
          <div className="text-xs text-zinc-500">
            {isFr ? 'Heure de pointe prévue' : 'Forecast peak hour'}
          </div>
          <div className="mt-1 font-mono tabular-nums text-lg font-bold text-zinc-900">
            {peakSummary.peakHour} ({peakSummary.maxVal}%)
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-xs text-zinc-500">
            {isFr ? 'Occupation moyenne (06:00–23:00)' : 'Average occupancy (06:00–23:00)'}
          </div>
          <div className="mt-1 font-mono tabular-nums text-lg font-bold text-zinc-900">
            {peakSummary.avgPct}%
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-xs text-zinc-500">
            {isFr
              ? `Places réservées en direct (${reservationDate})`
              : `Live reserved spots (${reservationDate})`}
          </div>
          <div className="mt-1 font-mono tabular-nums text-lg font-bold text-emerald-700">
            {peakSummary.uniqueActiveSpots} / {TOTAL_SPOTS_PER_GARAGE}
          </div>
        </div>
      </div>

      <div className="w-full h-[280px] sm:h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          {chartMode === 'site' ? (
            <AreaChart
              data={hourlyData}
              margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
            >
              <defs>
                <linearGradient id="typicalFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#71717a" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#71717a" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="liveFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#16a34a" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#16a34a" stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
              <XAxis
                dataKey="hourLabel"
                tick={{ fontSize: 11, fill: '#52525b' }}
                tickLine={false}
                axisLine={{ stroke: '#e4e4e7' }}
              />
              <YAxis
                domain={[0, 100]}
                tickFormatter={(v: number) => `${v}%`}
                tick={{ fontSize: 11, fill: '#52525b' }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #e4e4e7',
                  borderRadius: '12px',
                  fontSize: '12px',
                  boxShadow: '0 6px 18px rgba(17, 24, 39, 0.08)',
                }}
                formatter={(value, name) => [
                  `${value ?? 0}%`,
                  String(name ?? ''),
                ]}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
              <ReferenceLine
                y={80}
                stroke="#dc2626"
                strokeDasharray="4 4"
                label={{
                  value: isFr ? 'Seuil critique (80%)' : 'Peak threshold (80%)',
                  position: 'insideTopRight',
                  fill: '#dc2626',
                  fontSize: 11,
                }}
              />
              <Area
                type="monotone"
                dataKey="typicalPct"
                name={isFr ? 'Affluence typique (%)' : 'Typical occupancy (%)'}
                stroke="#71717a"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#typicalFill)"
              />
              <Area
                type="monotone"
                dataKey="livePct"
                name={isFr ? 'Réservations en direct (%)' : 'Live bookings (%)'}
                stroke="#16a34a"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#liveFill)"
              />
            </AreaChart>
          ) : (
            <BarChart
              data={comparisonData}
              margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 12, fill: '#18181b' }}
                tickLine={false}
                axisLine={{ stroke: '#e4e4e7' }}
              />
              <YAxis
                domain={[0, 100]}
                tickFormatter={(v: number) => `${v}%`}
                tick={{ fontSize: 11, fill: '#52525b' }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #e4e4e7',
                  borderRadius: '12px',
                  fontSize: '12px',
                  boxShadow: '0 6px 18px rgba(17, 24, 39, 0.08)',
                }}
                formatter={(value, name) => [
                  `${value ?? 0}%`,
                  String(name ?? ''),
                ]}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
              <Bar
                dataKey="matin"
                name={isFr ? 'Matin (08:00–11:00)' : 'Morning (08:00–11:00)'}
                fill="#16a34a"
                radius={[6, 6, 0, 0]}
              />
              <Bar
                dataKey="midi"
                name={isFr ? 'Midi (12:00–14:00)' : 'Midday (12:00–14:00)'}
                fill="#71717a"
                radius={[6, 6, 0, 0]}
              />
              <Bar
                dataKey="soir"
                name={isFr ? 'Soir (17:00–20:00)' : 'Evening (17:00–20:00)'}
                fill="#111827"
                radius={[6, 6, 0, 0]}
              />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
