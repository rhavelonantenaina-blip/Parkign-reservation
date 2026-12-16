import { GarageFilterCriteria, ParkingGarage, PriceRangePresetId } from './types';

export const MAX_SIMULTANEOUS_SPOTS = 3;
export const TOTAL_SPOTS_PER_GARAGE = 30;
export const SERVICE_FEE_RATE = 0.08;

/**
 * 5 établissements initiaux à Antananarivo (Madagascar).
 * Fusionnés en direct avec les parkings créés ou modifiés depuis le Backoffice Firestore.
 */
export const GARAGES: ParkingGarage[] = [
  {
    id: 'analakely_independance',
    name: 'Esplanade Analakely — Indépendance',
    city: 'Antananarivo 101',
    address: "Avenue de l'Indépendance, Analakely, Antananarivo",
    category: 'garage',
    latitude: -18.9082,
    longitude: 47.5236,
    hourlyRate: 3000,
    totalSpots: TOTAL_SPOTS_PER_GARAGE,
    evChargers: true,
    covered: true,
    hours: '06:00 – 23:30',
    descriptionFr:
      'Parking central au cœur d’Analakely pour les bureaux, commerces et rendez-vous professionnels du centre-ville.',
    descriptionEn:
      'Central parking facility in downtown Analakely for offices, shops, and business commuters.',
    status: 'active',
  },
  {
    id: 'campus_ankatso',
    name: 'Campus Ankatso — Université',
    city: 'Antananarivo 101',
    address: 'Campus Universitaire Ankatso, Ambohidempona, Antananarivo',
    category: 'campus',
    latitude: -18.9147,
    longitude: 47.5494,
    hourlyRate: 1500,
    totalSpots: TOTAL_SPOTS_PER_GARAGE,
    evChargers: false,
    covered: false,
    hours: '06:00 – 21:00',
    descriptionFr:
      'Zone de stationnement sécurisée du pôle universitaire d’Ankatso pour étudiants, enseignants et visiteurs.',
    descriptionEn:
      'Dedicated campus parking lot at Ankatso University for students, faculty, and visitors.',
    status: 'active',
  },
  {
    id: 'anosy_hotel_lac',
    name: 'Parking Lac Anosy — Hôtel & Congrès',
    city: 'Antananarivo 101',
    address: 'Rue Pierre Stibbe, Anosy, Antananarivo',
    category: 'hotel',
    latitude: -18.9173,
    longitude: 47.5194,
    hourlyRate: 4000,
    totalSpots: TOTAL_SPOTS_PER_GARAGE,
    evChargers: true,
    covered: true,
    hours: '24/7',
    descriptionFr:
      'Stationnement souterrain gardé face au Lac Anosy, idéal pour les séjours hôteliers et conférences.',
    descriptionEn:
      'Guarded underground hotel parking overlooking Lake Anosy for guests and conferences.',
    status: 'active',
  },
  {
    id: 'ambodivona_valet',
    name: 'Tana Water Front — Voiturier',
    city: 'Antananarivo 101',
    address: 'Rue Ravoninahitriniarivo, Ambodivona, Antananarivo',
    category: 'valet',
    latitude: -18.8981,
    longitude: 47.5278,
    hourlyRate: 3500,
    totalSpots: TOTAL_SPOTS_PER_GARAGE,
    evChargers: true,
    covered: true,
    hours: '07:00 – 23:30',
    descriptionFr:
      'Service voiturier rapide à Ambodivona pour centres commerciaux, restaurants et événements en soirée.',
    descriptionEn:
      'Express valet parking at Ambodivona for commercial centers, dining, and evening events.',
    status: 'active',
  },
  {
    id: 'ivato_airport_longterm',
    name: "Aéroport d'Ivato — Longue Durée",
    city: 'Ivato 105',
    address: "Route de l'Aéroport International, Ivato, Antananarivo",
    category: 'airport',
    latitude: -18.7969,
    longitude: 47.4788,
    hourlyRate: 2500,
    totalSpots: TOTAL_SPOTS_PER_GARAGE,
    evChargers: true,
    covered: false,
    hours: '24/7',
    descriptionFr:
      'Parking longue durée à proximité immédiate du terminal d’Ivato avec suivi par numéro de confirmation unique.',
    descriptionEn:
      'Long-term parking steps from Ivato International Terminal with unique e-receipt tracking.',
    status: 'active',
  },
];

export const MAX_CATALOG_HOURLY_RATE = 4500;
export const MIN_CATALOG_HOURLY_RATE = 1500;

export const ARIARY_PRICE_RANGES: Array<{
  id: PriceRangePresetId;
  min: number;
  max: number;
  labelFr: string;
  labelEn: string;
}> = [
  { id: 'all', min: 0, max: Number.POSITIVE_INFINITY, labelFr: 'Tous les tarifs', labelEn: 'All rates' },
  { id: 'eco', min: 0, max: 2500, labelFr: '≤ 2 500 Ar/h', labelEn: '≤ 2,500 Ar/h' },
  { id: 'mid', min: 2500, max: 3500, labelFr: '2 500 – 3 500 Ar/h', labelEn: '2,500 – 3,500 Ar/h' },
  { id: 'premium', min: 3501, max: Number.POSITIVE_INFINITY, labelFr: '> 3 500 Ar/h', labelEn: '> 3,500 Ar/h' },
];

export function mergeCatalogWithCloudGarages(
  cloudGarages: ParkingGarage[],
  includeMaintenance = false,
): ParkingGarage[] {
  const byId = new Map<string, ParkingGarage>();
  for (const base of GARAGES) {
    byId.set(base.id, { ...base, status: base.status ?? 'active' });
  }
  for (const remote of cloudGarages) {
    byId.set(remote.id, {
      ...remote,
      totalSpots: TOTAL_SPOTS_PER_GARAGE,
      status: remote.status ?? 'active',
    });
  }
  const merged = Array.from(byId.values());
  return includeMaintenance
    ? merged
    : merged.filter((g) => (g.status ?? 'active') === 'active');
}

export function computeGarageRateBounds(garages: ParkingGarage[]): {
  minRate: number;
  maxRate: number;
} {
  if (!garages.length) {
    return { minRate: MIN_CATALOG_HOURLY_RATE, maxRate: MAX_CATALOG_HOURLY_RATE };
  }
  const rates = garages.map((g) => g.hourlyRate);
  return {
    minRate: Math.min(...rates),
    maxRate: Math.max(...rates),
  };
}

export const KNOWN_ANTANANARIVO_DISTRICTS: readonly string[] = [
  'Analakely',
  'Ankatso',
  'Anosy',
  'Ambodivona',
  'Ivato',
  'Behoririka',
  'Ivandry',
  'Andraharo',
  'Ampefiloha',
  'Antaninarenina',
  'Tsaralalana',
  'Ankorondrano',
  'Isoraka',
  'Mahamasina',
  'Tanjombato',
];

function stripAccentsLower(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function extractGarageDistrict(garage: ParkingGarage): string {
  const haystack = stripAccentsLower(
    `${garage.name} ${garage.address} ${garage.city}`,
  );
  for (const district of KNOWN_ANTANANARIVO_DISTRICTS) {
    if (haystack.includes(stripAccentsLower(district))) {
      return district;
    }
  }
  const parts = garage.address
    .split(',')
    .map((p) => p.trim())
    .filter(
      (p) =>
        p.length >= 2 &&
        !stripAccentsLower(p).includes('antananarivo') &&
        !stripAccentsLower(p).includes('madagascar'),
    );
  if (parts.length > 0) {
    return parts[parts.length - 1];
  }
  return garage.city.replace(/\s+\d+$/, '').trim() || 'Antananarivo';
}

export function extractAvailableDistricts(garages: ParkingGarage[]): string[] {
  const seen = new Set<string>();
  const districts: string[] = [];
  for (const g of garages) {
    const d = extractGarageDistrict(g);
    if (!seen.has(d)) {
      seen.add(d);
      districts.push(d);
    }
  }
  return districts;
}

export function filterAndSortGarages(
  garages: ParkingGarage[],
  criteria: GarageFilterCriteria,
): ParkingGarage[] {
  const rangeDef =
    ARIARY_PRICE_RANGES.find((r) => r.id === criteria.priceRange) ||
    ARIARY_PRICE_RANGES[0];
  const normalizedQuery = stripAccentsLower(criteria.searchQuery.trim());
  const normalizedDistrict = criteria.district
    ? stripAccentsLower(criteria.district.trim())
    : 'all';

  let base = garages;
  if (criteria.category === 'favorites') {
    const favs = garages.filter((g) => criteria.favoriteGarageIds.includes(g.id));
    base = favs.length > 0 ? favs : [];
  } else if (criteria.category !== 'all') {
    base = garages.filter((g) => g.category === criteria.category);
  }

  const filtered = base.filter((g) => {
    const matchesRange =
      g.hourlyRate >= rangeDef.min && g.hourlyRate <= rangeDef.max;
    const matchesCeiling = g.hourlyRate <= criteria.maxHourlyRate;
    if (!matchesRange || !matchesCeiling) return false;

    if (normalizedDistrict !== 'all' && normalizedDistrict !== '') {
      const garageDistrict = stripAccentsLower(extractGarageDistrict(g));
      const haystack = stripAccentsLower(`${g.name} ${g.address} ${g.city}`);
      if (
        garageDistrict !== normalizedDistrict &&
        !haystack.includes(normalizedDistrict)
      ) {
        return false;
      }
    }

    if (!normalizedQuery) return true;
    return (
      stripAccentsLower(g.name).includes(normalizedQuery) ||
      stripAccentsLower(g.address).includes(normalizedQuery) ||
      stripAccentsLower(g.city).includes(normalizedQuery)
    );
  });

  const sorted = [...filtered];
  if (criteria.sortPriority === 'cheapest') {
    sorted.sort((a, b) => a.hourlyRate - b.hourlyRate);
  } else if (criteria.sortPriority === 'fastest') {
    sorted.sort((a, b) => {
      const a24 = a.hours === '24/7' ? 0 : 1;
      const b24 = b.hours === '24/7' ? 0 : 1;
      if (a24 !== b24) return a24 - b24;
      return Number(b.covered) - Number(a.covered);
    });
  }
  return sorted;
}
