import { GARAGES, TOTAL_SPOTS_PER_GARAGE } from './garagesCatalog';
import { ParkingGarage, SpotLockRecord } from './types';

export interface HourlyOccupancyPoint {
  hourLabel: string;
  typicalPct: number;
  livePct: number;
  bookedSpots: number;
}

export interface PeakOccupancySummary {
  maxVal: number;
  peakHour: string;
  avgPct: number;
  uniqueActiveSpots: number;
}

export interface SiteComparisonPoint {
  name: string;
  matin: number;
  midi: number;
  soir: number;
}

const HOURLY_PROFILES: Record<string, number[]> = {
  analakely_independance: [
    18, 32, 62, 86, 92, 88, 74, 65, 82, 89, 85, 76, 58, 42, 28, 20, 14, 10,
  ],
  campus_ankatso: [
    12, 48, 82, 90, 86, 78, 52, 68, 79, 75, 56, 30, 18, 12, 8, 5, 4, 2,
  ],
  anosy_hotel_lac: [
    34, 42, 58, 76, 84, 82, 72, 68, 78, 80, 74, 62, 56, 52, 48, 44, 40, 36,
  ],
  ambodivona_valet: [
    10, 22, 40, 52, 58, 68, 84, 74, 62, 64, 72, 86, 91, 88, 76, 58, 38, 22,
  ],
  ivato_airport_longterm: [
    78, 84, 72, 56, 48, 44, 42, 46, 50, 54, 62, 70, 82, 89, 92, 86, 74, 58,
  ],
};

const HOURS = Array.from({ length: 18 }, (_, i) => i + 6); // 06:00 .. 23:00

const SHORT_SITE_NAMES: Record<string, string> = {
  analakely_independance: 'Analakely',
  campus_ankatso: 'Ankatso',
  anosy_hotel_lac: 'Lac Anosy',
  ambodivona_valet: 'Ambodivona',
  ivato_airport_longterm: 'Ivato',
};

export function buildHourlyOccupancySeries(
  garageId: string,
  activeLocks: SpotLockRecord[],
): HourlyOccupancyPoint[] {
  const baseline =
    HOURLY_PROFILES[garageId] || HOURLY_PROFILES.analakely_independance;

  return HOURS.map((hour, index) => {
    const slotStart = hour * 2;
    const slotEnd = slotStart + 2;
    const bookedSpotsAtHour = new Set(
      activeLocks
        .filter(
          (lock) =>
            lock.status === 'reserved' &&
            lock.startSlot < slotEnd &&
            slotStart < lock.endSlot,
        )
        .map((lock) => lock.spotNumber),
    ).size;

    const livePercent = Math.round(
      (bookedSpotsAtHour / TOTAL_SPOTS_PER_GARAGE) * 100,
    );

    return {
      hourLabel: `${String(hour).padStart(2, '0')}:00`,
      typicalPct: baseline[index] ?? 50,
      livePct: livePercent,
      bookedSpots: bookedSpotsAtHour,
    };
  });
}

export function buildOccupancyPeakSummary(
  hourlyData: HourlyOccupancyPoint[],
  activeLocks: SpotLockRecord[],
): PeakOccupancySummary {
  let maxVal = -1;
  let peakHour = '09:00';
  let sum = 0;

  for (const row of hourlyData) {
    sum += row.typicalPct;
    if (row.typicalPct > maxVal) {
      maxVal = row.typicalPct;
      peakHour = row.hourLabel;
    }
  }

  const avgPct = hourlyData.length ? Math.round(sum / hourlyData.length) : 0;
  const uniqueActiveSpots = new Set(
    activeLocks
      .filter((l) => l.status === 'reserved')
      .map((l) => l.spotNumber),
  ).size;

  return { maxVal, peakHour, avgPct, uniqueActiveSpots };
}

export function buildSiteComparisonSeries(
  garages: ParkingGarage[] = GARAGES,
): SiteComparisonPoint[] {
  return garages.map((garage) => {
    const profile =
      HOURLY_PROFILES[garage.id] || HOURLY_PROFILES.analakely_independance;
    const avgSlice = (start: number, end: number) => {
      const slice = profile.slice(start, end);
      if (!slice.length) return 0;
      return Math.round(slice.reduce((acc, val) => acc + val, 0) / slice.length);
    };

    const shortName =
      SHORT_SITE_NAMES[garage.id] ||
      garage.name.split('—')[0].trim().slice(0, 14);

    return {
      name: shortName,
      matin: avgSlice(2, 6),
      midi: avgSlice(6, 9),
      soir: avgSlice(11, 15),
    };
  });
}
