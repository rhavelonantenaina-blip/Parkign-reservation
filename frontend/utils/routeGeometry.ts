export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface ProjectedRouteProgress {
  snappedPoint: GeoPoint;
  segmentIndex: number;
  crossTrackMeters: number;
  traveledMeters: number;
  remainingMeters: number;
  totalMeters: number;
  progressRatio: number;
  headingDeg: number;
}

export interface AntananarivoOriginPreset {
  id: string;
  labelFr: string;
  labelEn: string;
  point: GeoPoint;
}

export const ANTANANARIVO_ORIGIN_PRESETS: AntananarivoOriginPreset[] = [
  {
    id: 'soarano',
    labelFr: 'Gare Soarano (Centre)',
    labelEn: 'Soarano Station (Center)',
    point: { lat: -18.9049, lng: 47.5218 },
  },
  {
    id: 'anosy',
    labelFr: 'Rond-point Anosy',
    labelEn: 'Anosy Roundabout',
    point: { lat: -18.9163, lng: 47.5214 },
  },
  {
    id: 'ivandry',
    labelFr: 'Ivandry · Zone Nord',
    labelEn: 'Ivandry · North District',
    point: { lat: -18.8768, lng: 47.5284 },
  },
  {
    id: 'mahamasina',
    labelFr: 'Mahamasina · Stade',
    labelEn: 'Mahamasina · Stadium',
    point: { lat: -18.9212, lng: 47.5245 },
  },
  {
    id: 'ivato',
    labelFr: 'Aéroport d’Ivato',
    labelEn: 'Ivato Airport',
    point: { lat: -18.7969, lng: 47.4788 },
  },
];

const EARTH_RADIUS_METERS = 6371000;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function computeBearingDegrees(from: GeoPoint, to: GeoPoint): number {
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

export function computeCumulativeDistances(path: GeoPoint[]): number[] {
  if (path.length === 0) return [];
  const cum: number[] = [0];
  for (let i = 1; i < path.length; i += 1) {
    cum.push(cum[i - 1] + haversineMeters(path[i - 1], path[i]));
  }
  return cum;
}

export function projectPositionOntoPath(
  pos: GeoPoint,
  path: GeoPoint[],
  cumulativeDistances?: number[],
): ProjectedRouteProgress {
  if (path.length === 0) {
    return {
      snappedPoint: pos,
      segmentIndex: 0,
      crossTrackMeters: 0,
      traveledMeters: 0,
      remainingMeters: 0,
      totalMeters: 0,
      progressRatio: 0,
      headingDeg: 0,
    };
  }
  if (path.length === 1) {
    const dist = haversineMeters(pos, path[0]);
    return {
      snappedPoint: path[0],
      segmentIndex: 0,
      crossTrackMeters: dist,
      traveledMeters: 0,
      remainingMeters: dist,
      totalMeters: dist,
      progressRatio: 0,
      headingDeg: computeBearingDegrees(pos, path[0]),
    };
  }

  const cum = cumulativeDistances ?? computeCumulativeDistances(path);
  const totalMeters = cum[cum.length - 1] || 1;
  const refLatRad = toRad(pos.lat);
  const cosLat = Math.cos(refLatRad) || 1;

  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestPoint = path[0];
  let bestSegmentIndex = 0;
  let bestTraveled = 0;
  let bestCrossTrack = 0;

  for (let i = 0; i < path.length - 1; i += 1) {
    const a = path[i];
    const b = path[i + 1];

    // Local equirectangular projection in meters for fast segment projection
    const ax = (a.lng - pos.lng) * cosLat * 111320;
    const ay = (a.lat - pos.lat) * 110540;
    const bx = (b.lng - pos.lng) * cosLat * 111320;
    const by = (b.lat - pos.lat) * 110540;

    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;

    let t = 0;
    if (abLenSq > 1e-6) {
      t = Math.max(0, Math.min(1, -(ax * abx + ay * aby) / abLenSq));
    }

    const px = ax + t * abx;
    const py = ay + t * aby;
    const distSq = px * px + py * py;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestSegmentIndex = i;
      bestPoint = {
        lat: a.lat + t * (b.lat - a.lat),
        lng: a.lng + t * (b.lng - a.lng),
      };
      const segMeters = cum[i + 1] - cum[i];
      bestTraveled = cum[i] + t * segMeters;
      bestCrossTrack = Math.sqrt(distSq);
    }
  }

  const remainingMeters = Math.max(0, totalMeters - bestTraveled);
  const headingDeg = computeBearingDegrees(
    path[bestSegmentIndex],
    path[Math.min(path.length - 1, bestSegmentIndex + 1)],
  );

  return {
    snappedPoint: bestPoint,
    segmentIndex: bestSegmentIndex,
    crossTrackMeters: bestCrossTrack,
    traveledMeters: bestTraveled,
    remainingMeters,
    totalMeters,
    progressRatio: Math.max(0, Math.min(1, bestTraveled / totalMeters)),
    headingDeg,
  };
}

export function interpolateAlongPath(
  path: GeoPoint[],
  targetMeters: number,
  cumulativeDistances?: number[],
): { point: GeoPoint; headingDeg: number } {
  if (path.length === 0) return { point: { lat: -18.91, lng: 47.52 }, headingDeg: 0 };
  if (path.length === 1) return { point: path[0], headingDeg: 0 };

  const cum = cumulativeDistances ?? computeCumulativeDistances(path);
  const total = cum[cum.length - 1] || 0;
  const clamped = Math.max(0, Math.min(total, targetMeters));

  for (let i = 0; i < cum.length - 1; i += 1) {
    if (clamped <= cum[i + 1] || i === cum.length - 2) {
      const segLen = Math.max(1e-6, cum[i + 1] - cum[i]);
      const t = Math.max(0, Math.min(1, (clamped - cum[i]) / segLen));
      const a = path[i];
      const b = path[i + 1];
      return {
        point: {
          lat: a.lat + t * (b.lat - a.lat),
          lng: a.lng + t * (b.lng - a.lng),
        },
        headingDeg: computeBearingDegrees(a, b),
      };
    }
  }

  return {
    point: path[path.length - 1],
    headingDeg: computeBearingDegrees(path[path.length - 2], path[path.length - 1]),
  };
}

export function formatDistanceLabel(meters: number, isFr: boolean): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe < 1000) {
    return `${safe} m`;
  }
  const km = (safe / 1000).toFixed(1);
  return `${isFr ? km.replace('.', ',') : km} km`;
}

export function formatDurationLabel(ms: number, isFr: boolean): string {
  const totalMinutes = Math.max(1, Math.round(ms / 60000));
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (mins === 0) return `${hours} h`;
  return isFr
    ? `${hours} h ${String(mins).padStart(2, '0')} min`
    : `${hours}h ${mins}m`;
}

export function formatArrivalClock(remainingMs: number, nowMs = Date.now()): string {
  const arrival = new Date(nowMs + Math.max(0, remainingMs));
  const hh = String(arrival.getHours()).padStart(2, '0');
  const mm = String(arrival.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isQuotaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : JSON.stringify(err ?? '');
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('429')
  );
}
