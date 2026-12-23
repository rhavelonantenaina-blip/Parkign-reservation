import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Crosshair,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  extractAvailableDistricts,
  extractGarageDistrict,
  Lang,
  ParkingGarage,
  StaffAccount,
} from '@backend';
import {
  ANTANANARIVO_CENTER,
  ANTANANARIVO_DEFAULT_ZOOM,
  MAP_TILE_OPTIONS,
  MAP_TILE_URL,
} from '../constants/mapConfig';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

interface AgentCoverageMapProps {
  lang: Lang;
  garages: ParkingGarage[];
  staffAccounts: StaffAccount[];
  selectedGarageId: string;
  onlyUncovered: boolean;
  onToggleOnlyUncovered: () => void;
  onSelectGarage: (garageId: string) => void;
}

export function AgentCoverageMap({
  lang,
  garages,
  staffAccounts,
  selectedGarageId,
  onlyUncovered,
  onToggleOnlyUncovered,
  onSelectGarage,
}: AgentCoverageMapProps) {
  const isFr = lang === 'fr';
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const markerButtonsRef = useRef<Map<string, HTMLElement>>(new Map());
  const [mapReady, setMapReady] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [selectedDistrict, setSelectedDistrict] = useState<string>('all');
  const [hoveredGarageId, setHoveredGarageId] = useState<string | null>(null);
  const pendingOverviewFlyRef = useRef(false);

  const availableDistricts = useMemo(
    () => extractAvailableDistricts(garages),
    [garages],
  );

  const agentCountByGarage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of staffAccounts) {
      if (s.status !== 'active' || s.role !== 'agent_parking' || !s.assignedGarageId) {
        continue;
      }
      counts.set(s.assignedGarageId, (counts.get(s.assignedGarageId) ?? 0) + 1);
    }
    return counts;
  }, [staffAccounts]);

  const visibleGarages = useMemo(() => {
    return garages.filter((g) => {
      if (onlyUncovered && (agentCountByGarage.get(g.id) ?? 0) > 0) {
        return false;
      }
      if (
        selectedDistrict !== 'all' &&
        extractGarageDistrict(g).toLowerCase() !== selectedDistrict.toLowerCase()
      ) {
        return false;
      }
      return true;
    });
  }, [garages, onlyUncovered, selectedDistrict, agentCountByGarage]);

  const coveredCount = useMemo(
    () => garages.filter((g) => (agentCountByGarage.get(g.id) ?? 0) > 0).length,
    [garages, agentCountByGarage],
  );

  const selectedGarage = useMemo(
    () => garages.find((g) => g.id === selectedGarageId) ?? garages[0] ?? null,
    [garages, selectedGarageId],
  );

  const selectedAgentCount = selectedGarage
    ? (agentCountByGarage.get(selectedGarage.id) ?? 0)
    : 0;

  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: ANTANANARIVO_CENTER,
      zoom: ANTANANARIVO_DEFAULT_ZOOM,
      zoomControl: false,
      scrollWheelZoom: true,
    });

    L.tileLayer(MAP_TILE_URL, MAP_TILE_OPTIONS).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    setMapReady(true);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize();
          })
        : null;
    resizeObserver?.observe(el);

    const settleTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      window.clearTimeout(settleTimer);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!mapReady || !map || !layer) return;

    layer.clearLayers();
    markerButtonsRef.current.clear();

    const listToPlot = visibleGarages.length > 0 ? visibleGarages : garages;
    for (const garage of listToPlot) {
      const count = agentCountByGarage.get(garage.id) ?? 0;
      const isSelected = garage.id === selectedGarageId;
      const shortName = garage.name.replace(/^Parking\s+/i, '').slice(0, 14);

      const bgClass = isSelected
        ? '#0f172a'
        : count > 0
          ? '#ffffff'
          : '#fffbeb';
      const textClass = isSelected
        ? '#ffffff'
        : count > 0
          ? '#0f172a'
          : '#92400e';
      const borderClass = isSelected
        ? '#0f172a'
        : count > 0
          ? '#cbd5e1'
          : '#f59e0b';
      const badgeBg = isSelected
        ? '#16a34a'
        : count > 0
          ? '#0f172a'
          : '#d97706';

      const icon = L.divIcon({
        className: 'parkgrid-marker',
        html: `<button type="button" data-coverage-marker="${garage.id}" style="display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:8px;background:${bgClass};color:${textClass};border:1px solid ${borderClass};box-shadow:${isSelected ? '0 10px 24px rgba(15,23,42,0.24)' : '0 4px 12px rgba(15,23,42,0.12)'};font-family:var(--font-body);font-size:11px;font-weight:600;white-space:nowrap;cursor:pointer;transform:translate(-50%,-50%) scale(${isSelected ? 1.07 : 1});transition:transform 200ms cubic-bezier(0.16,1,0.3,1),box-shadow 200ms ease,background-color 200ms ease,border-color 200ms ease;">
          <span>${shortName}</span>
          <span style="display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:5px;background:${badgeBg};color:#ffffff;font-family:var(--font-mono);font-size:10px;font-weight:700;">${count}</span>
        </button>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([garage.latitude, garage.longitude], { icon });
      marker.on('click', () => {
        pendingOverviewFlyRef.current = false;
        onSelectGarage(garage.id);
      });
      marker.on('mouseover', () => {
        setHoveredGarageId(garage.id);
      });
      marker.on('mouseout', () => {
        setHoveredGarageId((prev) => (prev === garage.id ? null : prev));
      });
      marker.addTo(layer);

      const btn = marker.getElement()?.querySelector<HTMLElement>('[data-coverage-marker]');
      if (btn) {
        markerButtonsRef.current.set(garage.id, btn);
      }
    }
  }, [
    mapReady,
    visibleGarages,
    garages,
    agentCountByGarage,
    selectedGarageId,
    onSelectGarage,
  ]);

  useEffect(() => {
    markerButtonsRef.current.forEach((btn, garageId) => {
      const isSelected = garageId === selectedGarageId;
      const isHovered = garageId === hoveredGarageId;
      btn.style.transform = `translate(-50%,-50%) scale(${isHovered ? 1.12 : isSelected ? 1.07 : 1})`;
      btn.style.boxShadow = isHovered
        ? '0 14px 28px rgba(15,23,42,0.28)'
        : isSelected
          ? '0 10px 24px rgba(15,23,42,0.24)'
          : '0 4px 12px rgba(15,23,42,0.12)';
    });
  }, [hoveredGarageId, selectedGarageId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;

    const reduced = prefersReducedMotion();

    if (pendingOverviewFlyRef.current) {
      pendingOverviewFlyRef.current = false;
      const targets = visibleGarages.length > 0 ? visibleGarages : garages;
      if (targets.length > 1) {
        const bounds = L.latLngBounds(
          targets.map((g) => [g.latitude, g.longitude] as [number, number]),
        );
        map.flyToBounds(bounds, {
          padding: [48, 48],
          maxZoom: 13,
          animate: !reduced,
          duration: reduced ? 0 : 0.75,
          easeLinearity: 0.25,
        });
        return;
      }
    }

    if (selectedDistrict !== 'all' && visibleGarages.length > 1) {
      const bounds = L.latLngBounds(
        visibleGarages.map((g) => [g.latitude, g.longitude] as [number, number]),
      );
      map.flyToBounds(bounds, {
        padding: [52, 52],
        maxZoom: 14,
        animate: !reduced,
        duration: reduced ? 0 : 0.75,
        easeLinearity: 0.25,
      });
      return;
    }

    const focusGarage =
      (selectedDistrict !== 'all' && visibleGarages.length === 1
        ? visibleGarages[0]
        : selectedGarage) ?? null;

    if (!focusGarage) return;

    const targetZoom =
      selectedDistrict !== 'all'
        ? Math.max(map.getZoom(), 14)
        : Math.max(map.getZoom(), ANTANANARIVO_DEFAULT_ZOOM);

    map.flyTo([focusGarage.latitude, focusGarage.longitude], targetZoom, {
      animate: !reduced,
      duration: reduced ? 0 : 0.75,
      easeLinearity: 0.25,
    });
  }, [mapReady, selectedDistrict, selectedGarage, visibleGarages, garages]);

  const handleSelectDistrict = (district: string) => {
    if (district === 'all') {
      pendingOverviewFlyRef.current = true;
      setSelectedDistrict('all');
      return;
    }
    pendingOverviewFlyRef.current = false;
    setSelectedDistrict(district);
    const matching = garages.filter(
      (g) =>
        extractGarageDistrict(g).toLowerCase() === district.toLowerCase() &&
        (!onlyUncovered || (agentCountByGarage.get(g.id) ?? 0) === 0),
    );
    const fallbackPool =
      matching.length > 0
        ? matching
        : garages.filter(
            (g) =>
              extractGarageDistrict(g).toLowerCase() === district.toLowerCase(),
          );
    if (
      fallbackPool.length > 0 &&
      !fallbackPool.some((g) => g.id === selectedGarageId)
    ) {
      onSelectGarage(fallbackPool[0].id);
    }
  };

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    const reduced = prefersReducedMotion();
    map.flyTo(ANTANANARIVO_CENTER, ANTANANARIVO_DEFAULT_ZOOM, {
      animate: !reduced,
      duration: reduced ? 0 : 0.7,
      easeLinearity: 0.25,
    });
  };

  const coveragePct =
    garages.length > 0 ? Math.round((coveredCount / garages.length) * 100) : 0;

  return (
    <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden transition-[box-shadow,border-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:shadow-md hover:border-zinc-300">
      <div className="px-5 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-sm font-bold text-zinc-950">
            {isFr ? 'Carte de couverture des parkings' : 'Site Staffing Map'}
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            {isFr
              ? 'Sélectionnez un site pour pré-remplir le formulaire d’affectation'
              : 'Select a facility to pre-fill the agent assignment form'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleOnlyUncovered}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              onlyUncovered
                ? 'bg-zinc-900 text-white border-zinc-900'
                : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{isFr ? 'Sans agent uniquement' : 'Uncovered only'}</span>
          </button>

          <button
            type="button"
            onClick={handleRecenter}
            title={isFr ? 'Recentrer sur Antananarivo' : 'Recenter map'}
            aria-label={isFr ? 'Recentrer sur Antananarivo' : 'Recenter map'}
            className="p-2 rounded-lg bg-zinc-50 text-zinc-700 border border-zinc-200 hover:bg-zinc-100 transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setIsExpanded((prev) => !prev);
              window.setTimeout(() => mapRef.current?.invalidateSize(), 60);
            }}
            title={
              isExpanded
                ? isFr
                  ? 'Taille standard'
                  : 'Standard height'
                : isFr
                  ? 'Agrandir la carte'
                  : 'Expand map'
            }
            aria-label={
              isExpanded
                ? isFr
                  ? 'Taille standard'
                  : 'Standard height'
                : isFr
                  ? 'Agrandir la carte'
                  : 'Expand map'
            }
            className={`hidden sm:inline-flex p-2 rounded-lg border transition-colors ${
              isExpanded
                ? 'bg-zinc-900 text-white border-zinc-900'
                : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
            }`}
          >
            {isExpanded ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {availableDistricts.length > 1 && (
        <div
          role="group"
          aria-label={
            isFr
              ? 'Filtrer par quartier sur la carte de couverture'
              : 'Filter coverage map by district'
          }
          className="px-5 py-2.5 bg-zinc-50/70 border-b border-zinc-200 flex items-center gap-1.5 overflow-x-auto"
        >
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-500 whitespace-nowrap shrink-0 mr-1">
            <MapPin className="w-3.5 h-3.5 text-zinc-400" />
            <span>{isFr ? 'Quartiers :' : 'Districts:'}</span>
          </span>
          <button
            type="button"
            onClick={() => handleSelectDistrict('all')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-all duration-200 whitespace-nowrap shrink-0 ${
              selectedDistrict === 'all'
                ? 'bg-zinc-950 text-white border-zinc-950 shadow-xs'
                : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
            }`}
          >
            {isFr ? 'Tous' : 'All'}
          </button>
          {availableDistricts.map((district) => {
            const active =
              selectedDistrict.toLowerCase() === district.toLowerCase();
            return (
              <button
                key={district}
                type="button"
                onClick={() => handleSelectDistrict(active ? 'all' : district)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-all duration-200 whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-zinc-950 text-white border-zinc-950 shadow-xs'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                }`}
              >
                {district}
              </button>
            );
          })}
        </div>
      )}

      <div
        className={`relative isolate z-0 bg-zinc-100 ${
          isExpanded
            ? 'h-[340px] sm:h-[480px] lg:h-[580px]'
            : 'h-[280px] sm:h-[340px] lg:h-[420px]'
        }`}
      >
        <div ref={mapContainerRef} className="w-full h-full" />

        <div className="absolute top-3 left-3 z-[400] bg-white border border-zinc-200 rounded-lg flex flex-col overflow-hidden shadow-xs">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label={isFr ? 'Zoom avant' : 'Zoom in'}
            className="w-7 h-7 flex items-center justify-center text-zinc-700 hover:bg-zinc-100 border-b border-zinc-200"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label={isFr ? 'Zoom arrière' : 'Zoom out'}
            className="w-7 h-7 flex items-center justify-center text-zinc-700 hover:bg-zinc-100"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {selectedGarage && (
        <div className="px-5 py-3 bg-zinc-50 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-zinc-900 truncate">
              {selectedGarage.name}
            </span>
            <span className="text-zinc-400">·</span>
            <span className="font-mono tabular-nums text-zinc-600 inline-flex items-center gap-1 shrink-0">
              <UserCheck className="w-3.5 h-3.5 text-zinc-700" />
              {selectedAgentCount}{' '}
              {isFr
                ? selectedAgentCount > 1
                  ? 'agents actifs'
                  : 'agent actif'
                : 'active'}
            </span>
          </div>

          <div className="flex items-center gap-3 min-w-[160px]">
            <span className="font-mono tabular-nums font-semibold text-zinc-900">
              {coveredCount}/{garages.length}
            </span>
            <div className="w-24 h-1.5 rounded-full bg-zinc-200 overflow-hidden">
              <div
                className="h-full bg-zinc-900 rounded-full transition-all duration-300"
                style={{ width: `${coveragePct}%` }}
              />
            </div>
            <span className="font-mono tabular-nums text-zinc-500">
              {coveragePct}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
