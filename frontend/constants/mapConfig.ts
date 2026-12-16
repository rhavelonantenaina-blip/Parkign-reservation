import type { TileLayerOptions } from 'leaflet';

/**
 * Shared Leaflet map configuration used identically across the Client Portal
 * (GarageMapView) and the Backoffice Operations Console (AgentCoverageMap).
 */
export const MAP_TILE_URL =
  (import.meta.env.VITE_MAP_TILE_URL as string | undefined)?.trim() ||
  'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

export const MAP_TILE_OPTIONS: TileLayerOptions = {
  attribution: '&copy; OpenStreetMap contributors',
  maxZoom: 19,
};

export const ANTANANARIVO_CENTER: [number, number] = [-18.895, 47.518];
export const ANTANANARIVO_DEFAULT_ZOOM = 12;
