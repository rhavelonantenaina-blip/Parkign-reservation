import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  ArrowUp,
  Bike,
  Car,
  CheckCircle2,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  ExternalLink,
  Flag,
  Footprints,
  LocateFixed,
  MapPin,
  Navigation,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  Undo2,
  X,
} from 'lucide-react';
import {
  GARAGES,
  Lang,
  ParkingGarage,
  ReservationRecord,
  slotToLabel,
} from '@backend';
import {
  ANTANANARIVO_ORIGIN_PRESETS,
  computeCumulativeDistances,
  formatArrivalClock,
  formatDistanceLabel,
  formatDurationLabel,
  GeoPoint,
  haversineMeters,
  interpolateAlongPath,
  isQuotaError,
  projectPositionOntoPath,
} from '../utils/routeGeometry';

type NavTravelMode = 'DRIVING' | 'TWO_WHEELER' | 'WALKING';

interface NavStep {
  index: number;
  instructions: string;
  maneuver: string;
  distanceMeters: number;
  durationMs: number;
  startCumulativeMeters: number;
  endCumulativeMeters: number;
  startPoint: GeoPoint;
  endPoint: GeoPoint;
}

interface ComputedRouteState {
  path: GeoPoint[];
  cumulativeMeters: number[];
  totalDistanceMeters: number;
  totalDurationMs: number;
  distanceText: string | null;
  durationText: string | null;
  steps: NavStep[];
  viewport: google.maps.LatLngBounds | null;
}

interface LiveRouteNavigationModalProps {
  lang: Lang;
  reservation: ReservationRecord;
  garages?: ParkingGarage[];
  onOpenPass?: (reservation: ReservationRecord) => void;
  onClose: () => void;
}

type ComputeRoutesPromise = ReturnType<
  typeof google.maps.routes.Route.computeRoutes
>;

function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function ManeuverGlyph({
  maneuver,
  className = 'w-6 h-6',
}: {
  maneuver?: string;
  className?: string;
}) {
  const m = (maneuver || '').toUpperCase();
  if (m.includes('DESTINATION')) {
    return <Flag className={className} />;
  }
  if (m.includes('UTURN')) {
    return <Undo2 className={className} />;
  }
  if (m.includes('ROUNDABOUT')) {
    return <RotateCcw className={className} />;
  }
  if (m.includes('LEFT')) {
    return <CornerUpLeft className={className} />;
  }
  if (m.includes('RIGHT')) {
    return <CornerUpRight className={className} />;
  }
  return <ArrowUp className={className} />;
}

interface RouteCanvasProps {
  lang: Lang;
  garage: ParkingGarage;
  routeOrigin: GeoPoint;
  liveDriverPos: GeoPoint;
  liveHeadingDeg: number;
  travelMode: NavTravelMode;
  recomputeNonce: number;
  followCamera: boolean;
  onUserPanMap: () => void;
  onRouteComputed: (route: ComputedRouteState | null) => void;
  onLoadingChange: (loading: boolean) => void;
  onErrorChange: (error: string | null) => void;
  registerFitRoute: (fn: (() => void) | null) => void;
  traveledPath: GeoPoint[];
}

function RouteNavigationCanvas({
  lang,
  garage,
  routeOrigin,
  liveDriverPos,
  liveHeadingDeg,
  travelMode,
  recomputeNonce,
  followCamera,
  onUserPanMap,
  onRouteComputed,
  onLoadingChange,
  onErrorChange,
  registerFitRoute,
  traveledPath,
}: RouteCanvasProps) {
  const isFr = lang === 'fr';
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const mapsLib = useMapsLibrary('maps');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const traveledPolylineRef = useRef<google.maps.Polyline | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: ComputeRoutesPromise;
  } | null>(null);
  const latestViewportRef = useRef<google.maps.LatLngBounds | null>(null);

  const onRouteComputedRef = useRef(onRouteComputed);
  const onLoadingChangeRef = useRef(onLoadingChange);
  const onErrorChangeRef = useRef(onErrorChange);
  const onUserPanMapRef = useRef(onUserPanMap);

  useEffect(() => {
    onRouteComputedRef.current = onRouteComputed;
    onLoadingChangeRef.current = onLoadingChange;
    onErrorChangeRef.current = onErrorChange;
    onUserPanMapRef.current = onUserPanMap;
  });

  const originLat = routeOrigin.lat;
  const originLng = routeOrigin.lng;
  const destLat = garage.latitude;
  const destLng = garage.longitude;

  // Register fitBounds callback for "Vue globale" button
  useEffect(() => {
    if (!map) {
      registerFitRoute(null);
      return;
    }
    registerFitRoute(() => {
      if (latestViewportRef.current) {
        map.fitBounds(latestViewportRef.current, {
          top: 96,
          right: 36,
          bottom: 48,
          left: 36,
        });
      } else {
        map.panTo({ lat: destLat, lng: destLng });
        map.setZoom(14);
      }
    });
    return () => registerFitRoute(null);
  }, [map, destLat, destLng, registerFitRoute]);

  // Pause camera follow when user manually drags map
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('dragstart', () => {
      onUserPanMapRef.current();
    });
    return () => {
      listener.remove();
    };
  }, [map]);

  // Smoothly pan camera to driver's real-time position when followCamera is enabled
  useEffect(() => {
    if (!map || !followCamera) return;
    map.panTo({ lat: liveDriverPos.lat, lng: liveDriverPos.lng });
  }, [map, followCamera, liveDriverPos.lat, liveDriverPos.lng]);

  // Draw / update muted traveled-segment overlay
  useEffect(() => {
    if (!map || !mapsLib) return;
    if (traveledPath.length < 2) {
      if (traveledPolylineRef.current) {
        traveledPolylineRef.current.setMap(null);
      }
      return;
    }
    if (!traveledPolylineRef.current) {
      traveledPolylineRef.current = new mapsLib.Polyline({
        strokeColor: '#71717a',
        strokeOpacity: 0.7,
        strokeWeight: 6,
        zIndex: 4,
      });
    }
    traveledPolylineRef.current.setPath(traveledPath);
    if (traveledPolylineRef.current.getMap() !== map) {
      traveledPolylineRef.current.setMap(map);
    }
  }, [map, mapsLib, traveledPath]);

  useEffect(() => {
    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${originLat.toFixed(5)},${originLng.toFixed(5)}->${destLat.toFixed(5)},${destLng.toFixed(5)}:${travelMode}:${recomputeNonce}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      onLoadingChangeRef.current(false);
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const supportsTraffic =
        travelMode === 'DRIVING' || travelMode === 'TWO_WHEELER';

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        travelMode,
        language: isFr ? 'fr' : 'en',
        region: 'MG',
        ...(supportsTraffic
          ? {
              routingPreference: 'TRAFFIC_AWARE',
              extraComputations: ['TRAFFIC_ON_POLYLINE'],
            }
          : {}),
        fields: supportsTraffic
          ? [
              'path',
              'speedPaths',
              'distanceMeters',
              'durationMillis',
              'viewport',
              'legs',
              'localizedValues',
            ]
          : [
              'path',
              'distanceMeters',
              'durationMillis',
              'viewport',
              'legs',
              'localizedValues',
            ],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onErrorChangeRef.current(null);
    onLoadingChangeRef.current(true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingChangeRef.current(false);

        if (!routes || routes.length === 0) {
          onRouteComputedRef.current(null);
          onErrorChangeRef.current(
            isFr
              ? 'Aucun itinéraire routier trouvé vers ce parking.'
              : 'No drivable route found to this garage.',
          );
          return;
        }

        const primaryRoute = routes[0];

        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          const existingColor = polyline.get('strokeColor') as string | undefined;
          polyline.setOptions({
            strokeColor: existingColor || '#1a73e8',
            strokeOpacity: 0.95,
            strokeWeight: 7,
            zIndex: 2,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        latestViewportRef.current = primaryRoute.viewport ?? null;
        if (primaryRoute.viewport && !followCamera) {
          map.fitBounds(primaryRoute.viewport, {
            top: 96,
            right: 36,
            bottom: 48,
            left: 36,
          });
        } else if (primaryRoute.viewport && recomputeNonce === 0) {
          map.fitBounds(primaryRoute.viewport, {
            top: 96,
            right: 36,
            bottom: 48,
            left: 36,
          });
        }

        const rawPath: GeoPoint[] = (primaryRoute.path || []).map((pt) => ({
          lat: pt.lat,
          lng: pt.lng,
        }));
        const fallbackPath =
          rawPath.length >= 2
            ? rawPath
            : [
                { lat: originLat, lng: originLng },
                { lat: destLat, lng: destLng },
              ];
        const cumulativeMeters = computeCumulativeDistances(fallbackPath);

        const rawSteps = primaryRoute.legs?.[0]?.steps || [];
        let runningMeters = 0;
        const parsedSteps: NavStep[] = rawSteps.map((step, idx) => {
          const dist = Math.max(0, step.distanceMeters || 0);
          const startCum = runningMeters;
          const endCum = startCum + dist;
          runningMeters = endCum;
          const sLoc = step.startLocation;
          const eLoc = step.endLocation;
          const startPoint: GeoPoint = sLoc
            ? { lat: sLoc.lat, lng: sLoc.lng }
            : fallbackPath[0];
          const endPoint: GeoPoint = eLoc
            ? { lat: eLoc.lat, lng: eLoc.lng }
            : fallbackPath[fallbackPath.length - 1];
          const rawInstr =
            step.instructions ||
            (isFr ? 'Continuer sur l’itinéraire' : 'Continue on route');
          return {
            index: idx,
            instructions: stripHtmlTags(rawInstr),
            maneuver: step.maneuver || 'STRAIGHT',
            distanceMeters: dist,
            durationMs: step.staticDurationMillis ?? 0,
            startCumulativeMeters: startCum,
            endCumulativeMeters: endCum,
            startPoint,
            endPoint,
          };
        });

        const totalDistanceMeters =
          primaryRoute.distanceMeters ||
          cumulativeMeters[cumulativeMeters.length - 1] ||
          Math.round(
            haversineMeters(
              { lat: originLat, lng: originLng },
              { lat: destLat, lng: destLng },
            ),
          );
        const totalDurationMs =
          primaryRoute.durationMillis ??
          primaryRoute.staticDurationMillis ??
          Math.max(120000, Math.round((totalDistanceMeters / 7.5) * 1000));

        onRouteComputedRef.current({
          path: fallbackPath,
          cumulativeMeters,
          totalDistanceMeters,
          totalDurationMs,
          distanceText: primaryRoute.localizedValues?.distance ?? null,
          durationText: primaryRoute.localizedValues?.duration ?? null,
          steps: parsedSteps,
          viewport: primaryRoute.viewport ?? null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingChangeRef.current(false);
        onRouteComputedRef.current(null);

        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          onErrorChangeRef.current(
            isFr
              ? 'Limite quotidienne de calcul d’itinéraire atteinte. Utilisez le bouton Google Maps externe ci-dessous.'
              : 'Daily routing quota reached. Use the external Google Maps link below.',
          );
        } else {
          onErrorChangeRef.current(
            isFr
              ? 'Impossible de charger les données d’itinéraire. Vérifiez votre connexion ou réessayez.'
              : 'Unable to load route data. Please check your network or retry.',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    routesLib,
    map,
    originLat,
    originLng,
    destLat,
    destLng,
    travelMode,
    recomputeNonce,
    isFr,
  ]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      if (traveledPolylineRef.current) {
        traveledPolylineRef.current.setMap(null);
        traveledPolylineRef.current = null;
      }
    };
  }, []);

  return (
    <>
      {/* Live Driver Directional Marker */}
      <AdvancedMarker
        position={liveDriverPos}
        title={isFr ? 'Votre position en direct' : 'Your live position'}
        zIndex={30}
      >
        <div className="relative flex items-center justify-center">
          <span
            aria-hidden="true"
            className="w-11 h-11 rounded-full bg-blue-500/20 border border-blue-500/40 animate-ping motion-reduce:animate-none absolute"
          />
          <div
            style={{ transform: `rotate(${Math.round(liveHeadingDeg)}deg)` }}
            className="w-9 h-9 rounded-full bg-blue-600 border-[3px] border-white shadow-lg flex items-center justify-center transition-transform duration-300 ease-out"
          >
            <Navigation className="w-4 h-4 text-white fill-white -rotate-45" />
          </div>
        </div>
      </AdvancedMarker>

      {/* Reserved Parking Garage Destination Pin */}
      <AdvancedMarker
        position={{ lat: garage.latitude, lng: garage.longitude }}
        title={garage.name}
        zIndex={20}
      >
        <div className="flex flex-col items-center">
          <div className="px-2.5 py-1 rounded-full bg-zinc-900 text-white border-2 border-lime-300 shadow-lg flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-4 h-4 rounded-full bg-lime-300 text-zinc-950 font-mono text-[10px] font-bold flex items-center justify-center">
              P
            </span>
            <span className="text-[11px] font-bold max-w-[140px] truncate">
              {garage.name}
            </span>
          </div>
          <div className="w-2.5 h-2.5 bg-zinc-900 border-r-2 border-b-2 border-lime-300 rotate-45 -mt-1.5" />
        </div>
      </AdvancedMarker>
    </>
  );
}

function ApiLoadMonitor({
  lang,
  onAuthError,
}: {
  lang: Lang;
  onAuthError: (msg: string) => void;
}) {
  const status = useApiLoadingStatus();
  const isFr = lang === 'fr';
  useEffect(() => {
    if (
      status === APILoadingStatus.FAILED ||
      status === APILoadingStatus.AUTH_FAILURE
    ) {
      if (status === APILoadingStatus.AUTH_FAILURE) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      onAuthError(
        isFr
          ? 'Le chargement de la carte Google Maps a échoué. Vérifiez la clé API ou utilisez le lien Google Maps direct.'
          : 'Failed to load Google Maps. Check API configuration or use the direct Google Maps link.',
      );
    }
  }, [status, isFr, onAuthError]);
  return null;
}

export function LiveRouteNavigationModal({
  lang,
  reservation,
  garages = GARAGES,
  onOpenPass,
  onClose,
}: LiveRouteNavigationModalProps) {
  const isFr = lang === 'fr';
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  const garage = useMemo(
    () =>
      garages.find((g) => g.id === reservation.garageId) ||
      garages[0] ||
      GARAGES[0],
    [garages, reservation.garageId],
  );

  // Pick a distinct default Antananarivo preset different from destination
  const defaultPreset = useMemo(() => {
    const candidate = ANTANANARIVO_ORIGIN_PRESETS.find(
      (p) =>
        haversineMeters(p.point, {
          lat: garage.latitude,
          lng: garage.longitude,
        }) > 600,
    );
    return candidate || ANTANANARIVO_ORIGIN_PRESETS[0];
  }, [garage.latitude, garage.longitude]);

  const [originSource, setOriginSource] = useState<'gps' | 'preset'>('gps');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    defaultPreset.id,
  );
  const [gpsStatus, setGpsStatus] = useState<
    'locating' | 'active' | 'denied' | 'unsupported'
  >('locating');
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(
    null,
  );
  const [gpsSpeedKmh, setGpsSpeedKmh] = useState<number | null>(null);

  const [routeOrigin, setRouteOrigin] = useState<GeoPoint>(defaultPreset.point);
  const [liveDriverPos, setLiveDriverPos] = useState<GeoPoint>(
    defaultPreset.point,
  );
  const [gpsHeadingDeg, setGpsHeadingDeg] = useState<number | null>(null);

  const [travelMode, setTravelMode] = useState<NavTravelMode>('DRIVING');
  const [recomputeNonce, setRecomputeNonce] = useState<number>(0);
  const [followCamera, setFollowCamera] = useState<boolean>(true);
  const [simulatingDrive, setSimulatingDrive] = useState<boolean>(false);
  const [simDistanceMeters, setSimDistanceMeters] = useState<number>(0);
  const [autoReroutes, setAutoReroutes] = useState<number>(0);
  const lastRerouteTsRef = useRef<number>(0);

  const [routeData, setRouteData] = useState<ComputedRouteState | null>(null);
  const [routeLoading, setRouteLoading] = useState<boolean>(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [showAllSteps, setShowAllSteps] = useState<boolean>(false);

  const fitRouteFnRef = useRef<(() => void) | null>(null);
  const registerFitRoute = useCallback((fn: (() => void) | null) => {
    fitRouteFnRef.current = fn;
  }, []);

  const hasInitialGpsOriginRef = useRef(false);

  // Real-time browser GPS tracking (navigator.geolocation.watchPosition)
  useEffect(() => {
    if (originSource !== 'gps' || simulatingDrive) return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('unsupported');
      return;
    }

    setGpsStatus('locating');
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const nextPos: GeoPoint = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        setGpsStatus('active');
        setGpsAccuracyMeters(
          typeof position.coords.accuracy === 'number'
            ? Math.round(position.coords.accuracy)
            : null,
        );
        setGpsSpeedKmh(
          typeof position.coords.speed === 'number' &&
            position.coords.speed >= 0
            ? Math.round(position.coords.speed * 3.6)
            : null,
        );
        if (
          typeof position.coords.heading === 'number' &&
          !Number.isNaN(position.coords.heading)
        ) {
          setGpsHeadingDeg(position.coords.heading);
        }

        setLiveDriverPos(nextPos);
        if (!hasInitialGpsOriginRef.current) {
          hasInitialGpsOriginRef.current = true;
          setRouteOrigin(nextPos);
        }
      },
      () => {
        setGpsStatus('denied');
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 10000,
      },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [originSource, simulatingDrive]);

  // Live Trajectory Simulation Mode (moves smoothly along actual Google Route polyline)
  useEffect(() => {
    if (!simulatingDrive || !routeData || routeData.path.length < 2) return;
    const total =
      routeData.cumulativeMeters[routeData.cumulativeMeters.length - 1] ||
      routeData.totalDistanceMeters;
    const stepMetersPerTick =
      travelMode === 'WALKING' ? 22 : travelMode === 'TWO_WHEELER' ? 55 : 65;

    const timer = window.setInterval(() => {
      setSimDistanceMeters((prev) => {
        const next = Math.min(total, prev + stepMetersPerTick);
        const interp = interpolateAlongPath(
          routeData.path,
          next,
          routeData.cumulativeMeters,
        );
        setLiveDriverPos(interp.point);
        setGpsHeadingDeg(interp.headingDeg);
        setGpsSpeedKmh(
          travelMode === 'WALKING' ? 5 : travelMode === 'TWO_WHEELER' ? 28 : 34,
        );
        if (next >= total) {
          window.clearInterval(timer);
          setSimulatingDrive(false);
        }
        return next;
      });
    }, 500);

    return () => window.clearInterval(timer);
  }, [simulatingDrive, routeData, travelMode]);

  // Project live driver position onto route polyline for instant ETA, progress, and step tracking
  const liveProjection = useMemo(() => {
    if (!routeData || routeData.path.length < 2) return null;
    return projectPositionOntoPath(
      liveDriverPos,
      routeData.path,
      routeData.cumulativeMeters,
    );
  }, [liveDriverPos, routeData]);

  // Off-route automatic recalculation when real GPS diverges > 120m (strictly throttled)
  useEffect(() => {
    if (
      originSource !== 'gps' ||
      simulatingDrive ||
      gpsStatus !== 'active' ||
      !liveProjection
    ) {
      return;
    }
    const now = Date.now();
    if (
      liveProjection.crossTrackMeters > 120 &&
      now - lastRerouteTsRef.current >= 20000 &&
      autoReroutes < 3
    ) {
      lastRerouteTsRef.current = now;
      setAutoReroutes((c) => c + 1);
      setRouteOrigin(liveDriverPos);
      setRecomputeNonce((n) => n + 1);
    }
  }, [
    originSource,
    simulatingDrive,
    gpsStatus,
    liveProjection,
    liveDriverPos,
    autoReroutes,
  ]);

  const remainingMeters = useMemo(() => {
    if (!routeData) {
      return Math.round(
        haversineMeters(liveDriverPos, {
          lat: garage.latitude,
          lng: garage.longitude,
        }),
      );
    }
    if (!liveProjection) return routeData.totalDistanceMeters;
    const scale =
      routeData.totalDistanceMeters / Math.max(1, liveProjection.totalMeters);
    return Math.round(liveProjection.remainingMeters * scale);
  }, [routeData, liveProjection, liveDriverPos, garage.latitude, garage.longitude]);

  const remainingDurationMs = useMemo(() => {
    if (!routeData) return 0;
    const frac = liveProjection ? 1 - liveProjection.progressRatio : 1;
    return Math.max(0, Math.round(routeData.totalDurationMs * frac));
  }, [routeData, liveProjection]);

  const progressPct = liveProjection
    ? Math.round(liveProjection.progressRatio * 100)
    : 0;

  const activeStepIndex = useMemo(() => {
    if (!routeData || routeData.steps.length === 0) return 0;
    const traveled = liveProjection?.traveledMeters ?? 0;
    const found = routeData.steps.findIndex(
      (s) => traveled < s.endCumulativeMeters - 12,
    );
    return found === -1 ? routeData.steps.length - 1 : found;
  }, [routeData, liveProjection]);

  const activeStep = routeData?.steps[activeStepIndex] ?? null;
  const nextStep = routeData?.steps[activeStepIndex + 1] ?? null;

  const distanceToNextManeuver = useMemo(() => {
    if (!activeStep) return remainingMeters;
    const traveled = liveProjection?.traveledMeters ?? 0;
    return Math.max(10, Math.round(activeStep.endCumulativeMeters - traveled));
  }, [activeStep, liveProjection, remainingMeters]);

  const effectiveHeading =
    gpsHeadingDeg ?? liveProjection?.headingDeg ?? 0;

  const arrived = routeData !== null && remainingMeters <= 45;

  const traveledPolylinePath = useMemo(() => {
    if (!routeData || !liveProjection || liveProjection.traveledMeters < 15) {
      return [];
    }
    const slice = routeData.path.slice(0, liveProjection.segmentIndex + 1);
    slice.push(liveProjection.snappedPoint);
    return slice;
  }, [routeData, liveProjection]);

  const handleSelectPreset = (presetId: string) => {
    const found =
      ANTANANARIVO_ORIGIN_PRESETS.find((p) => p.id === presetId) ||
      ANTANANARIVO_ORIGIN_PRESETS[0];
    setSimulatingDrive(false);
    setSimDistanceMeters(0);
    setOriginSource('preset');
    setSelectedPresetId(found.id);
    setRouteOrigin(found.point);
    setLiveDriverPos(found.point);
  };

  const handleSwitchToLiveGps = () => {
    setSimulatingDrive(false);
    setSimDistanceMeters(0);
    hasInitialGpsOriginRef.current = false;
    setOriginSource('gps');
  };

  const handleToggleSimulation = () => {
    if (!routeData || routeData.path.length < 2) return;
    if (simulatingDrive) {
      setSimulatingDrive(false);
      return;
    }
    const total =
      routeData.cumulativeMeters[routeData.cumulativeMeters.length - 1] ||
      routeData.totalDistanceMeters;
    if (simDistanceMeters >= total - 25) {
      setSimDistanceMeters(0);
      setLiveDriverPos(routeData.path[0]);
    }
    setFollowCamera(true);
    setSimulatingDrive(true);
  };

  const handleManualRecalculate = () => {
    setRouteOrigin(liveDriverPos);
    setRecomputeNonce((n) => n + 1);
  };

  const externalGoogleMapsHref = `https://www.google.com/maps/dir/?api=1&destination=${garage.latitude},${garage.longitude}&travelmode=${travelMode === 'WALKING' ? 'walking' : travelMode === 'TWO_WHEELER' ? 'two_wheeler' : 'driving'}`;

  const minStart = reservation.spots.length
    ? Math.min(...reservation.spots.map((s) => s.startSlot))
    : 0;
  const maxEnd = reservation.spots.length
    ? Math.max(...reservation.spots.map((s) => s.endSlot))
    : 1;

  return (
    <div
      className="fixed inset-0 z-[1200] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={
        isFr
          ? `Itinéraire en direct vers ${garage.name}`
          : `Live route to ${garage.name}`
      }
    >
      <div className="bg-white border border-zinc-200 rounded-t-3xl sm:rounded-3xl max-w-5xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[94vh] text-zinc-900">
        {/* Top Header */}
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3 bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono font-bold px-2 py-0.5 rounded bg-lime-300 text-zinc-950">
                {reservation.confirmationCode}
              </span>
              <span className="text-zinc-500 font-mono tabular-nums truncate">
                {slotToLabel(minStart, isFr)}–{slotToLabel(maxEnd, isFr)} ·{' '}
                {reservation.spots
                  .map((s) => `#${String(s.spotNumber).padStart(2, '0')}`)
                  .join(', ')}
              </span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-zinc-900 truncate mt-1">
              {isFr
                ? `Itinéraire en direct · ${garage.name}`
                : `Live Navigation · ${garage.name}`}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isFr ? 'Fermer la navigation' : 'Close navigation'}
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Origin & Travel Mode Bar */}
        <div className="px-5 py-3 bg-[#f6f6f4] border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSwitchToLiveGps}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-semibold border transition-colors whitespace-nowrap ${
                originSource === 'gps' && !simulatingDrive
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <LocateFixed className="w-3.5 h-3.5" />
              <span>
                {gpsStatus === 'active'
                  ? isFr
                    ? `GPS actif${gpsAccuracyMeters ? ` (±${gpsAccuracyMeters} m)` : ''}`
                    : `Live GPS${gpsAccuracyMeters ? ` (±${gpsAccuracyMeters}m)` : ''}`
                  : gpsStatus === 'locating'
                    ? isFr
                      ? 'Localisation GPS…'
                      : 'Locating GPS…'
                    : isFr
                      ? 'GPS indisponible'
                      : 'GPS unavailable'}
              </span>
            </button>

            <label className="inline-flex items-center gap-1.5 bg-white border border-zinc-200 rounded-full px-3 min-h-[36px]">
              <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="text-zinc-500 whitespace-nowrap">
                {isFr ? 'Départ :' : 'From:'}
              </span>
              <select
                value={originSource === 'preset' ? selectedPresetId : ''}
                onChange={(e) => {
                  if (e.target.value) handleSelectPreset(e.target.value);
                }}
                aria-label={
                  isFr ? 'Point de départ à Antananarivo' : 'Antananarivo origin'
                }
                className="bg-transparent font-semibold text-zinc-900 focus:outline-none py-1 pr-1"
              >
                {originSource === 'gps' && (
                  <option value="">
                    {gpsStatus === 'active'
                      ? isFr
                        ? 'Ma position GPS'
                        : 'My GPS location'
                      : `${defaultPreset.labelFr} (${isFr ? 'secours' : 'fallback'})`}
                  </option>
                )}
                {ANTANANARIVO_ORIGIN_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {isFr ? preset.labelFr : preset.labelEn}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              disabled={!routeData || routeData.path.length < 2}
              onClick={handleToggleSimulation}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-semibold border transition-colors whitespace-nowrap disabled:opacity-45 ${
                simulatingDrive
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-white text-zinc-800 border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              {simulatingDrive ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>
                {simulatingDrive
                  ? isFr
                    ? 'Pause simulation'
                    : 'Pause preview'
                  : isFr
                    ? 'Simuler suivi en direct'
                    : 'Preview live drive'}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-white border border-zinc-200 rounded-full">
            {(
              [
                { id: 'DRIVING', icon: Car, fr: 'Voiture', en: 'Drive' },
                { id: 'TWO_WHEELER', icon: Bike, fr: 'Moto', en: 'Moto' },
                { id: 'WALKING', icon: Footprints, fr: 'À pied', en: 'Walk' },
              ] as const
            ).map((mode) => {
              const Icon = mode.icon;
              const active = travelMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setSimulatingDrive(false);
                    setSimDistanceMeters(0);
                    setTravelMode(mode.id);
                  }}
                  className={`min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-zinc-900 text-white'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{isFr ? mode.fr : mode.en}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Split Content: Google Map + Turn-by-Turn Panel */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Interactive Google Map Viewport */}
          <div className="lg:col-span-8 relative h-[360px] sm:h-[440px] lg:h-[500px] bg-[#e5e3df]">
            {apiKey ? (
              <APIProvider
                apiKey={apiKey}
                language={lang}
                region="MG"
                libraries={['routes', 'marker']}
              >
                <ApiLoadMonitor lang={lang} onAuthError={setRouteError} />
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={[
                    'gmp_mcp_codeassist_v1_aistudio',
                  ]}
                  defaultCenter={{
                    lat: garage.latitude,
                    lng: garage.longitude,
                  }}
                  defaultZoom={14}
                  gestureHandling="greedy"
                  mapTypeControl={false}
                  streetViewControl={false}
                  style={{ width: '100%', height: '100%' }}
                >
                  <RouteNavigationCanvas
                    lang={lang}
                    garage={garage}
                    routeOrigin={routeOrigin}
                    liveDriverPos={liveDriverPos}
                    liveHeadingDeg={effectiveHeading}
                    travelMode={travelMode}
                    recomputeNonce={recomputeNonce}
                    followCamera={followCamera}
                    onUserPanMap={() => setFollowCamera(false)}
                    onRouteComputed={setRouteData}
                    onLoadingChange={setRouteLoading}
                    onErrorChange={setRouteError}
                    registerFitRoute={registerFitRoute}
                    traveledPath={traveledPolylinePath}
                  />
                </GoogleMap>
              </APIProvider>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-3">
                <AlertTriangle className="w-8 h-8 text-amber-600" />
                <p className="text-sm font-semibold text-zinc-800">
                  {isFr
                    ? 'Clé Google Maps non détectée dans cet environnement.'
                    : 'Google Maps API key not configured in this environment.'}
                </p>
                <a
                  href={externalGoogleMapsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-zinc-900 text-white rounded-full"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>
                    {isFr ? 'Ouvrir Google Maps' : 'Open Google Maps'}
                  </span>
                </a>
              </div>
            )}

            {/* Google-Maps-Style Top Turn-by-Turn Maneuver Banner */}
            {arrived ? (
              <div className="absolute top-3 left-3 right-3 z-10 bg-emerald-800 text-white rounded-2xl p-3.5 shadow-xl border border-emerald-600/60 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-lime-300 text-zinc-950 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-lime-300">
                      {isFr ? 'Arrivée imminente' : 'Arrived at destination'}
                    </div>
                    <div className="font-display text-sm sm:text-base font-bold truncate">
                      {garage.name} · {garage.address}
                    </div>
                  </div>
                </div>
                {onOpenPass && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPass(reservation);
                    }}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-lime-300 text-zinc-950 hover:bg-lime-400 text-xs font-bold whitespace-nowrap"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>{isFr ? 'Pass QR barrière' : 'Open QR Pass'}</span>
                  </button>
                )}
              </div>
            ) : activeStep ? (
              <div className="absolute top-3 left-3 right-3 z-10 max-w-xl">
                <div className="bg-emerald-900/95 backdrop-blur-md text-white rounded-2xl p-3.5 shadow-xl border border-emerald-700/70 flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-emerald-800 border border-emerald-600/60 flex items-center justify-center shrink-0">
                    <ManeuverGlyph
                      maneuver={activeStep.maneuver}
                      className="w-6 h-6 text-lime-300"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-mono tabular-nums text-xs font-bold text-lime-300">
                      {isFr ? 'Dans' : 'In'}{' '}
                      {formatDistanceLabel(distanceToNextManeuver, isFr)}
                    </div>
                    <div className="text-sm font-semibold leading-snug line-clamp-2">
                      {activeStep.instructions}
                    </div>
                  </div>
                </div>

                {nextStep && (
                  <div className="mt-1.5 inline-flex items-center gap-2 bg-zinc-900/90 backdrop-blur-md text-zinc-100 rounded-xl px-3 py-1.5 text-[11px] shadow-md">
                    <span className="text-zinc-400 font-semibold">
                      {isFr ? 'Ensuite' : 'Then'}
                    </span>
                    <ManeuverGlyph
                      maneuver={nextStep.maneuver}
                      className="w-3.5 h-3.5 text-lime-300 shrink-0"
                    />
                    <span className="truncate max-w-[260px]">
                      {nextStep.instructions}
                    </span>
                  </div>
                )}
              </div>
            ) : null}

            {/* Map Camera Controls (Recenter, Fit Route, Recalculate) */}
            <div className="absolute bottom-3.5 right-3.5 z-10 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFollowCamera((v) => !v)}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold shadow-md border transition-colors whitespace-nowrap ${
                  followCamera
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white/95 text-zinc-800 border-zinc-200 hover:bg-white'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>
                  {followCamera
                    ? isFr
                      ? 'Suivi centré'
                      : 'Following'
                    : isFr
                      ? 'Recentrer'
                      : 'Recenter'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFollowCamera(false);
                  fitRouteFnRef.current?.();
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/95 text-zinc-800 border border-zinc-200 hover:bg-white shadow-md whitespace-nowrap"
              >
                <RouteIcon className="w-3.5 h-3.5" />
                <span>{isFr ? 'Vue trajet' : 'Fit route'}</span>
              </button>

              <button
                type="button"
                disabled={routeLoading}
                onClick={handleManualRecalculate}
                title={isFr ? 'Recalculer l’itinéraire' : 'Recalculate route'}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/95 text-zinc-800 border border-zinc-200 hover:bg-white shadow-md whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${routeLoading ? 'animate-spin' : ''}`}
                />
                <span>{isFr ? 'Actualiser' : 'Refresh'}</span>
              </button>
            </div>
          </div>

          {/* Right Live Telemetry & Turn-by-Turn Steps Sidebar */}
          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-zinc-200 bg-white flex flex-col lg:h-[500px]">
            {/* Live ETA & Distance Telemetry */}
            <div className="p-4 border-b border-zinc-200 space-y-3">
              {routeError ? (
                <div
                  role="alert"
                  className="bg-amber-50 border border-amber-200 text-amber-950 rounded-2xl p-3 text-xs space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>{routeError}</span>
                  </div>
                  <a
                    href={externalGoogleMapsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold underline text-amber-950"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>
                      {isFr
                        ? 'Ouvrir dans Google Maps'
                        : 'Open in Google Maps'}
                    </span>
                  </a>
                </div>
              ) : (
                <>
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold text-emerald-700">
                        {simulatingDrive
                          ? isFr
                            ? 'Suivi simulé en direct'
                            : 'Live drive preview'
                          : gpsStatus === 'active' && originSource === 'gps'
                            ? isFr
                              ? 'Suivi GPS temps réel'
                              : 'Real-time GPS tracking'
                            : isFr
                              ? 'Itinéraire Google Maps'
                              : 'Google Maps route'}
                      </div>
                      <div className="font-display font-mono tabular-nums text-2xl font-bold text-zinc-900 mt-0.5">
                        {routeLoading
                          ? '…'
                          : formatDurationLabel(remainingDurationMs, isFr)}
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-bold text-zinc-900">
                        {formatDistanceLabel(remainingMeters, isFr)}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {isFr ? 'Arrivée' : 'ETA'}{' '}
                        {formatArrivalClock(remainingDurationMs)}
                        {gpsSpeedKmh !== null ? ` · ${gpsSpeedKmh} km/h` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Route Progress Bar */}
                  <div className="space-y-1">
                    <div className="w-full h-2 bg-zinc-100 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${Math.max(4, progressPct)}%` }}
                        className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500 font-mono tabular-nums">
                      <span>{progressPct}%</span>
                      <span>{garage.address}</span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Turn-by-Turn Instructions List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-zinc-900">
                  {isFr
                    ? `Étapes (${routeData?.steps.length ?? 0})`
                    : `Steps (${routeData?.steps.length ?? 0})`}
                </h3>
                {(routeData?.steps.length ?? 0) > 4 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSteps((v) => !v)}
                    className="text-[11px] font-semibold text-zinc-600 hover:text-zinc-900 underline lg:hidden"
                  >
                    {showAllSteps
                      ? isFr
                        ? 'Réduire'
                        : 'Collapse'
                      : isFr
                        ? 'Tout voir'
                        : 'Show all'}
                  </button>
                )}
              </div>

              {routeLoading && !routeData ? (
                <div className="py-8 text-center text-xs text-zinc-500">
                  {isFr
                    ? 'Calcul de l’itinéraire optimal en cours…'
                    : 'Computing optimal route…'}
                </div>
              ) : !routeData || routeData.steps.length === 0 ? (
                <div className="py-6 text-xs text-zinc-500">
                  {isFr
                    ? 'Sélectionnez un point de départ ou activez le GPS pour afficher les instructions étape par étape.'
                    : 'Select an origin or enable GPS to display turn-by-turn steps.'}
                </div>
              ) : (
                <ol className="space-y-1.5">
                  {(showAllSteps
                    ? routeData.steps
                    : routeData.steps.slice(
                        Math.max(0, activeStepIndex),
                        Math.max(4, activeStepIndex + 6),
                      )
                  ).map((step) => {
                    const isCurrent = step.index === activeStepIndex;
                    const isDone = step.index < activeStepIndex;
                    return (
                      <li
                        key={step.index}
                        className={`rounded-xl px-3 py-2.5 border text-xs flex items-start gap-2.5 transition-colors ${
                          isCurrent
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                            : isDone
                              ? 'bg-zinc-50 border-zinc-100 text-zinc-400'
                              : 'bg-white border-zinc-200/80 text-zinc-800'
                        }`}
                      >
                        <ManeuverGlyph
                          maneuver={step.maneuver}
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            isCurrent ? 'text-emerald-700' : 'text-zinc-400'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium leading-snug">
                            {step.instructions}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums opacity-75 mt-0.5">
                            {formatDistanceLabel(step.distanceMeters, isFr)}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            {/* Bottom Actions */}
            <div className="p-3.5 border-t border-zinc-200 bg-[#f6f6f4] flex items-center gap-2">
              {onOpenPass && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPass(reservation);
                  }}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-950 bg-lime-300 hover:bg-lime-400 rounded-full transition-colors whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{isFr ? 'Pass QR' : 'QR Pass'}</span>
                </button>
              )}
              <a
                href={externalGoogleMapsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-full transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{isFr ? 'Google Maps' : 'Google Maps'}</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
