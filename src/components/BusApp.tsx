'use client';

import dynamic from 'next/dynamic';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Accessibility,
  ArrowRight,
  Bus,
  Clock,
  Crosshair,
  Loader2,
  MapPin,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import {
  FARE_STORAGE_KEY,
  type FareId,
} from '@/lib/fares';
import {
  FSA_CENTER,
  FSA_LANDMARKS,
  type FsaLandmark,
  haversineMeters,
} from '@/lib/fsa-places';
import { normalizeSearch } from '@/lib/format-transit';
import {
  type OccupancyLevel,
  type OccupancyMap,
  loadOccupancyFromStorage,
  saveOccupancyReport,
} from '@/lib/occupancy';
import type {
  BusLine,
  BusStop,
  FavoriteItem,
  GeocodedPlace,
  LineDetailsResponse,
  LineTimetableResponse,
  LineVehiclesResponse,
  PlannedRoute,
  RoutePlanResponse,
  StopDetailsResponse,
} from '@/lib/types';
import type { MapFlyTarget } from './BusMap';
import HomeOverview from './HomeOverview';
import LandmarkChips from './LandmarkChips';
import LiveTrackingView from './LiveTrackingView';
import MobileRoutePicker, { type RecentPlace } from './MobileRoutePicker';
import SearchBar from './SearchBar';
import TripGuideView from './TripGuideView';
import LinesTab from './tabs/LinesTab';
import RoutesTab from './tabs/RoutesTab';
import SchedulesTab from './tabs/SchedulesTab';
import StopsTab from './tabs/StopsTab';
import ThemeToggle, { type ResolvedTheme } from './ThemeToggle';
import FareBar from './ui/FareBar';

const BusMap = dynamic(() => import('./BusMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center app-subtle">
      <div className="flex items-center gap-2 text-xs app-text-muted">
        <Loader2 className="h-4 w-4 animate-spin app-accent-text" strokeWidth={1.5} />
        Carregando mapa de Feira de Santana
      </div>
    </div>
  ),
});

type AppTab = 'rotas' | 'paradas' | 'linhas' | 'horarios';
type MobileSubView = null | 'stop-detail' | 'tracking';
type LineSubTab = 'aovivo' | 'horarios';
type SheetSnap = 'closed' | 'half' | 'full';
type PlaceField = 'origin' | 'destination';

interface SelectedPlace {
  lat: number;
  lon: number;
  label: string;
}

const APP_TABS: Array<{ id: AppTab; label: string; icon: typeof MapPin }> = [
  { id: 'rotas', label: 'Rotas', icon: RouteIcon },
  { id: 'paradas', label: 'Paradas', icon: MapPin },
  { id: 'linhas', label: 'Linhas', icon: Bus },
  { id: 'horarios', label: 'Horários', icon: Clock },
];

const REFRESH_INTERVAL_SEC = 15;
const FAVORITES_KEY = 'busao_fsa_favorites_v1';
const RECENT_PLACES_KEY = 'busao_fsa_recent_places_v1';
const DROPOFF_ALERT_RADIUS_M = 400;

const SHEET_SNAP_PERCENT: Record<SheetSnap, number> = {
  closed: 100,
  half: 34,
  full: 0,
};

function isWithinFsaRegion(lat: number, lon: number): boolean {
  return lat >= -12.6 && lat <= -11.9 && lon >= -39.3 && lon <= -38.6;
}

function isValidFareId(raw: unknown): raw is FareId {
  return raw === 'cartao' || raw === 'estudante' || raw === 'especie';
}

export default function BusApp() {
  const isDesktop = useIsDesktop();
  const [theme, setTheme] = useState<ResolvedTheme>('light');

  // Unified navigation state (1:1 parity across Desktop and Mobile, opening on Rotas)
  const [activeTab, setActiveTab] = useState<AppTab>('rotas');
  const [mobileSubView, setMobileSubView] = useState<MobileSubView>(null);
  const [lineSubTab, setLineSubTab] = useState<LineSubTab>('aovivo');
  const [linesSavedOnly, setLinesSavedOnly] = useState(false);

  // Mobile sheet state (starts at 'half' on Rotas)
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half');
  const dragStateRef = useRef<{
    startY: number;
    startTime: number;
    sheetHeight: number;
    basePx: number;
    lastY: number;
    pointerId: number;
  } | null>(null);
  const mobileSheetWrapRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const didAutoGpsRef = useRef(false);
  const userTookCameraRef = useRef(false);
  const trackingReturnRef = useRef<'stop-detail' | AppTab>('linhas');
  const trackingReturnStopRef = useRef<{ stop: BusStop; details: StopDetailsResponse | null } | null>(null);
  const desktopTabRefs = useRef<Partial<Record<AppTab, HTMLButtonElement | null>>>({});
  const mobileTabRefs = useRef<Partial<Record<AppTab, HTMLButtonElement | null>>>({});

  const hideMobileBottomNav = mobileSubView !== null;
  const isSheetVisible = isDesktop || hideMobileBottomNav || sheetSnap !== 'closed';

  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    if (isDesktop || hideMobileBottomNav || sheetSnap !== 'closed') {
      el.removeAttribute('inert');
    } else {
      el.setAttribute('inert', '');
    }
  }, [isDesktop, hideMobileBottomNav, sheetSnap]);

  // Global lines data
  const [allLines, setAllLines] = useState<BusLine[]>([]);
  const [loadingLines, setLoadingLines] = useState(true);
  const [linesError, setLinesError] = useState<string | null>(null);

  // Omni-search bar state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchGeocodedPlaces, setSearchGeocodedPlaces] = useState<GeocodedPlace[]>([]);

  // Filter & live refresh state
  const [accessibleOnly, setAccessibleOnly] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [countdown, setCountdown] = useState(REFRESH_INTERVAL_SEC);
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);

  // Fare & local occupancy state
  const [fareId, setFareId] = useState<FareId>('cartao');
  const [occupancyReports, setOccupancyReports] = useState<OccupancyMap>({});

  // Map & Stops state
  const [searchCenter, setSearchCenter] = useState<{ lat: number; lon: number }>({
    lat: FSA_CENTER[0],
    lon: FSA_CENTER[1],
  });
  const [searchOriginLabel, setSearchOriginLabel] = useState('Centro');
  const [activeLandmarkId, setActiveLandmarkId] = useState<string | null>(null);
  const [userLocation, setUserLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [nearbyStops, setNearbyStops] = useState<BusStop[]>([]);
  const [loadingStops, setLoadingStops] = useState(false);
  const [stopsError, setStopsError] = useState<string | null>(null);
  const [flyTarget, setFlyTarget] = useState<MapFlyTarget | null>(null);
  const [fitNonce, setFitNonce] = useState(0);
  const mapActionsRef = useRef<{ zoomIn: () => void; zoomOut: () => void } | null>(null);
  const flyNonceRef = useRef(1);

  // Selected stop state
  const [selectedStop, setSelectedStop] = useState<BusStop | null>(null);
  const [stopDetails, setStopDetails] = useState<StopDetailsResponse | null>(null);
  const [loadingStopDetails, setLoadingStopDetails] = useState(false);
  const [stopDetailsError, setStopDetailsError] = useState<string | null>(null);

  // Selected line state (shared by Linhas, LiveTrackingView, Horários)
  const [selectedLine, setSelectedLine] = useState<BusLine | null>(null);
  const [scheduleLine, setScheduleLine] = useState<BusLine | null>(null);
  const [lineDetails, setLineDetails] = useState<LineDetailsResponse | null>(null);
  const [loadingLineDetails, setLoadingLineDetails] = useState(false);
  const [lineDetailsError, setLineDetailsError] = useState<string | null>(null);
  const [lineTimetable, setLineTimetable] = useState<LineTimetableResponse | null>(null);
  const [loadingTimetable, setLoadingTimetable] = useState(false);
  const [selectedDayType, setSelectedDayType] = useState<string>('');

  // Live Tracking state
  const [trackingLine, setTrackingLine] = useState<BusLine | null>(null);
  const [trackingVehicleNum, setTrackingVehicleNum] = useState<string | null>(null);
  const [targetStopCod, setTargetStopCod] = useState<number | null>(null);
  const [dropOffAlertEnabled, setDropOffAlertEnabled] = useState(false);
  const alertFiredRef = useRef<number | null>(null);

  // Guided Trip Mode ("Iniciar viagem")
  const [activeTripRoute, setActiveTripRoute] = useState<PlannedRoute | null>(null);
  const [tripStepIndex, setTripStepIndex] = useState(0);
  const [routeLineVehicles, setRouteLineVehicles] = useState<{
    cod: number;
    sgl: string;
    veiculos: LineDetailsResponse['veiculos'];
  } | null>(null);

  // Route Planner state
  const [originText, setOriginText] = useState('');
  const [destText, setDestText] = useState('');
  const [routeOrigin, setRouteOrigin] = useState<SelectedPlace | null>(null);
  const [routeDest, setRouteDest] = useState<SelectedPlace | null>(null);
  const [activePlaceField, setActivePlaceField] = useState<PlaceField | null>(null);
  const [mobileRoutePickerOpen, setMobileRoutePickerOpen] = useState(false);
  const [mobilePickerInitialField, setMobilePickerInitialField] = useState<PlaceField>('destination');
  const [mobilePickerField, setMobilePickerField] = useState<PlaceField>('destination');
  const [recentPlaces, setRecentPlaces] = useState<RecentPlace[]>([]);
  const [placeSuggestions, setPlaceSuggestions] = useState<GeocodedPlace[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [pickMode, setPickMode] = useState<PlaceField | null>(null);
  const [planningRoute, setPlanningRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [plannedRoutes, setPlannedRoutes] = useState<PlannedRoute[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [departAt, setDepartAt] = useState<string>('');

  // Favorites
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const triggerFly = useCallback((lat: number, lon: number, zoom = 15.5) => {
    flyNonceRef.current += 1;
    setFlyTarget({ lat, lon, zoom, nonce: flyNonceRef.current });
  }, []);

  // Derived flags for route/live context
  const isRoutesContext = activeTab === 'rotas' && !trackingLine && (isDesktop || mobileSubView === null);
  const isTrackingContext = Boolean(trackingLine && (isDesktop || mobileSubView === 'tracking'));

  // Persist fare preference
  const handleFareChange = useCallback((next: FareId) => {
    setFareId(next);
    try {
      window.localStorage.setItem(FARE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  // Local occupancy report handler
  const handleReportOccupancy = useCallback(
    (sgl: string, level: OccupancyLevel, vehNum?: string) => {
      setOccupancyReports((prev) => saveOccupancyReport(prev, sgl, level, vehNum));
      const label = level === 'livre' ? 'Livre' : level === 'em_pe' ? 'Em pé' : 'Lotado';
      showToast(`Lotação salva neste aparelho: ${label}`);
    },
    [showToast]
  );

  // Load persisted favorites, recents (with landmark reconciliation), fare & occupancy
  useEffect(() => {
    try {
      const rawFavs = window.localStorage.getItem(FAVORITES_KEY);
      if (rawFavs) {
        const parsed = JSON.parse(rawFavs);
        if (Array.isArray(parsed)) setFavorites(parsed);
      }

      const rawRecents = window.localStorage.getItem(RECENT_PLACES_KEY);
      if (rawRecents) {
        const parsedRecents = JSON.parse(rawRecents);
        if (Array.isArray(parsedRecents)) {
          let healed = false;
          const reconciled = parsedRecents.map((item: RecentPlace) => {
            if (!item || typeof item.label !== 'string') return item;
            const match = FSA_LANDMARKS.find(
              (lm) => normalizeSearch(lm.label) === normalizeSearch(item.label)
            );
            if (match && (item.lat !== match.lat || item.lon !== match.lon)) {
              healed = true;
              return { ...item, lat: match.lat, lon: match.lon };
            }
            return item;
          });
          setRecentPlaces(reconciled);
          if (healed) {
            window.localStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(reconciled));
          }
        }
      }

      const rawFare = window.localStorage.getItem(FARE_STORAGE_KEY);
      if (isValidFareId(rawFare)) setFareId(rawFare);

      setOccupancyReports(loadOccupancyFromStorage());
    } catch {
      // ignore
    }
  }, []);

  // Drop-off proximity alert watcher
  useEffect(() => {
    if (!dropOffAlertEnabled || !targetStopCod || !lineDetails) {
      return;
    }
    const targetStop = lineDetails.paradas.find((p) => p.cod === targetStopCod);
    if (!targetStop || typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }

    alertFiredRef.current = null;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setUserLocation({ lat: latitude, lon: longitude });
        const dist = haversineMeters(latitude, longitude, targetStop.lat, targetStop.lon);
        if (dist <= DROPOFF_ALERT_RADIUS_M && alertFiredRef.current !== targetStopCod) {
          alertFiredRef.current = targetStopCod;
          const msg = `Prepare-se para descer: ${targetStop.nome} (${dist} m)`;
          showToast(msg);
          try {
            if ('vibrate' in navigator) navigator.vibrate([200, 100, 200]);
          } catch {
            // ignore
          }
          try {
            if (
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted'
            ) {
              new Notification('Busão FSA — Próxima parada', { body: msg });
            }
          } catch {
            // ignore
          }
          setDropOffAlertEnabled(false);
        }
      },
      () => {
        // Silent watch error
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [dropOffAlertEnabled, targetStopCod, lineDetails, showToast]);

  const handleToggleDropOffAlert = useCallback(() => {
    setDropOffAlertEnabled((prev) => {
      const next = !prev;
      if (next) {
        if (!targetStopCod) {
          showToast('Toque em uma parada abaixo para definir o alerta');
          return false;
        }
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          Notification.requestPermission().catch(() => {});
        }
        showToast('Alerta de desembarque ativado (≤ 400 m)');
      } else {
        showToast('Alerta de desembarque desativado');
      }
      return next;
    });
  }, [targetStopCod, showToast]);

  const addRecentPlace = useCallback(
    (place: { label: string; subtitle?: string; lat: number; lon: number }) => {
      const key = normalizeSearch(place.label);
      setRecentPlaces((prev) => {
        const next: RecentPlace[] = [
          {
            id: `${key}-${place.lat.toFixed(4)}-${place.lon.toFixed(4)}`,
            label: place.label,
            subtitle: place.subtitle || 'Feira de Santana, BA',
            lat: place.lat,
            lon: place.lon,
          },
          ...prev.filter((item) => normalizeSearch(item.label) !== key),
        ].slice(0, 8);
        try {
          window.localStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    []
  );

  const clearRecentPlaces = useCallback(() => {
    setRecentPlaces([]);
    try {
      window.localStorage.removeItem(RECENT_PLACES_KEY);
    } catch {
      // ignore
    }
  }, []);

  const openMobileRoutePicker = useCallback(
    (preferredField?: PlaceField) => {
      let field: PlaceField = preferredField ?? (routeOrigin ? 'destination' : 'origin');
      if (!preferredField && !routeOrigin && userLocation) {
        setRouteOrigin({
          lat: userLocation.lat,
          lon: userLocation.lon,
          label: 'Minha localização',
        });
        setOriginText('Minha localização');
        field = 'destination';
      }
      setMobilePickerInitialField(field);
      setMobilePickerField(field);
      setMobileRoutePickerOpen(true);
    },
    [routeOrigin, userLocation]
  );

  const persistFavorites = useCallback((next: FavoriteItem[]) => {
    setFavorites(next);
    try {
      window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const favoriteStopsList = useMemo(
    () =>
      favorites
        .filter((f): f is Extract<FavoriteItem, { type: 'stop' }> => f.type === 'stop')
        .map((f) => ({ cod: f.cod, nome: f.nome, lat: f.lat, lon: f.lon })),
    [favorites]
  );

  const favoriteLineCodes = useMemo(
    () =>
      favorites
        .filter((f): f is Extract<FavoriteItem, { type: 'line' }> => f.type === 'line')
        .map((f) => f.cod),
    [favorites]
  );

  const isStopFavorite = useCallback(
    (cod: number) => favorites.some((f) => f.type === 'stop' && f.cod === cod),
    [favorites]
  );

  const isLineFavorite = useCallback(
    (cod: number) => favorites.some((f) => f.type === 'line' && f.cod === cod),
    [favorites]
  );

  const toggleStopFavorite = useCallback(
    (stop: BusStop) => {
      if (isStopFavorite(stop.cod)) {
        persistFavorites(favorites.filter((f) => !(f.type === 'stop' && f.cod === stop.cod)));
        showToast('Parada removida dos favoritos');
      } else {
        persistFavorites([
          { type: 'stop', cod: stop.cod, nome: stop.nome, lat: stop.lat, lon: stop.lon },
          ...favorites,
        ]);
        showToast('Parada salva nos favoritos');
      }
    },
    [favorites, isStopFavorite, persistFavorites, showToast]
  );

  const toggleLineFavorite = useCallback(
    (line: BusLine) => {
      if (isLineFavorite(line.cod)) {
        persistFavorites(favorites.filter((f) => !(f.type === 'line' && f.cod === line.cod)));
        showToast(`Linha ${line.sgl} removida dos favoritos`);
      } else {
        persistFavorites([{ type: 'line', cod: line.cod, sgl: line.sgl, nom: line.nom }, ...favorites]);
        showToast(`Linha ${line.sgl} salva nos favoritos`);
      }
    },
    [favorites, isLineFavorite, persistFavorites, showToast]
  );

  // Fetch all bus lines
  const fetchAllLines = useCallback(async () => {
    setLoadingLines(true);
    setLinesError(null);
    try {
      const res = await fetch('/api/linhas');
      if (!res.ok) throw new Error('Falha ao carregar linhas');
      const data = await res.json();
      const list = Array.isArray(data.linhas) ? (data.linhas as BusLine[]) : [];
      setAllLines(list);
      setScheduleLine((prev) => prev ?? list[0] ?? null);
    } catch {
      setLinesError('Não foi possível carregar as linhas agora');
    } finally {
      setLoadingLines(false);
    }
  }, []);

  // Fetch nearby stops
  const fetchNearbyStops = useCallback(
    async (lat: number, lon: number, label = 'Centro', raio = 1000) => {
      setLoadingStops(true);
      setStopsError(null);
      setSearchCenter({ lat, lon });
      setSearchOriginLabel(label);
      try {
        const res = await fetch(
          `/api/paradas/proximas?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&raio=${raio}`
        );
        if (!res.ok) throw new Error('Falha ao buscar paradas');
        const data = await res.json();
        setNearbyStops(Array.isArray(data.paradas) ? data.paradas : []);
      } catch {
        setStopsError('Erro ao consultar paradas próximas');
      } finally {
        setLoadingStops(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchAllLines();
    fetchNearbyStops(FSA_CENTER[0], FSA_CENTER[1], 'Centro', 1000);
  }, [fetchAllLines, fetchNearbyStops]);

  // Auto-detect current GPS on initial load (silent fallback to FSA_CENTER)
  useEffect(() => {
    if (didAutoGpsRef.current) return;
    didAutoGpsRef.current = true;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (!isWithinFsaRegion(latitude, longitude)) return;
        setUserLocation({ lat: latitude, lon: longitude });
        setRouteOrigin((prev) =>
          prev ?? { lat: latitude, lon: longitude, label: 'Minha localização' }
        );
        setOriginText((prev) => prev || 'Minha localização');
        if (!userTookCameraRef.current) {
          triggerFly(latitude, longitude, 15.6);
          fetchNearbyStops(latitude, longitude, 'Minha localização', 1000);
        }
      },
      () => {
        // Silent fallback
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }, [fetchNearbyStops, triggerFly]);

  const fetchStopDetails = useCallback(async (cod: number, acessOnly: boolean, silent = false) => {
    if (!silent) {
      setLoadingStopDetails(true);
      setStopDetailsError(null);
    } else {
      setIsRefreshingLive(true);
    }
    try {
      const res = await fetch(`/api/paradas/${cod}?acessiveis=${acessOnly ? 'true' : 'false'}`);
      if (!res.ok) throw new Error('Falha na previsão');
      const data: StopDetailsResponse = await res.json();
      setStopDetails(data);
      setStopDetailsError(null);
    } catch {
      if (!silent) setStopDetailsError('Não foi possível obter previsões desta parada');
    } finally {
      setLoadingStopDetails(false);
      setIsRefreshingLive(false);
    }
  }, []);

  const clearPlannedRoute = useCallback(() => {
    setPlannedRoutes([]);
    setSelectedRouteId(null);
    setRouteError(null);
    setPickMode(null);
  }, []);

  const clearAllRoutes = useCallback(() => {
    setOriginText('');
    setDestText('');
    setRouteOrigin(null);
    setRouteDest(null);
    setActivePlaceField(null);
    clearPlannedRoute();
  }, [clearPlannedRoute]);

  const handleSelectStop = useCallback(
    (stop: BusStop) => {
      userTookCameraRef.current = true;
      setTrackingLine(null);
      setSelectedLine(null);
      setLineDetails(null);
      setLineTimetable(null);
      setSelectedRouteId(null);
      setSelectedStop(stop);
      setActiveTab('paradas');
      setMobileSubView('stop-detail');
      setSheetSnap((prev) => (prev === 'closed' ? 'half' : prev));
      setCountdown(REFRESH_INTERVAL_SEC);
      triggerFly(stop.lat, stop.lon, 15.8);
      fetchStopDetails(stop.cod, accessibleOnly, false);
    },
    [accessibleOnly, fetchStopDetails, triggerFly]
  );

  useEffect(() => {
    if (selectedStop) {
      fetchStopDetails(selectedStop.cod, accessibleOnly, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessibleOnly]);

  const fetchTimetable = useCallback(async (cod: number) => {
    setLoadingTimetable(true);
    try {
      const res = await fetch(`/api/linhas/${cod}/horarios`);
      if (!res.ok) throw new Error('Falha nos horários');
      const data: LineTimetableResponse = await res.json();
      setLineTimetable(data);
      const dayTypes = Array.from(new Set(data.qros.map((q) => q.tipoDia)));
      if (dayTypes.length > 0) {
        const dow = new Date().getDay();
        const preferred =
          dow === 0
            ? dayTypes.find((d) => normalizeSearch(d).includes('dom'))
            : dow === 6
              ? dayTypes.find((d) => normalizeSearch(d).includes('sab'))
              : dayTypes.find((d) => normalizeSearch(d).includes('util'));
        setSelectedDayType(preferred ?? dayTypes[0]);
      }
    } catch {
      setLineTimetable({ cod, qros: [] });
    } finally {
      setLoadingTimetable(false);
    }
  }, []);

  const fetchLineDetailsFor = useCallback(async (line: BusLine) => {
    setLoadingLineDetails(true);
    setLineDetailsError(null);
    setLineDetails(null);
    setCountdown(REFRESH_INTERVAL_SEC);
    try {
      const res = await fetch(
        `/api/linhas/${line.cod}/detalhes?sgl=${encodeURIComponent(line.sgl)}`
      );
      if (!res.ok) throw new Error('Falha ao carregar linha');
      const data: LineDetailsResponse = await res.json();
      setLineDetails(data);
      setFitNonce((n) => n + 1);
      return data;
    } catch {
      setLineDetailsError('Não foi possível carregar os dados desta linha');
      return null;
    } finally {
      setLoadingLineDetails(false);
    }
  }, []);

  const handleSelectLine = useCallback(
    async (line: BusLine) => {
      setTrackingLine(null);
      setSelectedStop(null);
      setStopDetails(null);
      setSelectedRouteId(null);
      setPickMode(null);
      setSelectedLine(line);
      setScheduleLine(line);
      setActiveTab('linhas');
      setMobileSubView(null);
      setLineSubTab('aovivo');
      setSheetSnap((prev) => (prev === 'closed' ? 'half' : prev));
      setLineTimetable(null);
      setSelectedDayType('');
      await fetchLineDetailsFor(line);
    },
    [fetchLineDetailsFor]
  );

  const handleSelectScheduleLine = useCallback(
    (line: BusLine) => {
      setScheduleLine(line);
      setLineTimetable(null);
      setSelectedDayType('');
      fetchTimetable(line.cod);
    },
    [fetchTimetable]
  );

  // Open live tracking for a line & optional vehicle
  const handleStartTracking = useCallback(
    async (line: BusLine, vehicleNum?: string) => {
      if (!trackingLine) {
        trackingReturnRef.current =
          selectedStop || mobileSubView === 'stop-detail' ? 'stop-detail' : activeTab;
        trackingReturnStopRef.current =
          trackingReturnRef.current === 'stop-detail' && selectedStop
            ? { stop: selectedStop, details: stopDetails }
            : null;
      }
      setSelectedStop(null);
      setStopDetails(null);
      setPickMode(null);
      setSelectedLine(line);
      setScheduleLine(line);
      setTrackingLine(line);
      setTrackingVehicleNum(vehicleNum ?? null);
      setTargetStopCod(null);
      setDropOffAlertEnabled(false);
      setMobileSubView('tracking');
      setSheetSnap((prev) => (prev === 'closed' ? 'half' : prev));
      const sameLineLoaded = lineDetails && lineDetails.cod === line.cod;
      if (!sameLineLoaded) {
        const data = await fetchLineDetailsFor(line);
        if (data && vehicleNum) {
          const v = data.veiculos.find((item) => item.numVeicGestor === vehicleNum);
          if (v) triggerFly(v.lat, v.lon, 16);
        }
      } else if (vehicleNum) {
        const v = lineDetails.veiculos.find((item) => item.numVeicGestor === vehicleNum);
        if (v) triggerFly(v.lat, v.lon, 16);
      }
    },
    [
      trackingLine,
      selectedStop,
      stopDetails,
      activeTab,
      mobileSubView,
      fetchLineDetailsFor,
      lineDetails,
      triggerFly,
    ]
  );

  const resolveLine = useCallback(
    (codLinha: number | null, sgl: string): BusLine | null => {
      const match =
        (codLinha ? allLines.find((l) => l.cod === codLinha) : undefined) ??
        allLines.find(
          (l) =>
            l.sgl.trim().toUpperCase().replace(/^0+/, '') ===
            sgl.trim().toUpperCase().replace(/^0+/, '')
        );
      if (match) return match;
      if (codLinha) return { cod: codLinha, sgl, nom: `Linha ${sgl}` };
      return null;
    },
    [allLines]
  );

  const openLineByCodeOrSigla = useCallback(
    (codLinha: number | null, sgl: string) => {
      const found = resolveLine(codLinha, sgl);
      if (found) handleSelectLine(found);
      else showToast(`Linha ${sgl} não encontrada na lista`);
    },
    [handleSelectLine, resolveLine, showToast]
  );

  const openTrackingByCodeOrSigla = useCallback(
    (codLinha: number | null, sgl: string, vehicleNum?: string) => {
      const found = resolveLine(codLinha, sgl);
      if (found) handleStartTracking(found, vehicleNum);
      else showToast(`Linha ${sgl} não encontrada para acompanhamento`);
    },
    [handleStartTracking, resolveLine, showToast]
  );

  const openSchedulesForLine = useCallback(
    (line: BusLine) => {
      setTrackingLine(null);
      setScheduleLine(line);
      setActiveTab('horarios');
      setMobileSubView(null);
      setSheetSnap((prev) => (prev === 'closed' ? 'full' : prev));
      setLineTimetable(null);
      setSelectedDayType('');
      fetchTimetable(line.cod);
    },
    [fetchTimetable]
  );

  const openSchedulesByCodeOrSigla = useCallback(
    (codLinha: number | null, sgl: string) => {
      const found = resolveLine(codLinha, sgl);
      if (found) openSchedulesForLine(found);
      else showToast(`Horários da linha ${sgl} não encontrados`);
    },
    [openSchedulesForLine, resolveLine, showToast]
  );

  // Lazy-fetch timetable when viewing Horários tab or line horarios subtab
  useEffect(() => {
    const activeScheduleLine =
      activeTab === 'horarios' && (isDesktop || !mobileSubView)
        ? scheduleLine
        : selectedLine && lineSubTab === 'horarios'
          ? selectedLine
          : null;
    if (
      activeScheduleLine &&
      (!lineTimetable || lineTimetable.cod !== activeScheduleLine.cod) &&
      !loadingTimetable
    ) {
      fetchTimetable(activeScheduleLine.cod);
    }
  }, [
    isDesktop,
    activeTab,
    mobileSubView,
    scheduleLine,
    selectedLine,
    lineSubTab,
    lineTimetable,
    loadingTimetable,
    fetchTimetable,
  ]);

  const refreshLineVehicles = useCallback(async () => {
    const target = trackingLine ?? selectedLine;
    if (!target) return;
    setIsRefreshingLive(true);
    try {
      const itCsv = lineDetails?.codItinerarios?.join(',') ?? '';
      const params = new URLSearchParams({ sgl: target.sgl });
      if (itCsv) params.set('itinerarios', itCsv);
      const res = await fetch(`/api/linhas/${target.cod}/veiculos?${params.toString()}`);
      if (!res.ok) return;
      const data: LineVehiclesResponse = await res.json();
      setLineDetails((prev) =>
        prev && prev.cod === target.cod
          ? {
              ...prev,
              veiculos: data.veiculos,
              codItinerarios:
                data.codItinerarios.length > 0 ? data.codItinerarios : prev.codItinerarios,
              horaConsulta: data.horaConsulta,
            }
          : prev
      );
    } finally {
      setIsRefreshingLive(false);
    }
  }, [trackingLine, selectedLine, lineDetails?.codItinerarios]);

  const handleManualRefresh = useCallback(() => {
    setCountdown(REFRESH_INTERVAL_SEC);
    if (selectedStop) fetchStopDetails(selectedStop.cod, accessibleOnly, true);
    else if (trackingLine || selectedLine) refreshLineVehicles();
    else fetchNearbyStops(searchCenter.lat, searchCenter.lon, searchOriginLabel, 1000);
  }, [
    selectedStop,
    trackingLine,
    selectedLine,
    accessibleOnly,
    searchCenter,
    searchOriginLabel,
    fetchStopDetails,
    refreshLineVehicles,
    fetchNearbyStops,
  ]);

  const isSchedulesContext =
    activeTab === 'horarios' && !trackingLine && (isDesktop || !mobileSubView);
  const hasLiveTarget = Boolean(
    (selectedStop || selectedLine || trackingLine) && !isRoutesContext && !isSchedulesContext
  );
  useEffect(() => {
    if (!autoRefresh || !hasLiveTarget) return;
    const id = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          if (selectedStop) fetchStopDetails(selectedStop.cod, accessibleOnly, true);
          else if (trackingLine || selectedLine) refreshLineVehicles();
          return REFRESH_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [
    autoRefresh,
    hasLiveTarget,
    selectedStop,
    trackingLine,
    selectedLine,
    accessibleOnly,
    fetchStopDetails,
    refreshLineVehicles,
  ]);

  // Debounced geocoding suggestions (desktop inline + mobile full-screen picker)
  const effectivePlaceField = mobileRoutePickerOpen ? mobilePickerField : activePlaceField;
  const activeQueryText = effectivePlaceField === 'origin' ? originText : destText;
  useEffect(() => {
    if (!effectivePlaceField) return;
    if (mobileRoutePickerOpen && !activeQueryText.trim()) {
      setPlaceSuggestions([]);
      setLoadingSuggestions(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoadingSuggestions(true);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(activeQueryText.trim())}`);
        if (!res.ok) return;
        const data = (await res.json()) as { results?: GeocodedPlace[] };
        if (!cancelled) setPlaceSuggestions(data.results ?? []);
      } finally {
        if (!cancelled) setLoadingSuggestions(false);
      }
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [effectivePlaceField, activeQueryText, mobileRoutePickerOpen]);

  // Debounced geocoding for unified top SearchBar
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      setSearchGeocodedPlaces([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const data = (await res.json()) as { results?: GeocodedPlace[] };
        if (!cancelled) setSearchGeocodedPlaces(data.results ?? []);
      } catch {
        // ignore
      }
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const handlePlanRoute = useCallback(
    async (origin: SelectedPlace, dest: SelectedPlace, customDepartAt = departAt) => {
      userTookCameraRef.current = true;
      setPlanningRoute(true);
      setRouteError(null);
      setTrackingLine(null);
      setSelectedLine(null);
      setLineDetails(null);
      setSelectedStop(null);
      setStopDetails(null);
      setActiveTab('rotas');
      setMobileSubView(null);
      setSheetSnap((prev) => (prev === 'closed' ? 'half' : prev));
      try {
        const params = new URLSearchParams({
          oLat: String(origin.lat),
          oLon: String(origin.lon),
          dLat: String(dest.lat),
          dLon: String(dest.lon),
          oLabel: origin.label,
          dLabel: dest.label,
        });
        if (customDepartAt) params.set('departAt', customDepartAt);
        const res = await fetch(`/api/rotas/planejar?${params.toString()}`);
        if (!res.ok) throw new Error('Falha ao calcular rota');
        const data = (await res.json()) as RoutePlanResponse;
        setPlannedRoutes(data.routes);
        if (data.routes.length > 0) {
          setFlyTarget(null);
          setSelectedRouteId(data.routes[0].id);
          setFitNonce((n) => n + 1);
          window.requestAnimationFrame(() => setFitNonce((n) => n + 1));
        } else {
          setSelectedRouteId(null);
          setRouteError('Não encontramos ônibus direto nem com 1 baldeação entre esses pontos');
        }
      } catch {
        setRouteError('Erro ao calcular rotas agora. Tente novamente');
      } finally {
        setPlanningRoute(false);
      }
    },
    [departAt]
  );

  useEffect(() => {
    if (routeOrigin && routeDest && isRoutesContext) {
      handlePlanRoute(routeOrigin, routeDest, departAt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeOrigin, routeDest, departAt]);

  const handleUseGpsForOrigin = useCallback(() => {
    if (!navigator.geolocation) {
      showToast('GPS não suportado neste navegador');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setUserLocation({ lat: latitude, lon: longitude });
        setRouteOrigin({ lat: latitude, lon: longitude, label: 'Minha localização' });
        setOriginText('Minha localização');
        setActivePlaceField(null);
        setLocatingGps(false);
      },
      () => {
        setLocatingGps(false);
        showToast('Não foi possível obter seu GPS');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [showToast]);

  const handleLocateGps = useCallback(() => {
    if (!navigator.geolocation) {
      showToast('Geolocalização não suportada neste navegador');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setUserLocation({ lat: latitude, lon: longitude });
        setTrackingLine(null);
        setSelectedLine(null);
        setLineDetails(null);
        setSelectedStop(null);
        setStopDetails(null);
        setActiveLandmarkId(null);
        clearPlannedRoute();
        setRouteOrigin({ lat: latitude, lon: longitude, label: 'Minha localização' });
        setOriginText('Minha localização');
        setMobileSubView(null);
        triggerFly(latitude, longitude, 15.8);
        fetchNearbyStops(latitude, longitude, 'Minha localização', 1000);
        setLocatingGps(false);
        showToast('Localização atualizada');
      },
      () => {
        setLocatingGps(false);
        showToast('Não foi possível acessar seu GPS');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [clearPlannedRoute, fetchNearbyStops, showToast, triggerFly]);

  const handleSelectLandmark = useCallback(
    (lm: FsaLandmark) => {
      userTookCameraRef.current = true;
      setTrackingLine(null);
      setSelectedLine(null);
      setLineDetails(null);
      setSelectedStop(null);
      setStopDetails(null);
      setActiveLandmarkId(lm.id);
      clearPlannedRoute();
      setActiveTab('paradas');
      setMobileSubView(null);
      triggerFly(lm.lat, lm.lon, lm.zoom ?? 15.5);
      fetchNearbyStops(lm.lat, lm.lon, lm.label, 1000);
      if (!isDesktop) {
        setSheetSnap('half');
      }
    },
    [clearPlannedRoute, fetchNearbyStops, isDesktop, triggerFly]
  );

  const handleResetHome = useCallback(() => {
    setTrackingLine(null);
    setSelectedLine(null);
    setLineDetails(null);
    setSelectedStop(null);
    setStopDetails(null);
    setActiveLandmarkId(null);
    clearPlannedRoute();
    setActiveTab('rotas');
    setMobileSubView(null);
    if (!isDesktop) setSheetSnap('half');
    if (userLocation) {
      triggerFly(userLocation.lat, userLocation.lon, 15.6);
      fetchNearbyStops(userLocation.lat, userLocation.lon, 'Minha localização', 1000);
    } else {
      triggerFly(FSA_CENTER[0], FSA_CENTER[1], 13.5);
      fetchNearbyStops(FSA_CENTER[0], FSA_CENTER[1], 'Centro', 1000);
    }
  }, [clearPlannedRoute, fetchNearbyStops, isDesktop, triggerFly, userLocation]);

  const handleMapClick = useCallback(
    (lat: number, lon: number) => {
      if (pickMode) {
        const label = `Ponto (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
        if (pickMode === 'origin') {
          setRouteOrigin({ lat, lon, label });
          setOriginText(label);
        } else {
          setRouteDest({ lat, lon, label });
          setDestText(label);
        }
        setPickMode(null);
        setActiveTab('rotas');
        setMobileSubView(null);
        setSheetSnap('half');
        return;
      }
      if (selectedLine || trackingLine || isRoutesContext) return;
      setSelectedStop(null);
      setStopDetails(null);
      setActiveLandmarkId(null);
      setActiveTab('paradas');
      setMobileSubView(null);
      fetchNearbyStops(lat, lon, 'Ponto no mapa', 1000);
    },
    [pickMode, selectedLine, trackingLine, isRoutesContext, fetchNearbyStops]
  );

  const routeToPlace = useCallback(
    (place: { label: string; lat: number; lon: number }) => {
      userTookCameraRef.current = true;
      setTrackingLine(null);
      setSelectedLine(null);
      setLineDetails(null);
      setSelectedStop(null);
      setStopDetails(null);
      addRecentPlace(place);
      setDestText(place.label);
      setRouteDest({ lat: place.lat, lon: place.lon, label: place.label });
      if (!routeOrigin) {
        if (userLocation) {
          setOriginText('Minha localização');
          setRouteOrigin({
            lat: userLocation.lat,
            lon: userLocation.lon,
            label: 'Minha localização',
          });
        } else {
          setOriginText(searchOriginLabel);
          setRouteOrigin({
            lat: searchCenter.lat,
            lon: searchCenter.lon,
            label: searchOriginLabel,
          });
        }
      }
      setActiveTab('rotas');
      setMobileSubView(null);
      setSheetSnap('half');
    },
    [addRecentPlace, routeOrigin, searchCenter.lat, searchCenter.lon, searchOriginLabel, userLocation]
  );

  const filteredLines = useMemo(() => {
    const q = normalizeSearch(searchQuery.trim());
    if (!q) return allLines;
    return allLines.filter(
      (l) => normalizeSearch(l.sgl).includes(q) || normalizeSearch(l.nom).includes(q)
    );
  }, [allLines, searchQuery]);

  const matchedLandmarks = useMemo(() => {
    const q = normalizeSearch(searchQuery.trim());
    if (!q) return [];
    return FSA_LANDMARKS.filter((lm) => normalizeSearch(lm.label).includes(q));
  }, [searchQuery]);

  const visibleVehicles = useMemo(() => {
    const list = lineDetails?.veiculos ?? [];
    if (!accessibleOnly) return list;
    const hasFlags = list.some((v) => v.acessivel !== undefined);
    return hasFlags ? list.filter((v) => v.acessivel) : list;
  }, [lineDetails?.veiculos, accessibleOnly]);

  const activePlannedRoute = isRoutesContext
    ? plannedRoutes.find((r) => r.id === selectedRouteId) ?? null
    : null;

  // Fetch real live vehicles for the selected route's primary bus line (no fake buses)
  useEffect(() => {
    const firstBus = activePlannedRoute?.legs.find((l) => l.type === 'bus');
    if (!firstBus || activeTripRoute) {
      if (!activeTripRoute) setRouteLineVehicles(null);
      return;
    }
    let cancelled = false;
    const loadVehicles = async () => {
      try {
        const res = await fetch(
          `/api/linhas/${firstBus.codLinha}/veiculos?sgl=${encodeURIComponent(firstBus.sgl)}`
        );
        if (!res.ok) return;
        const data: LineVehiclesResponse = await res.json();
        if (!cancelled) {
          setRouteLineVehicles({
            cod: firstBus.codLinha,
            sgl: firstBus.sgl,
            veiculos: data.veiculos ?? [],
          });
        }
      } catch {
        // Silent fallback: keep map without fake buses
      }
    };
    loadVehicles();
    const id = window.setInterval(loadVehicles, REFRESH_INTERVAL_SEC * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [activePlannedRoute, activeTripRoute]);

  const activeLineObj = trackingLine ?? selectedLine;
  const mapStops = activeLineObj && lineDetails ? lineDetails.paradas : nearbyStops;

  // Sheet drag gestures (GPU translate3d, zero reflow)
  const cycleSheet = () => {
    setSheetSnap((prev) => (prev === 'closed' ? 'half' : prev === 'half' ? 'full' : 'closed'));
  };

  const handleDragStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    const wrap = mobileSheetWrapRef.current;
    if (!wrap) return;
    const sheetHeight = wrap.getBoundingClientRect().height || 1;
    const basePx = sheetHeight * (SHEET_SNAP_PERCENT[sheetSnap] / 100);
    dragStateRef.current = {
      startY: e.clientY,
      lastY: e.clientY,
      startTime: performance.now(),
      sheetHeight,
      basePx,
      pointerId: e.pointerId,
    };
    wrap.style.transition = 'none';
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    const wrap = mobileSheetWrapRef.current;
    if (!drag || !wrap) return;
    drag.lastY = e.clientY;
    const deltaY = e.clientY - drag.startY;
    const clampedPx = Math.max(0, Math.min(drag.sheetHeight, drag.basePx + deltaY));
    wrap.style.transform = `translate3d(0, ${clampedPx}px, 0)`;
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    const wrap = mobileSheetWrapRef.current;
    dragStateRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!drag || !wrap) return;

    const endY = e.clientY || drag.lastY;
    const deltaY = endY - drag.startY;
    const elapsedMs = Math.max(16, performance.now() - drag.startTime);
    const velocity = deltaY / elapsedMs;

    wrap.style.transition = '';
    wrap.style.transform = '';

    if (Math.abs(deltaY) < 8) {
      cycleSheet();
      return;
    }
    if (velocity < -0.45) {
      setSheetSnap('full');
      return;
    }
    if (velocity > 0.45 && !hideMobileBottomNav) {
      setSheetSnap('closed');
      return;
    }

    const finalRatio = Math.max(0, Math.min(1, (drag.basePx + deltaY) / drag.sheetHeight));
    if (finalRatio < 0.22) setSheetSnap('full');
    else if (finalRatio < 0.72 || hideMobileBottomNav) setSheetSnap('half');
    else setSheetSnap('closed');
  };

  // Unified tab handlers (identical 4 tabs across Desktop & Mobile)
  const handleTabClick = (id: AppTab) => {
    setTrackingLine(null);
    setActiveTripRoute(null);
    setMobileSubView(null);
    if (id === 'rotas') {
      if (!routeOrigin && userLocation) {
        setRouteOrigin({
          lat: userLocation.lat,
          lon: userLocation.lon,
          label: 'Minha localização',
        });
        setOriginText('Minha localização');
      }
      setSelectedLine(null);
      setLineDetails(null);
      if (!isDesktop) {
        if (activeTab === 'rotas') {
          setSheetSnap((prev) => (prev === 'closed' ? 'half' : 'closed'));
          return;
        }
        setSheetSnap('half');
      }
    } else if (id === 'horarios') {
      setSelectedLine(null);
      setLineDetails(null);
      if (!isDesktop) setSheetSnap('full');
    } else if (id === 'linhas') {
      if (!isDesktop) setSheetSnap('full');
    } else if (id === 'paradas') {
      if (!isDesktop) setSheetSnap('half');
    }
    setActiveTab(id);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number, mobile: boolean) => {
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % APP_TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + APP_TABS.length) % APP_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = APP_TABS.length - 1;
    else return;
    e.preventDefault();
    const target = APP_TABS[nextIdx];
    handleTabClick(target.id);
    const refs = mobile ? mobileTabRefs : desktopTabRefs;
    refs.current[target.id]?.focus();
  };

  const restoreFromTracking = useCallback(() => {
    const dest = trackingReturnRef.current;
    setTrackingLine(null);
    setDropOffAlertEnabled(false);

    if (dest === 'stop-detail') {
      const saved = trackingReturnStopRef.current;
      trackingReturnStopRef.current = null;
      if (saved) {
        setSelectedLine(null);
        setLineDetails(null);
        setSelectedStop(saved.stop);
        setStopDetails(saved.details);
        setActiveTab('paradas');
        setMobileSubView('stop-detail');
        if (!isDesktop) setSheetSnap('half');
        return;
      }
      setActiveTab('paradas');
      setMobileSubView(null);
      if (!isDesktop) setSheetSnap('half');
      return;
    }

    trackingReturnStopRef.current = null;
    setActiveTab(dest);
    setMobileSubView(null);
    if (!isDesktop) {
      setSheetSnap(dest === 'horarios' || dest === 'linhas' ? 'full' : 'half');
    }
  }, [isDesktop]);

  const handleExitMobileSubView = useCallback(() => {
    if (mobileSubView === 'tracking') {
      restoreFromTracking();
      return;
    }
    if (mobileSubView === 'stop-detail') {
      setSelectedStop(null);
      setStopDetails(null);
    }
    setMobileSubView(null);
    setSheetSnap('half');
  }, [mobileSubView, restoreFromTracking]);

  useEffect(() => {
    if (isDesktop || !hideMobileBottomNav) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleExitMobileSubView();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isDesktop, hideMobileBottomNav, handleExitMobileSubView]);

  const mobileSheetTransform = `translate3d(0, ${
    hideMobileBottomNav && sheetSnap === 'closed' ? SHEET_SNAP_PERCENT.half : SHEET_SNAP_PERCENT[sheetSnap]
  }%, 0)`;

  const activeRouteSummary =
    plannedRoutes.length > 0 && originText && destText
      ? `${originText} → ${destText}`
      : null;

  const searchBarProps = {
    query: searchQuery,
    onQueryChange: setSearchQuery,
    matchedLandmarks,
    geocodedPlaces: searchGeocodedPlaces,
    filteredLines,
    accessibleOnly,
    onToggleAccessible: () => {
      setAccessibleOnly((prev) => {
        const next = !prev;
        showToast(next ? 'Filtro de acessibilidade ativado' : 'Mostrando todos os veículos');
        return next;
      });
    },
    onResetHome: handleResetHome,
    onSelectLandmark: handleSelectLandmark,
    onRouteToLandmark: (lm: FsaLandmark) => routeToPlace({ label: lm.label, lat: lm.lat, lon: lm.lon }),
    onRouteToPlace: routeToPlace,
    onSelectLine: handleSelectLine,
    onThemeChange: setTheme,
  };

  // Shared panel renderers
  const stopsPanel = (
    <StopsTab
      selectedStop={selectedStop}
      stopDetails={stopDetails}
      loadingStopDetails={loadingStopDetails}
      stopDetailsError={stopDetailsError}
      nearbyStops={nearbyStops}
      loadingStops={loadingStops}
      stopsError={stopsError}
      searchOriginLabel={searchOriginLabel}
      accessibleOnly={accessibleOnly}
      isStopFavorite={isStopFavorite}
      onToggleStopFavorite={toggleStopFavorite}
      onBackToNearby={() => {
        setSelectedStop(null);
        setStopDetails(null);
        if (!isDesktop) setMobileSubView(null);
      }}
      onSelectStop={handleSelectStop}
      onOpenLine={openLineByCodeOrSigla}
      onTrackLine={openTrackingByCodeOrSigla}
      onRouteToStop={(stop) => routeToPlace({ label: stop.nome, lat: stop.lat, lon: stop.lon })}
      onToggleAccessible={() => {
        setAccessibleOnly((prev) => {
          const next = !prev;
          showToast(next ? 'Filtro de acessibilidade ativado' : 'Mostrando todos os veículos');
          return next;
        });
      }}
      showAccessibleToggle={!isDesktop}
      occupancyReports={occupancyReports}
      showGoToRoutesCta={false}
      onGoToRoutes={() => {
        if (!isDesktop) openMobileRoutePicker();
        else {
          if (!routeOrigin && userLocation) {
            setRouteOrigin({
              lat: userLocation.lat,
              lon: userLocation.lon,
              label: 'Minha localização',
            });
            setOriginText('Minha localização');
          }
          setActiveTab('rotas');
        }
      }}
      onRetryStops={() =>
        fetchNearbyStops(searchCenter.lat, searchCenter.lon, searchOriginLabel, 1000)
      }
      onRetryStopDetails={() =>
        selectedStop && fetchStopDetails(selectedStop.cod, accessibleOnly, false)
      }
    />
  );

  const linesPanel = (
    <LinesTab
      allLines={allLines}
      globalSearchQuery={searchQuery}
      onClearGlobalSearch={() => setSearchQuery('')}
      loadingLines={loadingLines}
      linesError={linesError}
      selectedLine={selectedLine}
      lineSubTab={lineSubTab}
      onLineSubTabChange={setLineSubTab}
      lineDetails={lineDetails}
      loadingLineDetails={loadingLineDetails}
      lineDetailsError={lineDetailsError}
      visibleVehicles={visibleVehicles}
      lineTimetable={lineTimetable}
      loadingTimetable={loadingTimetable}
      selectedDayType={selectedDayType}
      onSelectDayType={setSelectedDayType}
      isLineFavorite={isLineFavorite}
      onToggleLineFavorite={toggleLineFavorite}
      onSelectLine={handleSelectLine}
      onBackToList={() => {
        setSelectedLine(null);
        setLineDetails(null);
        setLineTimetable(null);
      }}
      onSelectStop={handleSelectStop}
      onFocusVehicle={(lat, lon) => triggerFly(lat, lon, 16)}
      onRetryLines={fetchAllLines}
      onRetryLineDetails={() => selectedLine && handleSelectLine(selectedLine)}
      savedOnly={linesSavedOnly}
      onSavedOnlyChange={setLinesSavedOnly}
      favoriteStops={favoriteStopsList}
      onTrackLine={handleStartTracking}
      occupancyReports={occupancyReports}
    />
  );

  const schedulesPanel = (
    <SchedulesTab
      allLines={allLines}
      loadingLines={loadingLines}
      favoriteLineCodes={favoriteLineCodes}
      selectedLine={scheduleLine}
      onSelectLine={handleSelectScheduleLine}
      lineTimetable={
        lineTimetable && scheduleLine && lineTimetable.cod === scheduleLine.cod
          ? lineTimetable
          : null
      }
      loadingTimetable={loadingTimetable}
      selectedDayType={selectedDayType}
      onSelectDayType={setSelectedDayType}
      fareId={fareId}
      onFareChange={handleFareChange}
      onTrackLine={(line) => handleStartTracking(line)}
    />
  );

  const routesPanel = (
    <RoutesTab
      isDesktop={isDesktop}
      onOpenMobilePicker={(field) => openMobileRoutePicker(field)}
      onBack={!isDesktop ? clearAllRoutes : undefined}
      referenceCenter={routeOrigin ?? userLocation ?? searchCenter}
      recentPlaces={recentPlaces}
      onQuickDestination={routeToPlace}
      originText={originText}
      destText={destText}
      onOriginTextChange={(v) => {
        setOriginText(v);
        setRouteOrigin(null);
      }}
      onDestTextChange={(v) => {
        setDestText(v);
        setRouteDest(null);
      }}
      onClearOrigin={() => {
        setOriginText('');
        setRouteOrigin(null);
      }}
      onClearDest={() => {
        setDestText('');
        setRouteDest(null);
      }}
      activePlaceField={activePlaceField}
      onActivePlaceFieldChange={setActivePlaceField}
      placeSuggestions={placeSuggestions}
      loadingSuggestions={loadingSuggestions}
      onPickSuggestion={(field, place) => {
        const picked: SelectedPlace = {
          lat: place.lat,
          lon: place.lon,
          label: place.label,
        };
        addRecentPlace(place);
        if (field === 'origin') {
          setOriginText(place.label);
          setRouteOrigin(picked);
        } else {
          setDestText(place.label);
          setRouteDest(picked);
        }
        setActivePlaceField(null);
      }}
      onUseGpsForOrigin={handleUseGpsForOrigin}
      onStartPickOnMap={(field) => {
        setPickMode(field);
        setSheetSnap('closed');
      }}
      onSwapEndpoints={() => {
        const tmpText = originText;
        const tmpPlace = routeOrigin;
        setOriginText(destText);
        setRouteOrigin(routeDest);
        setDestText(tmpText);
        setRouteDest(tmpPlace);
      }}
      onSelectPreset={(o, d) => {
        setOriginText(o.label);
        setDestText(d.label);
        setRouteOrigin(o);
        setRouteDest(d);
      }}
      planningRoute={planningRoute}
      routeError={routeError}
      plannedRoutes={plannedRoutes}
      selectedRouteId={selectedRouteId}
      onSelectRoute={(id) => {
        setSelectedRouteId(id);
        setFitNonce((n) => n + 1);
      }}
      onClearAll={clearAllRoutes}
      onRetryRoute={() => routeOrigin && routeDest && handlePlanRoute(routeOrigin, routeDest, departAt)}
      onOpenLine={openLineByCodeOrSigla}
      onOpenSchedules={openSchedulesByCodeOrSigla}
      onTrackLine={openTrackingByCodeOrSigla}
      onStartTrip={(route) => {
        setActiveTripRoute(route);
        setTripStepIndex(0);
        setSelectedRouteId(route.id);
        setTrackingLine(null);
        setDropOffAlertEnabled(false);
        const firstBus = route.legs.find((l) => l.type === 'bus');
        if (firstBus) {
          fetchLineDetailsFor({
            cod: firstBus.codLinha,
            sgl: firstBus.sgl,
            nom: firstBus.nom,
          });
        }
        setFitNonce((n) => n + 1);
      }}
      locatingGps={locatingGps}
      fareId={fareId}
      onFareChange={handleFareChange}
      occupancyReports={occupancyReports}
      departAt={departAt}
      onDepartAtChange={setDepartAt}
      onInspectStop={(s) =>
        handleSelectStop({
          cod: s.cod,
          siu: '',
          nome: s.nome,
          lat: s.lat,
          lon: s.lon,
        })
      }
    />
  );

  const tripPanel = activeTripRoute ? (
    <TripGuideView
      route={activeTripRoute}
      stepIndex={tripStepIndex}
      onStepChange={(idx) => {
        setTripStepIndex(idx);
        const leg = activeTripRoute.legs[idx];
        if (leg && leg.type === 'bus') {
          fetchLineDetailsFor({ cod: leg.codLinha, sgl: leg.sgl, nom: leg.nom });
        }
      }}
      activeLineDetails={lineDetails}
      loadingLine={loadingLineDetails}
      dropOffAlertEnabled={dropOffAlertEnabled}
      onToggleDropOffAlert={(stopCod) => {
        setTargetStopCod(stopCod);
        setDropOffAlertEnabled((prev) => {
          const next = !prev;
          if (next) {
            if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
              Notification.requestPermission().catch(() => {});
            }
            showToast('Alerta de desembarque ativado (≤ 400 m)');
          } else {
            showToast('Alerta de desembarque desativado');
          }
          return next;
        });
      }}
      onOpenSchedules={openSchedulesForLine}
      onClose={() => {
        setActiveTripRoute(null);
        setDropOffAlertEnabled(false);
        setFitNonce((n) => n + 1);
      }}
      onFocusCoords={(lat, lon, zoom) => triggerFly(lat, lon, zoom ?? 15.8)}
    />
  ) : null;

  const trackingPanel = trackingLine ? (
    <LiveTrackingView
      line={trackingLine}
      lineDetails={lineDetails && lineDetails.cod === trackingLine.cod ? lineDetails : null}
      loading={loadingLineDetails}
      selectedVehicleNum={trackingVehicleNum}
      onSelectVehicle={setTrackingVehicleNum}
      targetStopCod={targetStopCod}
      onSelectTargetStop={setTargetStopCod}
      dropOffAlertEnabled={dropOffAlertEnabled}
      onToggleDropOffAlert={handleToggleDropOffAlert}
      fareId={fareId}
      onFareChange={handleFareChange}
      occupancyReports={occupancyReports}
      onReportOccupancy={handleReportOccupancy}
      onOpenSchedules={openSchedulesForLine}
      onClose={restoreFromTracking}
      onFocusVehicle={(lat, lon) => triggerFly(lat, lon, 16)}
      userLocation={userLocation}
    />
  ) : null;

  const hasActiveMobileRoutes =
    !isDesktop &&
    activeTab === 'rotas' &&
    mobileSubView === null &&
    (plannedRoutes.length > 0 || planningRoute || Boolean(routeError));

  const homeOverviewPanel = (
    <HomeOverview
      originLabel={routeOrigin?.label ?? (userLocation ? 'Minha localização' : searchOriginLabel)}
      referenceCenter={routeOrigin ?? userLocation ?? searchCenter}
      recentPlaces={recentPlaces}
      nearbyStops={nearbyStops}
      loadingStops={loadingStops}
      searchOriginLabel={searchOriginLabel}
      onSelectStop={handleSelectStop}
      onOpenAllStops={() => {
        setSelectedStop(null);
        setStopDetails(null);
        setActiveTab('paradas');
        setMobileSubView(null);
        setSheetSnap('full');
      }}
      onOpenRoutePicker={(field) => openMobileRoutePicker(field)}
      onQuickDestination={routeToPlace}
      favoriteCount={favorites.length}
      onOpenSaved={() => {
        setSelectedLine(null);
        setLinesSavedOnly(true);
        setActiveTab('linhas');
        setMobileSubView(null);
        setSheetSnap('full');
      }}
      fareId={fareId}
      onFareChange={handleFareChange}
    />
  );

  const mobileSheetBottomClass = hideMobileBottomNav
    ? 'bottom-0'
    : 'bottom-[calc(4rem+env(safe-area-inset-bottom))]';

  return (
    <div className="relative h-dvh w-screen overflow-hidden app-surface">
      {/* Full-screen Map */}
      <div className="absolute inset-0 z-0">
        <BusMap
          theme={theme}
          stops={mapStops}
          selectedStopCod={selectedStop?.cod ?? targetStopCod ?? null}
          searchCenter={searchCenter}
          userLocation={userLocation}
          itineraries={activeLineObj && lineDetails ? lineDetails.itinerarios : []}
          vehicles={
            activeTripRoute
              ? lineDetails?.veiculos ?? []
              : activePlannedRoute && routeLineVehicles
                ? routeLineVehicles.veiculos
                : activeLineObj
                  ? visibleVehicles
                  : []
          }
          activeLineSigla={
            activeTripRoute
              ? activeTripRoute.legs.find((l) => l.type === 'bus')?.sgl ?? null
              : activePlannedRoute && routeLineVehicles
                ? routeLineVehicles.sgl
                : activeLineObj?.sgl ?? null
          }
          plannedRoute={activeTripRoute ?? activePlannedRoute}
          routeOrigin={isRoutesContext ? routeOrigin : null}
          routeDestination={isRoutesContext ? routeDest : null}
          selectedLandmark={
            activeLandmarkId
              ? (() => {
                  const lm = FSA_LANDMARKS.find((item) => item.id === activeLandmarkId);
                  return lm ? { lat: lm.lat, lon: lm.lon, label: lm.label } : null;
                })()
              : null
          }
          pickMode={pickMode}
          sheetSnap={hideMobileBottomNav && sheetSnap === 'closed' ? 'half' : sheetSnap}
          bottomNavVisible={!hideMobileBottomNav}
          subViewActive={hideMobileBottomNav || activeTab !== 'paradas'}
          hasLivePill={hasLiveTarget}
          flyTarget={flyTarget}
          fitNonce={fitNonce}
          onStopClick={handleSelectStop}
          onMapClick={handleMapClick}
          onMapReady={(actions) => {
            mapActionsRef.current = actions;
          }}
        />
      </div>

      {/* Desktop pick-on-map banner */}
      {pickMode && (
        <div className="fixed left-1/2 top-16 z-40 hidden -translate-x-1/2 items-center gap-2 rounded-xl border app-border app-accent-bg px-4 py-2 text-xs font-medium shadow-md md:flex">
          <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>Toque no mapa para {pickMode === 'origin' ? 'origem' : 'destino'}</span>
          <button
            type="button"
            onClick={() => {
              setPickMode(null);
              setSheetSnap('half');
            }}
            className="ml-1 rounded-md bg-black/15 px-2 py-0.5 text-xs hover:bg-black/25 cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Mobile Top Header Stack — Clean Uber-style floating chrome, zero duplicate search */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex flex-col gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:hidden">
        {!hideMobileBottomNav && sheetSnap !== 'full' && (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleResetHome}
              aria-label="Busão FSA — Voltar ao início"
              className="pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl border app-panel px-2.5 text-left transition-colors duration-150 active:scale-[0.98] cursor-pointer"
            >
              <img
                src="/icons/icon-192.png"
                alt=""
                aria-hidden="true"
                className="h-6 w-6 rounded-lg object-cover shadow-xs"
              />
              <span className="text-xs font-semibold tracking-tight">Busão FSA</span>
            </button>

            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={searchBarProps.onToggleAccessible}
                aria-pressed={accessibleOnly}
                aria-label={
                  accessibleOnly
                    ? 'Desativar filtro de ônibus acessíveis'
                    : 'Filtrar somente ônibus acessíveis'
                }
                title="Somente ônibus acessíveis"
                className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors duration-150 active:scale-[0.98] cursor-pointer ${
                  accessibleOnly
                    ? 'border-[var(--accent)] app-accent-soft'
                    : 'app-panel app-text-secondary hover:text-[var(--text-primary)]'
                }`}
              >
                <Accessibility className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
              </button>
              <ThemeToggle
                onResolvedChange={setTheme}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border app-panel app-text-secondary transition-colors duration-150 hover:text-[var(--text-primary)] active:scale-[0.98] cursor-pointer"
              />
            </div>
          </div>
        )}

        {!hideMobileBottomNav && activeTab === 'paradas' && sheetSnap !== 'full' && (
          <LandmarkChips
            activeLandmarkId={activeLandmarkId}
            onSelectLandmark={handleSelectLandmark}
          />
        )}

        {hasLiveTarget && (
          <div className="pointer-events-auto flex items-center self-end overflow-hidden rounded-xl border app-panel">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              aria-label={autoRefresh ? 'Pausar atualização automática' : 'Retomar atualização automática'}
              className="flex h-10 items-center gap-1.5 pl-3 pr-2 text-xs font-medium cursor-pointer"
            >
              {autoRefresh ? (
                <Pause className="h-3.5 w-3.5 app-accent-text" strokeWidth={1.75} />
              ) : (
                <Play className="h-3.5 w-3.5 app-text-muted" strokeWidth={1.75} />
              )}
              <span className="font-signage">{autoRefresh ? `${countdown}s` : 'Pausado'}</span>
            </button>
            <button
              type="button"
              onClick={handleManualRefresh}
              aria-label="Atualizar agora"
              className="flex h-10 w-10 items-center justify-center border-l app-border app-hover cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshingLive ? 'animate-spin app-accent-text' : ''}`}
                strokeWidth={1.75}
              />
            </button>
          </div>
        )}

        {pickMode && (
          <div className="pointer-events-auto flex items-center justify-center gap-2 self-center rounded-xl border app-border app-accent-bg px-3 py-1.5 text-xs font-medium shadow-md">
            <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>Toque no mapa para {pickMode === 'origin' ? 'origem' : 'destino'}</span>
            <button
              type="button"
              onClick={() => {
                setPickMode(null);
                setSheetSnap('half');
              }}
              className="rounded-md bg-black/15 px-2 py-0.5 text-xs cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        )}

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none self-center rounded-xl border app-border app-plate-dark px-3.5 py-2 text-xs font-medium shadow-lg"
          >
            {toast}
          </div>
        )}
      </header>

      {/* Desktop Landmark Chips to the side of sidebar */}
      <div className="pointer-events-none fixed left-[432px] right-4 top-4 z-20 hidden md:block lg:left-[452px]">
        <LandmarkChips
          activeLandmarkId={activeLandmarkId}
          onSelectLandmark={handleSelectLandmark}
        />
      </div>

      {/* Desktop Bottom-Right Map Controls */}
      <div className="fixed bottom-9 right-4 z-20 hidden items-end gap-2 md:flex">
        {hasLiveTarget && (
          <div className="flex items-center overflow-hidden rounded-xl border app-panel">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              aria-label={autoRefresh ? 'Pausar atualização automática' : 'Retomar atualização automática'}
              className="flex h-10 items-center gap-1.5 pl-3 pr-2.5 text-xs font-medium transition-colors duration-150 app-hover cursor-pointer"
            >
              {autoRefresh ? (
                <Pause className="h-4 w-4 app-accent-text" strokeWidth={1.75} />
              ) : (
                <Play className="h-4 w-4 app-text-muted" strokeWidth={1.75} />
              )}
              <span className="font-signage">{autoRefresh ? `${countdown}s` : 'Pausado'}</span>
            </button>
            <button
              type="button"
              onClick={handleManualRefresh}
              aria-label="Atualizar agora"
              className="flex h-10 w-10 items-center justify-center border-l app-border transition-colors duration-150 app-hover cursor-pointer"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshingLive ? 'animate-spin app-accent-text' : ''}`}
                strokeWidth={1.75}
              />
            </button>
          </div>
        )}

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={handleLocateGps}
            aria-label="Usar minha localização GPS"
            title="Minha localização"
            className="flex h-10 w-10 items-center justify-center rounded-xl border app-panel transition-colors duration-150 hover:border-[var(--border-strong)] active:scale-[0.98] cursor-pointer"
          >
            {locatingGps ? (
              <Loader2 className="h-[18px] w-[18px] animate-spin app-accent-text" strokeWidth={1.75} />
            ) : (
              <Crosshair className="h-[18px] w-[18px] app-accent-text" strokeWidth={1.75} />
            )}
          </button>

          <div className="flex flex-col overflow-hidden rounded-xl border app-panel">
            <button
              type="button"
              onClick={() => mapActionsRef.current?.zoomIn()}
              aria-label="Aumentar zoom"
              title="Aumentar zoom"
              className="flex h-10 w-10 items-center justify-center border-b app-border transition-colors duration-150 app-hover cursor-pointer"
            >
              <Plus className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => mapActionsRef.current?.zoomOut()}
              aria-label="Diminuir zoom"
              title="Diminuir zoom"
              className="flex h-10 w-10 items-center justify-center transition-colors duration-150 app-hover cursor-pointer"
            >
              <Minus className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed right-4 top-16 z-50 hidden rounded-xl border app-border app-plate-dark px-3.5 py-2 text-xs font-medium shadow-lg md:block"
        >
          {toast}
        </div>
      )}

      {/* Desktop Unified Sidebar */}
      <aside
        aria-label="Painel de paradas, linhas, rotas e horários"
        className="fixed bottom-4 left-4 top-4 z-20 hidden w-[400px] flex-col overflow-hidden rounded-2xl border app-panel md:flex lg:w-[420px]"
      >
        <div className="shrink-0">
          <SearchBar {...searchBarProps} />
        </div>

        {!trackingLine && !activeTripRoute && (
          <div
            role="tablist"
            aria-label="Seções do Busão FSA"
            className="main-tablist grid shrink-0 grid-cols-4 border-b app-border"
          >
            {APP_TABS.map(({ id, label, icon: Icon }, idx) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  ref={(el) => {
                    if (isDesktop) desktopTabRefs.current[id] = el;
                  }}
                  id={isDesktop ? `tab-${id}` : undefined}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleTabClick(id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx, false)}
                  className={`flex h-11 items-center justify-center gap-1.5 text-xs font-medium leading-none transition-colors duration-150 cursor-pointer ${
                    selected ? '' : 'app-text-muted hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        )}

        {isDesktop && (
          trackingLine ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {trackingPanel}
            </div>
          ) : activeTripRoute ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {tripPanel}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 custom-scroll">
                <div role="tabpanel" aria-labelledby="tab-rotas" hidden={activeTab !== 'rotas'}>
                  {activeTab === 'rotas' && routesPanel}
                </div>
                <div role="tabpanel" aria-labelledby="tab-paradas" hidden={activeTab !== 'paradas'}>
                  {activeTab === 'paradas' && (
                    <>
                      {stopsPanel}
                      {!selectedStop && favorites.length > 0 && (
                        <div className="px-3 pb-3">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLine(null);
                              setLinesSavedOnly(true);
                              setActiveTab('linhas');
                              setMobileSubView(null);
                            }}
                            className="inline-flex min-h-[38px] w-fit items-center gap-1.5 rounded-xl border app-border app-card px-3 py-1.5 text-xs font-medium transition-colors duration-150 app-hover cursor-pointer"
                          >
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" strokeWidth={1.75} aria-hidden="true" />
                            <span>Favoritos ({favorites.length})</span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
                <div role="tabpanel" aria-labelledby="tab-linhas" hidden={activeTab !== 'linhas'}>
                  {activeTab === 'linhas' && linesPanel}
                </div>
                <div role="tabpanel" aria-labelledby="tab-horarios" hidden={activeTab !== 'horarios'}>
                  {activeTab === 'horarios' && schedulesPanel}
                </div>
              </div>
              {(activeTab === 'paradas' && !selectedStop) ||
              (activeTab === 'rotas' && plannedRoutes.length === 0) ? (
                <div className="shrink-0 border-t app-border app-panel p-2.5">
                  <FareBar fareId={fareId} onFareChange={handleFareChange} mode="strip" />
                </div>
              ) : null}
            </div>
          )
        )}
      </aside>

      {/* Mobile GPU-Composited Sliding Sheet Container */}
      <div
        ref={mobileSheetWrapRef}
        style={{ transform: mobileSheetTransform }}
        className={`fixed inset-x-0 ${mobileSheetBottomClass} z-20 flex h-[76dvh] flex-col will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:hidden`}
      >
        {/* Mobile Floating "Para onde você vai?" CTA Bar (shown only when sheet is closed) */}
        {!hideMobileBottomNav && (
          <button
            type="button"
            onClick={() => {
              if (plannedRoutes.length > 0) {
                setActiveTab('rotas');
                setSheetSnap('half');
              } else {
                openMobileRoutePicker('destination');
              }
            }}
            className={`absolute -top-14 left-3 right-16 flex h-11 items-center gap-2.5 rounded-xl border px-3 text-left app-panel transition-opacity duration-200 active:scale-[0.99] cursor-pointer ${
              sheetSnap === 'closed' ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}
          >
            <Search className="h-4 w-4 shrink-0 app-accent-text" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {activeRouteSummary ?? 'Para onde você vai?'}
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 app-text-muted" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}

        {/* Mobile GPS Button anchored directly above sliding sheet edge */}
        <button
          type="button"
          onClick={handleLocateGps}
          aria-label="Usar minha localização GPS"
          title="Minha localização"
          className={`absolute -top-14 right-3 flex h-11 w-11 items-center justify-center rounded-xl border app-panel transition-opacity duration-200 active:scale-[0.98] cursor-pointer ${
            sheetSnap !== 'full' ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          {locatingGps ? (
            <Loader2 className="h-[18px] w-[18px] animate-spin app-accent-text" strokeWidth={1.75} />
          ) : (
            <Crosshair className="h-[18px] w-[18px] app-accent-text" strokeWidth={1.75} />
          )}
        </button>

        {/* Inner Sheet Card */}
        <aside
          ref={sheetRef}
          aria-label="Painel mobile do Busão FSA"
          aria-hidden={!isSheetVisible}
          className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[20px] border-t app-panel ${
            !hideMobileBottomNav && sheetSnap === 'closed' ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        >
          {/* Drag Pill + Collapse Button */}
          <div className="relative flex h-8 w-full shrink-0 items-center justify-center">
            <button
              type="button"
              onPointerDown={handleDragStart}
              onPointerMove={handleDragMove}
              onPointerUp={handleDragEnd}
              onPointerCancel={handleDragEnd}
              aria-label="Arraste ou toque para ajustar a altura do painel"
              className="flex h-full w-full touch-none items-center justify-center cursor-grab active:cursor-grabbing"
            >
              <span className="h-1 w-10 rounded-full bg-[var(--text-muted)] opacity-35" />
            </button>
            {!hideMobileBottomNav && (
              <button
                type="button"
                onClick={() => {
                  setSheetSnap('closed');
                  mobileTabRefs.current[activeTab]?.focus();
                }}
                aria-label="Recolher painel"
                className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md app-text-muted app-hover cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {!isDesktop && (
            mobileSubView === 'tracking' && trackingLine ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {trackingPanel}
              </div>
            ) : activeTripRoute ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {tripPanel}
              </div>
            ) : (
              <div
                className={`min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scroll ${
                  sheetSnap === 'half' && !hideMobileBottomNav
                    ? 'pb-[calc(26dvh+1.5rem)]'
                    : sheetSnap === 'half' && hideMobileBottomNav
                      ? 'pb-[calc(26dvh+2rem+env(safe-area-inset-bottom))]'
                      : 'pb-[max(1.5rem,env(safe-area-inset-bottom))]'
                }`}
              >
                {mobileSubView === 'stop-detail'
                  ? stopsPanel
                  : activeTab === 'rotas'
                    ? hasActiveMobileRoutes
                      ? routesPanel
                      : homeOverviewPanel
                    : activeTab === 'paradas'
                      ? stopsPanel
                      : activeTab === 'horarios'
                        ? schedulesPanel
                        : linesPanel}
              </div>
            )
          )}
        </aside>
      </div>

      {/* Mobile Fixed Opaque 4-Tab Bottom Bar (hidden on sub-views) */}
      {!hideMobileBottomNav && (
        <nav
          role="tablist"
          aria-label="Seções do Busão FSA"
          className="main-tablist main-tablist-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t app-border app-panel pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          {APP_TABS.map(({ id, label, icon: Icon }, idx) => {
            const selected = isSheetVisible && activeTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  if (!isDesktop) mobileTabRefs.current[id] = el;
                }}
                id={!isDesktop ? `mob-tab-${id}` : undefined}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleTabClick(id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx, true)}
                className={`flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium leading-none transition-colors duration-150 cursor-pointer ${
                  selected ? '' : 'app-text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-[19px] w-[19px]" strokeWidth={1.75} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Mobile Full-Screen Route Picker */}
      <MobileRoutePicker
        open={mobileRoutePickerOpen}
        initialField={mobilePickerInitialField}
        activeField={mobilePickerField}
        onActiveFieldChange={setMobilePickerField}
        originText={originText}
        destText={destText}
        referenceCenter={userLocation ?? searchCenter}
        recentPlaces={recentPlaces}
        favoriteStops={favoriteStopsList}
        placeSuggestions={placeSuggestions}
        loadingSuggestions={loadingSuggestions}
        onOriginTextChange={(v) => {
          setOriginText(v);
          setRouteOrigin(null);
        }}
        onDestTextChange={(v) => {
          setDestText(v);
          setRouteDest(null);
        }}
        onClearOrigin={() => {
          setOriginText('');
          setRouteOrigin(null);
        }}
        onClearDest={() => {
          setDestText('');
          setRouteDest(null);
        }}
        onSwapEndpoints={() => {
          const tmpText = originText;
          const tmpPlace = routeOrigin;
          setOriginText(destText);
          setRouteOrigin(routeDest);
          setDestText(tmpText);
          setRouteDest(tmpPlace);
        }}
        onUseGpsForOrigin={() => {
          handleUseGpsForOrigin();
          if (routeDest) {
            setMobileRoutePickerOpen(false);
            setActiveTab('rotas');
            setMobileSubView(null);
            setSheetSnap('half');
          }
        }}
        onPickOnMap={(field) => {
          setPickMode(field);
          setMobileRoutePickerOpen(false);
          setSheetSnap('closed');
        }}
        onSelectPlace={(field, place) => {
          const picked: SelectedPlace = {
            lat: place.lat,
            lon: place.lon,
            label: place.label,
          };
          addRecentPlace(place);

          let nextOrigin = routeOrigin;
          let nextDest = routeDest;
          if (field === 'origin') {
            setOriginText(place.label);
            setRouteOrigin(picked);
            nextOrigin = picked;
          } else {
            setDestText(place.label);
            setRouteDest(picked);
            nextDest = picked;
            if (!nextOrigin) {
              const fallbackOrigin: SelectedPlace = userLocation
                ? {
                    lat: userLocation.lat,
                    lon: userLocation.lon,
                    label: 'Minha localização',
                  }
                : {
                    lat: searchCenter.lat,
                    lon: searchCenter.lon,
                    label: searchOriginLabel,
                  };
              setOriginText(fallbackOrigin.label);
              setRouteOrigin(fallbackOrigin);
              nextOrigin = fallbackOrigin;
            }
          }

          if (nextOrigin && nextDest) {
            setMobileRoutePickerOpen(false);
            setActiveTab('rotas');
            setMobileSubView(null);
            setSheetSnap('half');
          }
        }}
        onClearRecents={clearRecentPlaces}
        onClose={() => setMobileRoutePickerOpen(false)}
      />
    </div>
  );
}
