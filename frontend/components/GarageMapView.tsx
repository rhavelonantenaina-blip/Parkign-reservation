import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calculator,
  ChevronRight,
  Clock,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  Droplets,
  Heart,
  Lock,
  MapPin,
  Navigation,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Sun,
  Wifi,
  Wind,
  X,
} from 'lucide-react';
import {
  ARIARY_PRICE_RANGES,
  computeCartTotals,
  computeGarageRateBounds,
  extractAvailableDistricts,
  filterAndSortGarages,
  formatAriary,
  GarageCategoryFilter,
  GARAGES,
  GarageSortPriority,
  getTodayDateString,
  Lang,
  MAX_CATALOG_HOURLY_RATE,
  ParkingGarage,
  PaymentChannel,
  PriceRangePresetId,
  ReservationRecord,
  slotToLabel,
  SpotLockRecord,
  SpotSelection,
  TOTAL_SPOTS_PER_GARAGE,
  VehicleCategory,
} from '@backend';
import {
  FACILITY_PARKING_IMAGE,
  VEHICLE_MEDIA_LIST,
  VEHICLE_MEDIA_MAP,
} from '../constants/vehicleMedia';
import { useAntananarivoWeather } from '../hooks/useAntananarivoWeather';
import { MAP_TILE_OPTIONS, MAP_TILE_URL } from '../constants/mapConfig';
import { OccupancyStatsChart } from './OccupancyStatsChart';
import { VehiclePhoto } from './VehiclePhoto';

interface GarageMapViewProps {
  lang: Lang;
  garages?: ParkingGarage[];
  selectedGarage: ParkingGarage;
  reservationDate: string;
  inspectWindow: { startSlot: number; endSlot: number };
  activeLocks: SpotLockRecord[];
  cart: SpotSelection[];
  reservations: ReservationRecord[];
  favoriteGarageIds: string[];
  preferredChannel: PaymentChannel;
  vehicleType: VehicleCategory;
  plateNumber: string;
  onUpdateVehicle: (vehicleType: VehicleCategory, plateNumber: string) => void;
  onToggleFavorite: (garageId: string) => void;
  onSelectGarage: (garage: ParkingGarage) => void;
  onChangeDate: (date: string) => void;
  onChangeInspectWindow: (next: { startSlot: number; endSlot: number }) => void;
  onProceedToGrid: (garage: ParkingGarage) => void;
  onOpenPayment: () => void;
  onOpenReservations: () => void;
  onOpenPass: (reservation: ReservationRecord) => void;
  onStartNavigation?: (reservation: ReservationRecord) => void;
}

const CATEGORY_OPTIONS: Array<{
  id: GarageCategoryFilter;
  labelFr: string;
  labelEn: string;
}> = [
  { id: 'all', labelFr: 'Tous les sites', labelEn: 'All locations' },
  { id: 'favorites', labelFr: 'Favoris', labelEn: 'Favorites' },
  { id: 'garage', labelFr: 'Garages', labelEn: 'Garages' },
  { id: 'campus', labelFr: 'Campus', labelEn: 'Campus' },
  { id: 'hotel', labelFr: 'Hôtels', labelEn: 'Hotels' },
  { id: 'valet', labelFr: 'Voiturier', labelEn: 'Valet' },
  { id: 'airport', labelFr: 'Aéroport', labelEn: 'Airport' },
];

const PRIORITY_OPTIONS: Array<{
  id: GarageSortPriority;
  labelFr: string;
  labelEn: string;
}> = [
  { id: 'recommended', labelFr: 'Recommandé', labelEn: 'Recommended' },
  { id: 'fastest', labelFr: 'Accès rapide', labelEn: 'Fastest' },
  { id: 'cheapest', labelFr: 'Moins cher', labelEn: 'Lowest rate' },
];

const QUICK_WINDOWS: Array<{
  id: string;
  startSlot: number;
  endSlot: number;
  label: string;
}> = [
  { id: 'morning_2h', startSlot: 16, endSlot: 20, label: '08:00–10:00 (2h)' },
  { id: 'midday_3h', startSlot: 18, endSlot: 24, label: '09:00–12:00 (3h)' },
  { id: 'lunch_2h', startSlot: 24, endSlot: 28, label: '12:00–14:00 (2h)' },
  { id: 'afternoon_4h', startSlot: 28, endSlot: 36, label: '14:00–18:00 (4h)' },
  { id: 'workday_9h', startSlot: 16, endSlot: 34, label: '08:00–17:00 (9h)' },
];

function WeatherGlyph({ code }: { code: number }) {
  if (code >= 95) return <CloudLightning className="w-5 h-5 text-red-600 shrink-0" />;
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain className="w-5 h-5 text-sky-600 shrink-0" />;
  }
  if (code === 3 || code === 45 || code === 48) {
    return <Cloud className="w-5 h-5 text-zinc-500 shrink-0" />;
  }
  if (code === 1 || code === 2) {
    return <CloudSun className="w-5 h-5 text-amber-500 shrink-0" />;
  }
  return <Sun className="w-5 h-5 text-amber-500 shrink-0" />;
}

export function GarageMapView({
  lang,
  garages = GARAGES,
  selectedGarage,
  reservationDate,
  inspectWindow,
  activeLocks,
  cart,
  reservations,
  favoriteGarageIds,
  preferredChannel,
  vehicleType,
  plateNumber,
  onUpdateVehicle,
  onToggleFavorite,
  onSelectGarage,
  onChangeDate,
  onChangeInspectWindow,
  onProceedToGrid,
  onOpenPayment,
  onOpenReservations,
  onOpenPass,
  onStartNavigation,
}: GarageMapViewProps) {
  const rateBounds = useMemo(() => computeGarageRateBounds(garages), [garages]);
  const sliderMinRate = rateBounds.minRate;
  const sliderMaxRate = Math.max(MAX_CATALOG_HOURLY_RATE, rateBounds.maxRate);

  const [categoryFilter, setCategoryFilter] = useState<GarageCategoryFilter>('all');
  const [districtFilter, setDistrictFilter] = useState<string>('all');
  const [sortPriority, setSortPriority] = useState<GarageSortPriority>('recommended');
  const [priceRange, setPriceRange] = useState<PriceRangePresetId>('all');
  const [maxHourlyRate, setMaxHourlyRate] = useState<number>(Number.POSITIVE_INFINITY);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [plannedSpots, setPlannedSpots] = useState<number>(1);
  const [chartMode, setChartMode] = useState<'site' | 'comparison'>('site');
  const [facilityImgError, setFacilityImgError] = useState(false);
  const [hoveredGarageId, setHoveredGarageId] = useState<string | null>(null);

  const effectiveCeiling = Math.min(maxHourlyRate, sliderMaxRate);

  const availableDistricts = useMemo(
    () => extractAvailableDistricts(garages),
    [garages],
  );

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const markerElementsRef = useRef<Map<string, HTMLElement>>(new Map());
  const analyticsRef = useRef<HTMLDivElement | null>(null);

  const todayStr = getTodayDateString();
  const isFr = lang === 'fr';

  const {
    weather,
    loading: weatherLoading,
    error: weatherError,
    refresh: refreshWeather,
  } = useAntananarivoWeather(selectedGarage.latitude, selectedGarage.longitude);

  const hasActiveFilter =
    categoryFilter !== 'all' ||
    districtFilter !== 'all' ||
    priceRange !== 'all' ||
    effectiveCeiling < sliderMaxRate ||
    searchQuery.trim().length > 0;

  const resetFilters = () => {
    setCategoryFilter('all');
    setDistrictFilter('all');
    setSortPriority('recommended');
    setPriceRange('all');
    setMaxHourlyRate(Number.POSITIVE_INFINITY);
    setSearchQuery('');
  };

  const filteredGarages = useMemo(
    () =>
      filterAndSortGarages(garages, {
        category: categoryFilter,
        district: districtFilter,
        sortPriority,
        priceRange,
        maxHourlyRate: effectiveCeiling,
        searchQuery,
        favoriteGarageIds,
      }),
    [
      garages,
      categoryFilter,
      districtFilter,
      sortPriority,
      priceRange,
      effectiveCeiling,
      searchQuery,
      favoriteGarageIds,
    ],
  );

  const handleSelectDistrict = (district: string) => {
    setDistrictFilter(district);
    if (district === 'all') return;
    const nextMatches = filterAndSortGarages(garages, {
      category: categoryFilter,
      district,
      sortPriority,
      priceRange,
      maxHourlyRate: effectiveCeiling,
      searchQuery,
      favoriteGarageIds,
    });
    if (
      nextMatches.length > 0 &&
      !nextMatches.some((g) => g.id === selectedGarage.id)
    ) {
      onSelectGarage(nextMatches[0]);
    }
  };

  const activeLockedCount = useMemo(
    () =>
      new Set(
        activeLocks
          .filter((l) => l.status === 'reserved')
          .map((l) => l.spotNumber),
      ).size,
    [activeLocks],
  );

  const openSpotsCount = selectedGarage.totalSpots - activeLockedCount;
  const availabilityPct = Math.round(
    (openSpotsCount / selectedGarage.totalSpots) * 100,
  );

  const activeBookingsCount = useMemo(
    () => reservations.filter((r) => r.status === 'active').length,
    [reservations],
  );

  const latestActiveBooking = useMemo(
    () => reservations.find((r) => r.status === 'active') || null,
    [reservations],
  );

  const estimatedQuote = useMemo(() => {
    const sampleSpots = Array.from({ length: plannedSpots }, (_, idx) => ({
      spotNumber: idx + 1,
      startSlot: inspectWindow.startSlot,
      endSlot: inspectWindow.endSlot,
    }));
    return computeCartTotals(sampleSpots, selectedGarage.hourlyRate);
  }, [plannedSpots, inspectWindow, selectedGarage.hourlyRate]);

  const activeWindowId = useMemo(() => {
    const found = QUICK_WINDOWS.find(
      (w) =>
        w.startSlot === inspectWindow.startSlot &&
        w.endSlot === inspectWindow.endSlot,
    );
    return found?.id ?? 'custom';
  }, [inspectWindow]);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [selectedGarage.latitude, selectedGarage.longitude],
      zoom: 12,
      scrollWheelZoom: true,
    });

    L.tileLayer(MAP_TILE_URL, MAP_TILE_OPTIONS).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markersLayerRef.current = layerGroup;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize();
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  const handleFitAllGarages = () => {
    const map = mapInstanceRef.current;
    if (!map || filteredGarages.length === 0) return;
    const reduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const bounds = L.latLngBounds(
      filteredGarages.map((g) => [g.latitude, g.longitude] as [number, number]),
    );
    map.flyToBounds(bounds, {
      padding: [44, 44],
      maxZoom: 14,
      animate: !reduced,
      duration: reduced ? 0 : 0.75,
      easeLinearity: 0.25,
    });
  };

  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    markerElementsRef.current.clear();

    filteredGarages.forEach((garage) => {
      const isSelected = garage.id === selectedGarage.id;
      const icon = L.divIcon({
        className: 'parkgrid-marker',
        html: `<div data-garage-marker="${garage.id}" style="
          display:flex;
          align-items:center;
          gap:6px;
          padding:5px 11px;
          border-radius:999px;
          background:${isSelected ? '#111827' : '#ffffff'};
          color:${isSelected ? '#ffffff' : '#18181b'};
          font-family:'JetBrains Mono',monospace;
          font-size:12px;
          font-weight:700;
          box-shadow:0 6px 18px rgba(17,24,39,0.18);
          border:2px solid ${isSelected ? '#bef264' : '#e4e4e7'};
          white-space:nowrap;
          cursor:pointer;
          transform:scale(${isSelected ? 1.05 : 1});
          transition:transform 200ms cubic-bezier(0.16,1,0.3,1),box-shadow 200ms ease,border-color 200ms ease,background-color 200ms ease;
        "><span>P</span><span>${formatAriary(garage.hourlyRate)}/h</span></div>`,
        iconSize: [112, 32],
        iconAnchor: [56, 16],
      });

      const marker = L.marker([garage.latitude, garage.longitude], { icon });
      marker.on('click', () => {
        onSelectGarage(garage);
      });
      marker.on('mouseover', () => {
        setHoveredGarageId(garage.id);
      });
      marker.on('mouseout', () => {
        setHoveredGarageId((prev) => (prev === garage.id ? null : prev));
      });
      marker.bindTooltip(garage.name, { direction: 'top', offset: [0, -14] });
      marker.addTo(layer);

      const markerRoot = marker.getElement();
      const pill = markerRoot?.querySelector<HTMLElement>('[data-garage-marker]');
      if (pill) {
        markerElementsRef.current.set(garage.id, pill);
      }
    });

    const reduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const selectedIsVisible = filteredGarages.some(
      (g) => g.id === selectedGarage.id,
    );
    if (selectedIsVisible) {
      map.flyTo([selectedGarage.latitude, selectedGarage.longitude], 13, {
        animate: !reduced,
        duration: reduced ? 0 : 0.75,
        easeLinearity: 0.25,
      });
    } else if (filteredGarages.length > 0) {
      const bounds = L.latLngBounds(
        filteredGarages.map((g) => [g.latitude, g.longitude] as [number, number]),
      );
      map.flyToBounds(bounds, {
        padding: [44, 44],
        maxZoom: 13,
        animate: !reduced,
        duration: reduced ? 0 : 0.75,
        easeLinearity: 0.25,
      });
    }
  }, [filteredGarages, selectedGarage, onSelectGarage]);

  useEffect(() => {
    markerElementsRef.current.forEach((el, garageId) => {
      const isSelected = garageId === selectedGarage.id;
      const isHovered = garageId === hoveredGarageId;
      el.style.transform = `scale(${isHovered ? 1.1 : isSelected ? 1.05 : 1})`;
      el.style.boxShadow = isHovered
        ? '0 12px 26px rgba(17,24,39,0.28)'
        : isSelected
          ? '0 8px 20px rgba(17,24,39,0.22)'
          : '0 6px 18px rgba(17,24,39,0.18)';
      el.style.borderColor = isSelected || isHovered ? '#bef264' : '#e4e4e7';
    });
  }, [hoveredGarageId, selectedGarage.id]);

  const scrollToAnalytics = (nextMode: 'site' | 'comparison') => {
    setChartMode(nextMode);
    analyticsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const channelLabel =
    preferredChannel === 'mvola'
      ? 'MVola · 034'
      : preferredChannel === 'orange_money'
        ? 'Orange Money · 032'
        : preferredChannel === 'airtel_money'
          ? 'Airtel Money · 033'
          : isFr
            ? 'Carte bancaire · Ariary (MGA)'
            : 'Payment card · Ariary (MGA)';

  const minCatalogRate = sliderMinRate;

  return (
    <section className="space-y-6">
      {/* 1. Brickwise-Inspired Centered Editorial Header + Floating Capsule Search & Budget Bar */}
      <div className="pt-2 pb-1 text-center space-y-4">
        <div className="space-y-2.5 max-w-3xl mx-auto">
          <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-zinc-900 leading-[1.1] text-balance">
            {isFr ? (
              <>
                Stationnez facilement{' '}
                <span className="inline-flex items-center align-middle mx-1 px-2.5 py-1 rounded-full bg-zinc-900 text-lime-300 font-mono text-sm font-bold">
                  101
                </span>{' '}
                à Antananarivo
              </>
            ) : (
              <>
                Park seamlessly{' '}
                <span className="inline-flex items-center align-middle mx-1 px-2.5 py-1 rounded-full bg-zinc-900 text-lime-300 font-mono text-sm font-bold">
                  101
                </span>{' '}
                in Antananarivo
              </>
            )}
          </h1>
          <p className="text-sm text-zinc-500 max-w-2xl mx-auto">
            {isFr
              ? `Comparez nos ${garages.length} parkings certifiés, vérifiez la météo routière en direct et bloquez jusqu’à 3 places numérotées.`
              : `Compare ${garages.length} verified garages, check live road weather, and lock up to 3 numbered bays in real time.`}
          </p>
        </div>

        {/* Floating Capsule Search + Category + Ariary Price Filter */}
        <div className="max-w-4xl mx-auto bg-white border border-zinc-200 rounded-3xl md:rounded-full shadow-[0_8px_30px_rgba(17,24,39,0.06)] p-2 sm:p-2.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
            <div className="md:col-span-5 relative flex items-center px-3">
              <Search className="w-4 h-4 text-zinc-400 shrink-0 mr-2.5" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isFr
                    ? 'Quartier ou site (Analakely, Ivato, Anosy...)'
                    : 'District or site (Analakely, Ivato, Anosy...)'
                }
                className="w-full py-2 text-xs sm:text-sm bg-transparent text-zinc-900 placeholder:text-zinc-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={isFr ? 'Effacer' : 'Clear'}
                  className="p-1 text-zinc-400 hover:text-zinc-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="md:col-span-3 md:border-l border-zinc-200 px-3">
              <label className="block text-left">
                <span className="block text-[10px] font-medium text-zinc-400">
                  {isFr ? 'Catégorie' : 'Category'}
                </span>
                <select
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(e.target.value as GarageCategoryFilter)
                  }
                  className="w-full text-xs font-semibold text-zinc-900 bg-transparent focus:outline-none py-0.5"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {isFr ? opt.labelFr : opt.labelEn}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="md:col-span-3 md:border-l border-zinc-200 px-3">
              <label className="block text-left">
                <span className="block text-[10px] font-medium text-zinc-400">
                  {isFr ? 'Tranche Ariary' : 'Ariary budget'}
                </span>
                <select
                  value={priceRange}
                  onChange={(e) =>
                    setPriceRange(e.target.value as PriceRangePresetId)
                  }
                  className="w-full text-xs font-mono font-semibold text-zinc-900 bg-transparent focus:outline-none py-0.5"
                >
                  {ARIARY_PRICE_RANGES.map((range) => (
                    <option key={range.id} value={range.id}>
                      {isFr ? range.labelFr : range.labelEn}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="md:col-span-1 flex justify-end pr-0.5">
              <button
                type="button"
                onClick={hasActiveFilter ? resetFilters : handleFitAllGarages}
                title={
                  hasActiveFilter
                    ? isFr
                      ? 'Réinitialiser les filtres'
                      : 'Reset filters'
                    : isFr
                      ? 'Centrer les sites sur la carte'
                      : 'Fit all sites on map'
                }
                aria-label={
                  hasActiveFilter
                    ? isFr
                      ? 'Réinitialiser les filtres'
                      : 'Reset filters'
                    : isFr
                      ? 'Centrer les sites sur la carte'
                      : 'Fit all sites on map'
                }
                className="w-full md:w-10 h-10 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white flex items-center justify-center transition-colors shrink-0"
              >
                {hasActiveFilter ? (
                  <RotateCcw className="w-4 h-4" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Quick Antananarivo District Filter Bar */}
        {availableDistricts.length > 1 && (
          <div
            role="group"
            aria-label={
              isFr
                ? 'Filtrer par quartier à Antananarivo'
                : 'Filter by Antananarivo district'
            }
            className="max-w-4xl mx-auto flex items-center justify-start sm:justify-center gap-1.5 overflow-x-auto py-0.5 px-1"
          >
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-500 whitespace-nowrap shrink-0 mr-1">
              <MapPin className="w-3.5 h-3.5 text-zinc-400" />
              <span>{isFr ? 'Quartiers :' : 'Districts:'}</span>
            </span>
            <button
              type="button"
              onClick={() => handleSelectDistrict('all')}
              className={`min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                districtFilter === 'all'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              {isFr ? `Tous (${garages.length})` : `All (${garages.length})`}
            </button>
            {availableDistricts.map((district) => {
              const active = districtFilter.toLowerCase() === district.toLowerCase();
              return (
                <button
                  key={district}
                  type="button"
                  onClick={() =>
                    handleSelectDistrict(active ? 'all' : district)
                  }
                  className={`min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                  }`}
                >
                  {district}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Globetrans Split-Screen Map-First Workspace + Real-Time Antananarivo Weather */}
      <div className="bg-white border border-zinc-200/90 rounded-[28px] overflow-hidden shadow-sm grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Left Structured Sites & Ariary Filter List */}
        <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-zinc-200/80 p-4 sm:p-5 flex flex-col gap-3.5 bg-white">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-zinc-900">
                {isFr ? 'Parkings vérifiés' : 'Verified Garages'}
              </h2>
              <p className="text-xs text-zinc-500 font-mono tabular-nums">
                {filteredGarages.length} / {garages.length}{' '}
                {isFr ? 'sites affichés' : 'sites shown'}
              </p>
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{isFr ? 'Réinitialiser' : 'Reset'}</span>
              </button>
            )}
          </div>

          {/* Priority Toggle Tabs (Globetrans Black Active Pill) */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-100 rounded-xl">
            {PRIORITY_OPTIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSortPriority(p.id)}
                className={`px-2 py-2 min-h-[36px] text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap truncate ${
                  sortPriority === p.id
                    ? 'bg-zinc-900 text-white shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {isFr ? p.labelFr : p.labelEn}
              </button>
            ))}
          </div>

          {/* Ariary Max Rate Slider */}
          <label className="flex items-center justify-between gap-3 px-3 py-2 bg-[#f6f6f4] border border-zinc-200/70 rounded-xl text-xs">
            <span className="text-zinc-600 font-medium whitespace-nowrap">
              {isFr ? 'Plafond :' : 'Max :'}
            </span>
            <input
              type="range"
              min={sliderMinRate}
              max={sliderMaxRate}
              step={500}
              value={effectiveCeiling}
              onChange={(e) => setMaxHourlyRate(Number(e.target.value))}
              aria-label={isFr ? 'Tarif maximum en Ariary' : 'Max Ariary rate'}
              className="flex-1 accent-zinc-900 cursor-pointer"
            />
            <span className="font-mono tabular-nums font-bold text-zinc-900 min-w-[74px] text-right">
              {effectiveCeiling >= sliderMaxRate
                ? isFr
                  ? 'Illimité'
                  : 'Any'
                : `${formatAriary(effectiveCeiling)}/h`}
            </span>
          </label>

          {/* Scrollable List of Garages */}
          <div className="space-y-2.5 max-h-[380px] lg:max-h-[470px] overflow-y-auto pr-0.5">
            {filteredGarages.length === 0 ? (
              <div className="bg-[#f6f6f4] border border-zinc-200 rounded-2xl p-6 text-center space-y-3">
                <p className="text-xs text-zinc-600">
                  {isFr
                    ? 'Aucun parking ne correspond à vos critères actuels.'
                    : 'No garages match these filters.'}
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isFr ? 'Afficher tous les sites' : 'Show all sites'}</span>
                </button>
              </div>
            ) : (
              filteredGarages.map((garage) => {
                const isSelected = garage.id === selectedGarage.id;
                const isHovered = garage.id === hoveredGarageId;
                const isFav = favoriteGarageIds.includes(garage.id);
                return (
                  <div
                    key={garage.id}
                    onMouseEnter={() => setHoveredGarageId(garage.id)}
                    onMouseLeave={() =>
                      setHoveredGarageId((prev) =>
                        prev === garage.id ? null : prev,
                      )
                    }
                    className={`group rounded-2xl p-3.5 relative transition-[transform,box-shadow,border-color,background-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0 ${
                      isSelected
                        ? 'bg-white border-2 border-zinc-900 shadow-sm'
                        : isHovered
                          ? 'bg-white border border-zinc-400 shadow-md -translate-y-0.5'
                          : 'bg-[#fafaf8] border border-zinc-200/80 hover:bg-white hover:border-zinc-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectGarage(garage)}
                        className="text-left flex-1 min-w-0"
                      >
                        <div className="text-sm font-bold text-zinc-900 truncate transition-colors duration-200 group-hover:text-zinc-950">
                          {garage.name}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                          {garage.address}
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-md uppercase ${
                            garage.covered
                              ? 'bg-lime-300 text-zinc-950'
                              : 'bg-zinc-200/80 text-zinc-800'
                          }`}
                        >
                          {garage.covered
                            ? isFr
                              ? 'COUVERT'
                              : 'COVERED'
                            : isFr
                              ? 'OUVERT'
                              : 'OPEN AIR'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(garage.id)}
                          aria-label={
                            isFav
                              ? isFr
                                ? `Retirer ${garage.name} des favoris`
                                : `Remove ${garage.name} from favorites`
                              : isFr
                                ? `Ajouter ${garage.name} aux favoris`
                                : `Add ${garage.name} to favorites`
                          }
                          className="w-7 h-7 rounded-full hover:bg-zinc-100 flex items-center justify-center text-zinc-400 hover:text-red-500 transition-colors"
                        >
                          <Heart
                            className={`w-3.5 h-3.5 transition-transform duration-200 hover:scale-110 ${
                              isFav ? 'fill-red-500 text-red-500' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-zinc-100 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-3 font-mono tabular-nums">
                        <span className="font-bold text-zinc-900">
                          {formatAriary(garage.hourlyRate)}/h
                        </span>
                        <span className="text-zinc-500 text-[11px]">
                          {garage.hours}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onProceedToGrid(garage)}
                        className={`min-h-[32px] px-3 py-1 text-[11px] font-semibold rounded-full transition-[transform,background-color,color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] whitespace-nowrap ${
                          isSelected
                            ? 'bg-zinc-900 text-white hover:bg-zinc-800'
                            : 'bg-zinc-100 text-zinc-800 group-hover:bg-zinc-900 group-hover:text-white'
                        }`}
                      >
                        {isFr ? 'Choisir' : 'Select'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Full-Height Interactive Map + Floating Weather & Active Garage Dock */}
        <div className="lg:col-span-8 relative min-h-[460px] sm:min-h-[540px] lg:min-h-[640px] bg-[#ecece8]">
          <div
            ref={mapContainerRef}
            className="w-full h-full min-h-[460px] sm:min-h-[540px] lg:min-h-[640px] relative"
            aria-label="Carte interactive des parkings à Antananarivo"
          />

          {/* Floating Real-Time Antananarivo Weather & Road Conditions Widget */}
          <div className="absolute top-3.5 left-14 sm:left-14 z-[450] max-w-[260px] sm:max-w-[300px]">
            <div className="bg-white/95 backdrop-blur-md border border-zinc-200/90 rounded-2xl shadow-lg p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold text-zinc-500 truncate">
                  {isFr ? 'Météo & Trafic · Antananarivo' : 'Weather & Roads · Antananarivo'}
                </div>
                <button
                  type="button"
                  onClick={() => void refreshWeather()}
                  disabled={weatherLoading}
                  aria-label={isFr ? 'Actualiser la météo' : 'Refresh weather'}
                  className="w-7 h-7 rounded-lg hover:bg-zinc-100 text-zinc-500 hover:text-zinc-900 flex items-center justify-center transition-colors shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${weatherLoading ? 'animate-spin' : ''}`}
                  />
                </button>
              </div>

              {weatherLoading && !weather ? (
                <div className="py-1.5 text-xs text-zinc-500">
                  {isFr ? 'Chargement météo en direct…' : 'Loading live weather…'}
                </div>
              ) : weatherError && !weather ? (
                <div className="py-1 text-xs text-red-600 flex items-center justify-between gap-2">
                  <span>{isFr ? 'Météo indisponible' : 'Weather unavailable'}</span>
                  <button
                    type="button"
                    onClick={() => void refreshWeather()}
                    className="underline font-semibold"
                  >
                    {isFr ? 'Réessayer' : 'Retry'}
                  </button>
                </div>
              ) : weather ? (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <WeatherGlyph code={weather.weatherCode} />
                      <div>
                        <div className="font-mono tabular-nums text-xl font-bold text-zinc-900 leading-none">
                          {weather.temperatureC}°C
                        </div>
                        <div className="text-[11px] text-zinc-600 mt-0.5">
                          {isFr ? weather.conditionFr : weather.conditionEn}
                        </div>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums text-[11px] text-zinc-600 space-y-0.5">
                      <div className="flex items-center justify-end gap-1">
                        <Wind className="w-3 h-3 text-zinc-400" />
                        <span>{weather.windKmh} km/h</span>
                      </div>
                      <div className="flex items-center justify-end gap-1">
                        <Droplets className="w-3 h-3 text-sky-500" />
                        <span>{weather.precipitationMm} mm</span>
                      </div>
                    </div>
                  </div>

                  <div
                    className={`pt-2 border-t border-zinc-100 text-[11px] font-medium flex items-start gap-1.5 leading-snug ${
                      weather.roadLevel === 'alert'
                        ? 'text-red-700'
                        : weather.roadLevel === 'caution'
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {weather.roadLevel === 'optimal' ? (
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <span>{isFr ? weather.advisoryFr : weather.advisoryEn}</span>
                  </div>
                </>
              ) : null}
            </div>
          </div>

          {/* Floating Map Actions (bottom-right on mobile to avoid weather card overlap) */}
          <div className="absolute bottom-3.5 right-3.5 sm:bottom-auto sm:top-3.5 z-[450] flex items-center gap-2">
            <button
              type="button"
              onClick={handleFitAllGarages}
              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-zinc-800 bg-white/95 backdrop-blur-md border border-zinc-200 hover:bg-white rounded-xl shadow-md transition-colors whitespace-nowrap"
            >
              {isFr
                ? `Vue globale (${filteredGarages.length})`
                : `Fit all (${filteredGarages.length})`}
            </button>
          </div>

          {/* Empty Overlay When Filter Matches 0 Garages */}
          {filteredGarages.length === 0 && (
            <div className="absolute inset-0 z-[500] bg-white/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center gap-3">
              <p className="text-sm font-semibold text-zinc-800">
                {isFr
                  ? 'Aucun parking disponible pour ces critères de recherche.'
                  : 'No parking sites match these search filters.'}
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full"
              >
                {isFr ? 'Réinitialiser la recherche' : 'Reset search'}
              </button>
            </div>
          )}

          {/* Bottom-Docked Floating Active Site Summary Bar (Globetrans + Brickwise Fusion) */}
          <div className="hidden sm:block absolute bottom-4 left-4 right-4 z-[450]">
            <div className="bg-white/95 backdrop-blur-md border border-zinc-200 rounded-2xl shadow-xl p-4 flex flex-wrap items-center justify-between gap-4 transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-2xl hover:border-zinc-300 motion-reduce:hover:translate-y-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-display text-sm font-bold text-zinc-900 truncate">
                    {selectedGarage.name}
                  </span>
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-lime-300 text-zinc-950 shrink-0">
                    {openSpotsCount}/{selectedGarage.totalSpots}{' '}
                    {isFr ? 'LIBRES' : 'OPEN'}
                  </span>
                </div>
                <div className="text-xs text-zinc-500 flex items-center gap-1.5 mt-1 truncate">
                  <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span className="truncate">{selectedGarage.address}</span>
                </div>
              </div>

              <div className="flex items-center gap-4 shrink-0">
                <div className="text-right">
                  <div className="text-[10px] font-medium text-zinc-400">
                    {isFr ? 'Tarif horaire' : 'Hourly rate'}
                  </div>
                  <div className="font-mono tabular-nums text-base font-bold text-zinc-900">
                    {formatAriary(selectedGarage.hourlyRate)}/h
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onProceedToGrid(selectedGarage)}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap"
                >
                  <span>{isFr ? 'Choisir une place' : 'Select a spot'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Brickwise 4-Column Bold KPI Row */}
      <div className="bg-white border border-zinc-200/80 rounded-3xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/80 shadow-xs">
        <button
          type="button"
          onClick={handleFitAllGarages}
          className="p-5 sm:p-6 text-left hover:bg-zinc-50/70 transition-colors rounded-tl-3xl lg:rounded-l-3xl"
        >
          <div className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-bold text-zinc-900">
            {garages.length}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            {isFr ? 'Sites vérifiés à Antananarivo' : 'Verified sites in Tana'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onProceedToGrid(selectedGarage)}
          className="p-5 sm:p-6 text-left hover:bg-zinc-50/70 transition-colors"
        >
          <div className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-bold text-zinc-900">
            {garages.length * TOTAL_SPOTS_PER_GARAGE}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            {isFr ? 'Places numérotées & verrouillées' : 'Numbered cloud-locked bays'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => scrollToAnalytics('site')}
          className="p-5 sm:p-6 text-left hover:bg-zinc-50/70 transition-colors"
        >
          <div className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-bold text-zinc-900">
            {formatAriary(minCatalogRate)}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            {isFr ? 'Tarif horaire à partir de' : 'Hourly rates starting at'}
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenReservations}
          className="p-5 sm:p-6 text-left hover:bg-zinc-50/70 transition-colors rounded-br-3xl lg:rounded-r-3xl"
        >
          <div className="font-display font-mono tabular-nums text-2xl sm:text-3xl font-bold text-emerald-700">
            {availabilityPct}%
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            {isFr
              ? `Disponibilité en direct (${openSpotsCount}/${selectedGarage.totalSpots})`
              : `Live availability (${openSpotsCount}/${selectedGarage.totalSpots})`}
          </div>
        </button>
      </div>

      {/* 4. Skot Sculptural Showcase + Brickwise Editorial Bento Value Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left 5 Cols: Editorial Trust Story + Active Reservation Card */}
        <div className="lg:col-span-5 bg-white border border-zinc-200/80 rounded-[28px] p-6 sm:p-7 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <div className="text-xs font-semibold text-red-600">
              {isFr ? 'Confiance & Simplicité' : 'Trusted Mobility'}
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 leading-tight text-balance">
              {isFr
                ? 'Réservez votre place avant même de prendre la route'
                : 'Lock your parking bay before you hit the road'}
            </h2>
            <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">
              {isFr
                ? 'Chaque réservation génère un code PRK unique et un Pass QR pour la barrière, avec paiement local (MVola, Orange Money, Airtel Money, Carte) et annulation gratuite jusqu’à T-1h.'
                : 'Every booking issues a unique PRK code and gate QR Pass, with local Mobile Money or Card checkout and free cancellation up to T-1h.'}
            </p>
          </div>

          <div className="relative aspect-[16/9] rounded-2xl overflow-hidden border border-zinc-200/80 bg-[#ecece8]">
            {facilityImgError ? (
              <div className="w-full h-full flex items-center justify-center text-xs font-medium text-zinc-600">
                {isFr
                  ? 'Parking couvert surveillé 24h/24 · Antananarivo'
                  : '24/7 guarded covered garage · Antananarivo'}
              </div>
            ) : (
              <img
                src={FACILITY_PARKING_IMAGE}
                alt={
                  isFr
                    ? 'Voitures stationnées dans un parking couvert moderne'
                    : 'Vehicles parked inside a modern covered parking garage'
                }
                referrerPolicy="no-referrer"
                onError={() => setFacilityImgError(true)}
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent p-3.5 flex items-center justify-between text-white text-[11px]">
              <span className="font-semibold">
                {isFr
                  ? 'Baies numérotées & vidéosurveillance 24/7'
                  : 'Numbered bays & 24/7 CCTV coverage'}
              </span>
              <span className="font-mono tabular-nums text-lime-300 font-semibold">
                {selectedGarage.covered
                  ? isFr
                    ? 'Couvert'
                    : 'Covered'
                  : isFr
                    ? 'Sécurisé'
                    : 'Guarded'}
              </span>
            </div>
          </div>

          <div className="bg-[#f6f6f4] border border-zinc-200/80 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-900">
                {latestActiveBooking
                  ? `${latestActiveBooking.confirmationCode}`
                  : isFr
                    ? 'Aperçu session'
                    : 'Session preview'}
              </span>
              <span className="font-mono text-zinc-500 tabular-nums">
                {activeBookingsCount}{' '}
                {isFr ? 'réservation(s) active(s)' : 'active booking(s)'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-mono tabular-nums text-lg font-bold text-zinc-900">
                <Clock className="w-4 h-4 text-zinc-500" />
                <span>
                  {slotToLabel(inspectWindow.startSlot, isFr)} →{' '}
                  {slotToLabel(inspectWindow.endSlot, isFr)}
                </span>
              </div>

              {latestActiveBooking ? (
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  {onStartNavigation && (
                    <button
                      type="button"
                      onClick={() => onStartNavigation(latestActiveBooking)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-zinc-950 bg-lime-300 hover:bg-lime-400 rounded-full transition-colors whitespace-nowrap"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>{isFr ? 'Itinéraire' : 'Route'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenPass(latestActiveBooking)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Pass QR</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenReservations}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-zinc-900 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-full transition-colors whitespace-nowrap"
                >
                  <span>{isFr ? 'Historique' : 'History'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() =>
                cart.length > 0 ? onOpenPayment() : onProceedToGrid(selectedGarage)
              }
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap"
            >
              <span>
                {cart.length > 0
                  ? isFr
                    ? `Payer (${cart.length} place${cart.length > 1 ? 's' : ''})`
                    : `Pay (${cart.length} spot${cart.length > 1 ? 's' : ''})`
                  : isFr
                    ? 'Ouvrir la grille 30 places'
                    : 'Open 30-spot grid'}
              </span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Right 7 Cols: Skot Sculptural Stone Vehicle & Quick Quote Card */}
        <div className="lg:col-span-7 bg-[#ecece8] border border-zinc-200/90 rounded-[28px] p-5 sm:p-7 flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-zinc-500">
                {isFr ? 'Configurateur véhicule & créneau' : 'Vehicle & Window Configurator'}
              </div>
              <h3 className="font-display text-xl font-bold text-zinc-900 mt-0.5">
                {selectedGarage.name}
              </h3>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono bg-white border border-zinc-200 rounded-full px-3.5 py-1.5">
              {preferredChannel === 'card' ? (
                <Wifi className="w-3.5 h-3.5 text-zinc-600 rotate-90" />
              ) : (
                <Smartphone className="w-3.5 h-3.5 text-emerald-700" />
              )}
              <span className="font-semibold text-zinc-900">{channelLabel}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-6">
              <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden border border-zinc-200/80 bg-[#e2e2dc] shadow-md">
                <VehiclePhoto
                  vehicleType={vehicleType}
                  lang={lang}
                  className="w-full h-full"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-4 py-3 flex items-end justify-between gap-2 text-white">
                  <div>
                    <div className="text-xs font-bold leading-tight">
                      {isFr
                        ? VEHICLE_MEDIA_MAP[vehicleType].labelFr
                        : VEHICLE_MEDIA_MAP[vehicleType].labelEn}
                    </div>
                    <div className="text-[11px] text-zinc-200 mt-0.5">
                      {isFr
                        ? VEHICLE_MEDIA_MAP[vehicleType].specFr
                        : VEHICLE_MEDIA_MAP[vehicleType].specEn}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] font-bold bg-lime-300 text-zinc-950 px-2 py-0.5 rounded-md shrink-0">
                    {isFr
                      ? VEHICLE_MEDIA_MAP[vehicleType].metaFr
                      : VEHICLE_MEDIA_MAP[vehicleType].metaEn}
                  </span>
                </div>
              </div>
            </div>

            <div className="md:col-span-6 grid grid-cols-2 gap-2.5">
              {VEHICLE_MEDIA_LIST.map((v) => {
                const active = vehicleType === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onUpdateVehicle(v.id, plateNumber)}
                    className={`rounded-2xl p-2 text-left transition-all border flex flex-col gap-2 ${
                      active
                        ? 'bg-zinc-900 text-white border-zinc-900 shadow-sm'
                        : 'bg-white hover:bg-zinc-50 text-zinc-900 border-zinc-200/80'
                    }`}
                  >
                    <VehiclePhoto
                      vehicleType={v.id}
                      lang={lang}
                      className="w-full aspect-[4/3] rounded-xl"
                    />
                    <div className="px-1 pb-0.5 min-w-0">
                      <div className="text-xs font-bold truncate">
                        {isFr ? v.labelFr : v.labelEn}
                      </div>
                      <div
                        className={`text-[10px] truncate ${
                          active ? 'text-lime-300' : 'text-zinc-500'
                        }`}
                      >
                        {isFr ? v.metaFr : v.metaEn}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Floating White Quick Planner & Quote Dock (Skot Bottom Card) */}
          <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center shadow-xs">
            <label className="sm:col-span-3 block space-y-1">
              <span className="text-[10px] font-medium text-zinc-500">Date</span>
              <input
                type="date"
                min={todayStr}
                value={reservationDate}
                onChange={(e) => onChangeDate(e.target.value)}
                className="w-full bg-[#f6f6f4] border border-zinc-200 rounded-xl px-2.5 py-1.5 font-mono text-xs font-semibold text-zinc-900 focus:outline-none focus:border-zinc-900"
              />
            </label>

            <label className="sm:col-span-4 block space-y-1">
              <span className="text-[10px] font-medium text-zinc-500">
                {isFr ? 'Créneau horaire' : 'Time window'}
              </span>
              <select
                value={activeWindowId}
                onChange={(e) => {
                  const found = QUICK_WINDOWS.find((w) => w.id === e.target.value);
                  if (found) {
                    onChangeInspectWindow({
                      startSlot: found.startSlot,
                      endSlot: found.endSlot,
                    });
                  }
                }}
                className="w-full bg-[#f6f6f4] border border-zinc-200 rounded-xl px-2.5 py-1.5 font-mono text-xs font-semibold text-zinc-900 focus:outline-none focus:border-zinc-900"
              >
                {QUICK_WINDOWS.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
                {activeWindowId === 'custom' && (
                  <option value="custom">
                    {slotToLabel(inspectWindow.startSlot, isFr)}–
                    {slotToLabel(inspectWindow.endSlot, isFr)}
                  </option>
                )}
              </select>
            </label>

            <div className="sm:col-span-5 flex items-center justify-between sm:justify-end gap-3 pt-1 sm:pt-0">
              <div className="text-left sm:text-right">
                <button
                  type="button"
                  onClick={() => setPlannedSpots((prev) => (prev % 3) + 1)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-600 hover:text-zinc-900"
                >
                  <Calculator className="w-3 h-3" />
                  <span>
                    {plannedSpots} {isFr ? 'place(s)' : 'spot(s)'} ·{' '}
                    {estimatedQuote.totalHours}h
                  </span>
                </button>
                <div className="font-mono tabular-nums text-base font-bold text-zinc-900">
                  {formatAriary(estimatedQuote.totalAmount)}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  cart.length > 0 ? onOpenPayment() : onProceedToGrid(selectedGarage)
                }
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{cart.length > 0 ? (isFr ? 'Payer' : 'Pay') : (isFr ? 'Réserver' : 'Book')}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-zinc-600 px-1">
            <span>
              {isFr
                ? 'Frais de service 8% inclus dans le total estimé TTC.'
                : '8% platform fee included in estimated total.'}
            </span>
            <button
              type="button"
              onClick={() => scrollToAnalytics('comparison')}
              className="inline-flex items-center gap-1 font-semibold text-zinc-900 hover:underline"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>{isFr ? 'Voir les pics d’affluence' : 'View peak analytics'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 5. Antananarivo Peak-Hour Recharts Analytics */}
      <div ref={analyticsRef}>
        <OccupancyStatsChart
          lang={lang}
          garages={garages}
          selectedGarage={selectedGarage}
          reservationDate={reservationDate}
          activeLocks={activeLocks}
          mode={chartMode}
          onModeChange={setChartMode}
        />
      </div>
    </section>
  );
}
