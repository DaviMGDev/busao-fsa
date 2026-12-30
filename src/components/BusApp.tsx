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
  ArrowRight,
  Bus,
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
  FSA_CENTER,
  FSA_LANDMARKS,
  type FsaLandmark,
} from '@/lib/fsa-places';
import { normalizeSearch } from '@/lib/format-transit';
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
import LandmarkChips from './LandmarkChips';
import MobileRoutePicker, { type RecentPlace } from './MobileRoutePicker';
import SearchBar from './SearchBar';
import FavoritesTab from './tabs/FavoritesTab';
import LinesTab from './tabs/LinesTab';
import RoutesTab from './tabs/RoutesTab';
import StopsTab from './tabs/StopsTab';
import type { ResolvedTheme } from './ThemeToggle';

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

type MainTab = 'paradas' | 'linhas' | 'rotas' | 'favoritos';
type LineSubTab = 'aovivo' | 'horarios';
type SheetSnap = 'closed' | 'half' | 'full';
type PlaceField = 'origin' | 'destination';

interface SelectedPlace {
  lat: number;
  lon: number;
  label: string;
}

const TAB_ITEMS: Array<{ id: MainTab; label: string; icon: typeof MapPin }> = [
  { id: 'paradas', label: 'Paradas', icon: MapPin },
  { id: 'linhas', label: 'Linhas', icon: Bus },
  { id: 'rotas', label: 'Rotas', icon: RouteIcon },
  { id: 'favoritos', label: 'Favoritos', icon: Star },
];

const REFRESH_INTERVAL_SEC = 15;
const FAVORITES_KEY = 'busao_fsa_favorites_v1';
const RECENT_PLACES_KEY = 'busao_fsa_recent_places_v1';

const SHEET_SNAP_PERCENT: Record<SheetSnap, number> = {
  closed: 100,
  half: 42,
  full: 0,
};

function isWithinFsaRegion(lat: number, lon: number): boolean {
  return lat >= -12.6 && lat <= -11.9 && lon >= -39.3 && lon <= -38.6;
}

export default function BusApp() {
  const isDesktop = useIsDesktop();
  const [theme, setTheme] = useState<ResolvedTheme>('light');
  const [activeTab, setActiveTab] = useState<MainTab>('paradas');
  const [lineSubTab, setLineSubTab] = useState<LineSubTab>('aovivo');
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('closed');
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
  const tabRefs = useRef<Partial<Record<MainTab, HTMLButtonElement | null>>>({});

  const isSheetVisible = isDesktop || sheetSnap !== 'closed';

  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    if (isDesktop || sheetSnap !== 'closed') el.removeAttribute('inert');
    else el.setAttribute('inert', '');
  }, [isDesktop, sheetSnap]);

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

  // Selected line state
  const [selectedLine, setSelectedLine] = useState<BusLine | null>(null);
  const [lineDetails, setLineDetails] = useState<LineDetailsResponse | null>(null);
  const [loadingLineDetails, setLoadingLineDetails] = useState(false);
  const [lineDetailsError, setLineDetailsError] = useState<string | null>(null);
  const [lineTimetable, setLineTimetable] = useState<LineTimetableResponse | null>(null);
  const [loadingTimetable, setLoadingTimetable] = useState(false);
  const [selectedDayType, setSelectedDayType] = useState<string>('');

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
    }, 3000);
  }, []);

  const triggerFly = useCallback((lat: number, lon: number, zoom = 15.5) => {
    flyNonceRef.current += 1;
    setFlyTarget({ lat, lon, zoom, nonce: flyNonceRef.current });
  }, []);

  // Favorites & recent places persistence
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FAVORITES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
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
    } catch {
      // ignore
    }
  }, []);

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
      setAllLines(Array.isArray(data.linhas) ? data.linhas : []);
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

  // Auto-detect current GPS on initial load (silent fallback to FSA_CENTER if denied/unavailable)
  useEffect(() => {
    if (didAutoGpsRef.current) return;
    didAutoGpsRef.current = true;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (!isWithinFsaRegion(latitude, longitude)) return;
        setUserLocation({ lat: latitude, lon: longitude });
        triggerFly(latitude, longitude, 15.6);
        fetchNearbyStops(latitude, longitude, 'Minha localização', 1000);
        setRouteOrigin((prev) =>
          prev ?? { lat: latitude, lon: longitude, label: 'Minha localização' }
        );
        setOriginText((prev) => prev || 'Minha localização');
      },
      () => {
        // Silent fallback: keep FSA_CENTER without nagging toast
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
      setSelectedLine(null);
      setLineDetails(null);
      setLineTimetable(null);
      setSelectedRouteId(null);
      setSelectedStop(stop);
      setActiveTab('paradas');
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

  const handleSelectLine = useCallback(async (line: BusLine) => {
    setSelectedStop(null);
    setStopDetails(null);
    setSelectedRouteId(null);
    setPickMode(null);
    setSelectedLine(line);
    setActiveTab('linhas');
    setLineSubTab('aovivo');
    setSheetSnap((prev) => (prev === 'closed' ? 'half' : prev));
    setLoadingLineDetails(true);
    setLineDetailsError(null);
    setLineDetails(null);
    setLineTimetable(null);
    setSelectedDayType('');
    setCountdown(REFRESH_INTERVAL_SEC);

    try {
      const res = await fetch(
        `/api/linhas/${line.cod}/detalhes?sgl=${encodeURIComponent(line.sgl)}`
      );
      if (!res.ok) throw new Error('Falha ao carregar linha');
      const data: LineDetailsResponse = await res.json();
      setLineDetails(data);
      setFitNonce((n) => n + 1);
    } catch {
      setLineDetailsError('Não foi possível carregar os dados desta linha');
    } finally {
      setLoadingLineDetails(false);
    }
  }, []);

  useEffect(() => {
    if (selectedLine && lineSubTab === 'horarios' && !lineTimetable && !loadingTimetable) {
      fetchTimetable(selectedLine.cod);
    }
  }, [selectedLine, lineSubTab, lineTimetable, loadingTimetable, fetchTimetable]);

  const refreshLineVehicles = useCallback(async () => {
    if (!selectedLine) return;
    setIsRefreshingLive(true);
    try {
      const itCsv = lineDetails?.codItinerarios?.join(',') ?? '';
      const params = new URLSearchParams({ sgl: selectedLine.sgl });
      if (itCsv) params.set('itinerarios', itCsv);
      const res = await fetch(`/api/linhas/${selectedLine.cod}/veiculos?${params.toString()}`);
      if (!res.ok) return;
      const data: LineVehiclesResponse = await res.json();
      setLineDetails((prev) =>
        prev && prev.cod === selectedLine.cod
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
  }, [selectedLine, lineDetails?.codItinerarios]);

  const handleManualRefresh = useCallback(() => {
    setCountdown(REFRESH_INTERVAL_SEC);
    if (selectedStop) fetchStopDetails(selectedStop.cod, accessibleOnly, true);
    else if (selectedLine) refreshLineVehicles();
    else fetchNearbyStops(searchCenter.lat, searchCenter.lon, searchOriginLabel, 1000);
  }, [
    selectedStop,
    selectedLine,
    accessibleOnly,
    searchCenter,
    searchOriginLabel,
    fetchStopDetails,
    refreshLineVehicles,
    fetchNearbyStops,
  ]);

  const hasLiveTarget = Boolean((selectedStop || selectedLine) && activeTab !== 'rotas');
  useEffect(() => {
    if (!autoRefresh || !hasLiveTarget) return;
    const id = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          if (selectedStop) fetchStopDetails(selectedStop.cod, accessibleOnly, true);
          else if (selectedLine) refreshLineVehicles();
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
    selectedLine,
    accessibleOnly,
    fetchStopDetails,
    refreshLineVehicles,
  ]);

  // Debounced geocoding suggestions (works for both desktop inline inputs and mobile full-screen picker)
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

  // Debounced geocoding for unified top SearchBar (so any address offers "Ir")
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
      setPlanningRoute(true);
      setRouteError(null);
      setSelectedLine(null);
      setLineDetails(null);
      setSelectedStop(null);
      setStopDetails(null);
      setActiveTab('rotas');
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
          setSelectedRouteId(data.routes[0].id);
          setFitNonce((n) => n + 1);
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
    if (routeOrigin && routeDest && activeTab === 'rotas') {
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
        setSelectedLine(null);
        setLineDetails(null);
        setSelectedStop(null);
        setStopDetails(null);
        setActiveLandmarkId(null);
        clearPlannedRoute();
        setActiveTab('paradas');
        triggerFly(latitude, longitude, 15.8);
        fetchNearbyStops(latitude, longitude, 'Minha localização', 1000);
        setLocatingGps(false);
        showToast('Mostrando paradas perto de você');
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
      setSelectedLine(null);
      setLineDetails(null);
      setSelectedStop(null);
      setStopDetails(null);
      setActiveLandmarkId(lm.id);
      clearPlannedRoute();
      setActiveTab('paradas');
      triggerFly(lm.lat, lm.lon, lm.zoom ?? 15.5);
      fetchNearbyStops(lm.lat, lm.lon, lm.label, 1000);
      if (!isDesktop) setSheetSnap('half');
    },
    [clearPlannedRoute, fetchNearbyStops, isDesktop, triggerFly]
  );

  const handleResetHome = useCallback(() => {
    setSelectedLine(null);
    setLineDetails(null);
    setSelectedStop(null);
    setStopDetails(null);
    setActiveLandmarkId(null);
    clearPlannedRoute();
    setActiveTab('paradas');
    triggerFly(FSA_CENTER[0], FSA_CENTER[1], 13.5);
    fetchNearbyStops(FSA_CENTER[0], FSA_CENTER[1], 'Centro', 1000);
  }, [clearPlannedRoute, fetchNearbyStops, triggerFly]);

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
        setSheetSnap('half');
        return;
      }
      if (selectedLine || activeTab === 'rotas') return;
      setSelectedStop(null);
      setStopDetails(null);
      setActiveLandmarkId(null);
      setActiveTab('paradas');
      fetchNearbyStops(lat, lon, 'Ponto no mapa', 1000);
    },
    [pickMode, selectedLine, activeTab, fetchNearbyStops]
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

  const activePlannedRoute =
    activeTab === 'rotas'
      ? plannedRoutes.find((r) => r.id === selectedRouteId) ?? null
      : null;

  const mapStops = selectedLine && lineDetails ? lineDetails.paradas : nearbyStops;

  const openLineByCodeOrSigla = useCallback(
    (codLinha: number | null, sgl: string) => {
      const match =
        (codLinha ? allLines.find((l) => l.cod === codLinha) : undefined) ??
        allLines.find(
          (l) =>
            l.sgl.trim().toUpperCase().replace(/^0+/, '') ===
            sgl.trim().toUpperCase().replace(/^0+/, '')
        );
      if (match) handleSelectLine(match);
      else if (codLinha) handleSelectLine({ cod: codLinha, sgl, nom: `Linha ${sgl}` });
      else showToast(`Linha ${sgl} não encontrada na lista`);
    },
    [allLines, handleSelectLine, showToast]
  );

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
    const velocity = deltaY / elapsedMs; // px/ms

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
    if (velocity > 0.45) {
      setSheetSnap('closed');
      return;
    }

    const finalRatio = Math.max(
      0,
      Math.min(1, (drag.basePx + deltaY) / drag.sheetHeight)
    );
    if (finalRatio < 0.22) setSheetSnap('full');
    else if (finalRatio < 0.72) setSheetSnap('half');
    else setSheetSnap('closed');
  };

  const handleTabClick = (id: MainTab) => {
    if (id === 'rotas' && !routeOrigin && userLocation) {
      setRouteOrigin({
        lat: userLocation.lat,
        lon: userLocation.lon,
        label: 'Minha localização',
      });
      setOriginText('Minha localização');
    }
    if (isDesktop) {
      setActiveTab(id);
      return;
    }
    if (id === 'rotas' && sheetSnap === 'closed' && plannedRoutes.length === 0) {
      openMobileRoutePicker();
      return;
    }
    if (sheetSnap === 'closed') {
      setActiveTab(id);
      setSheetSnap('half');
    } else if (activeTab === id) {
      setSheetSnap('closed');
    } else {
      setActiveTab(id);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ITEMS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TAB_ITEMS.length - 1;
    else return;
    e.preventDefault();
    const target = TAB_ITEMS[nextIdx];
    handleTabClick(target.id);
    tabRefs.current[target.id]?.focus();
  };

  const mobileSheetTransform = `translate3d(0, ${SHEET_SNAP_PERCENT[sheetSnap]}%, 0)`;

  const routeToPlace = useCallback(
    (place: { label: string; lat: number; lon: number }) => {
      setDestText(place.label);
      setRouteDest({ lat: place.lat, lon: place.lon, label: place.label });
      if (!routeOrigin && userLocation) {
        setOriginText('Minha localização');
        setRouteOrigin({
          lat: userLocation.lat,
          lon: userLocation.lon,
          label: 'Minha localização',
        });
      }
      if (!isDesktop && !routeOrigin && !userLocation) {
        setMobilePickerInitialField('origin');
        setMobilePickerField('origin');
        setMobileRoutePickerOpen(true);
      } else {
        setActiveTab('rotas');
        setSheetSnap('half');
      }
    },
    [isDesktop, routeOrigin, userLocation]
  );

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

  const tabContent = (
    <div
      className={`min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scroll ${
        !isDesktop && sheetSnap === 'half' ? 'pb-[calc(32dvh+1.5rem)]' : 'pb-6'
      }`}
    >
      <div role="tabpanel" aria-labelledby="tab-paradas" hidden={activeTab !== 'paradas'}>
        {activeTab === 'paradas' && (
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
            }}
            onSelectStop={handleSelectStop}
            onOpenLine={openLineByCodeOrSigla}
            onGoToRoutes={() => {
              if (!isDesktop) {
                openMobileRoutePicker();
              } else {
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
        )}
      </div>

      <div role="tabpanel" aria-labelledby="tab-linhas" hidden={activeTab !== 'linhas'}>
        {activeTab === 'linhas' && (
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
          />
        )}
      </div>

      <div role="tabpanel" aria-labelledby="tab-rotas" hidden={activeTab !== 'rotas'}>
        {activeTab === 'rotas' && (
          <RoutesTab
            isDesktop={isDesktop}
            onOpenMobilePicker={(field) => openMobileRoutePicker(field)}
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
        )}
      </div>

      <div role="tabpanel" aria-labelledby="tab-favoritos" hidden={activeTab !== 'favoritos'}>
        {activeTab === 'favoritos' && (
          <FavoritesTab
            favorites={favorites}
            onSelectStop={handleSelectStop}
            onSelectLine={handleSelectLine}
            onRemoveFavorite={(fav) =>
              persistFavorites(
                favorites.filter((f) => !(f.type === fav.type && f.cod === fav.cod))
              )
            }
          />
        )}
      </div>
    </div>
  );

  return (
    <div className="relative h-dvh w-screen overflow-hidden app-surface">
      {/* Full-screen Map */}
      <div className="absolute inset-0 z-0">
        <BusMap
          theme={theme}
          stops={mapStops}
          selectedStopCod={selectedStop?.cod ?? null}
          searchCenter={searchCenter}
          userLocation={userLocation}
          itineraries={selectedLine && lineDetails ? lineDetails.itinerarios : []}
          vehicles={selectedLine ? visibleVehicles : []}
          activeLineSigla={selectedLine?.sgl ?? null}
          plannedRoute={activePlannedRoute}
          routeOrigin={activeTab === 'rotas' ? routeOrigin : null}
          routeDestination={activeTab === 'rotas' ? routeDest : null}
          pickMode={pickMode}
          sheetSnap={sheetSnap}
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
        <div className="fixed left-1/2 top-16 z-40 hidden -translate-x-1/2 items-center gap-2 rounded-[10px] border app-border app-accent-bg px-4 py-2 text-xs font-medium shadow-md md:flex">
          <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.5} />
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

      {/* Mobile Top Header Stack (safe-area aware, prevents overlap with notch/chips) */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex flex-col gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:hidden">
        <div className="pointer-events-auto">
          <SearchBar compact {...searchBarProps} />
        </div>
        <LandmarkChips
          activeLandmarkId={activeLandmarkId}
          onSelectLandmark={handleSelectLandmark}
        />

        {pickMode && (
          <div className="pointer-events-auto flex items-center justify-center gap-2 self-center rounded-[10px] border app-border app-accent-bg px-3 py-1.5 text-xs font-medium shadow-md">
            <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.5} />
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

        {hasLiveTarget && (
          <div className="pointer-events-auto flex items-center self-end overflow-hidden rounded-[10px] border app-panel">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              aria-label={autoRefresh ? 'Pausar atualização automática' : 'Retomar atualização automática'}
              className="flex h-9 items-center gap-1.5 pl-3 pr-2 text-xs font-medium cursor-pointer"
            >
              {autoRefresh ? (
                <Pause className="h-3.5 w-3.5 app-accent-text" strokeWidth={1.5} />
              ) : (
                <Play className="h-3.5 w-3.5 app-text-muted" strokeWidth={1.5} />
              )}
              <span className="font-signage">{autoRefresh ? `${countdown}s` : 'Pausado'}</span>
            </button>
            <button
              type="button"
              onClick={handleManualRefresh}
              aria-label="Atualizar agora"
              className="flex h-9 w-9 items-center justify-center border-l app-border app-hover cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshingLive ? 'animate-spin app-accent-text' : ''}`}
                strokeWidth={1.5}
              />
            </button>
          </div>
        )}

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none self-center rounded-[10px] bg-neutral-900 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
          >
            {toast}
          </div>
        )}
      </header>

      {/* Desktop Landmark Chips to the side of the unified sidebar */}
      <div className="pointer-events-none fixed left-[432px] right-4 top-4 z-20 hidden md:block lg:left-[452px]">
        <LandmarkChips
          activeLandmarkId={activeLandmarkId}
          onSelectLandmark={handleSelectLandmark}
        />
      </div>

      {/* Desktop Bottom-Right Map Controls (uniform 40×40 width) */}
      <div className="fixed bottom-9 right-4 z-20 hidden items-end gap-2 md:flex">
        {hasLiveTarget && (
          <div className="flex items-center overflow-hidden rounded-[10px] border app-panel">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              aria-label={autoRefresh ? 'Pausar atualização automática' : 'Retomar atualização automática'}
              className="flex h-10 items-center gap-1.5 pl-3 pr-2.5 text-xs font-medium transition-colors duration-150 app-hover cursor-pointer"
            >
              {autoRefresh ? (
                <Pause className="h-4 w-4 app-accent-text" strokeWidth={1.5} />
              ) : (
                <Play className="h-4 w-4 app-text-muted" strokeWidth={1.5} />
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
                strokeWidth={1.5}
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
            className="flex h-10 w-10 items-center justify-center rounded-[10px] border app-panel transition-colors duration-150 hover:border-[var(--border-strong)] active:scale-[0.98] cursor-pointer"
          >
            {locatingGps ? (
              <Loader2 className="h-[18px] w-[18px] animate-spin app-accent-text" strokeWidth={1.5} />
            ) : (
              <Crosshair className="h-[18px] w-[18px] app-accent-text" strokeWidth={1.5} />
            )}
          </button>

          <div className="flex flex-col overflow-hidden rounded-[10px] border app-panel">
            <button
              type="button"
              onClick={() => mapActionsRef.current?.zoomIn()}
              aria-label="Aumentar zoom"
              title="Aumentar zoom"
              className="flex h-10 w-10 items-center justify-center border-b app-border transition-colors duration-150 app-hover cursor-pointer"
            >
              <Plus className="h-[18px] w-[18px]" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => mapActionsRef.current?.zoomOut()}
              aria-label="Diminuir zoom"
              title="Diminuir zoom"
              className="flex h-10 w-10 items-center justify-center transition-colors duration-150 app-hover cursor-pointer"
            >
              <Minus className="h-[18px] w-[18px]" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed right-4 top-16 z-50 hidden rounded-[10px] bg-neutral-900 px-3.5 py-2 text-xs font-medium text-white shadow-lg md:block"
        >
          {toast}
        </div>
      )}

      {/* Desktop Unified Sidebar */}
      <aside
        aria-label="Painel de paradas, linhas, rotas e favoritos"
        className="fixed bottom-4 left-4 top-4 z-20 hidden w-[400px] flex-col overflow-hidden rounded-2xl border app-panel md:flex lg:w-[420px]"
      >
        <div className="shrink-0">
          <SearchBar {...searchBarProps} />
        </div>

        <div
          role="tablist"
          aria-label="Seções do Busão FSA"
          className="main-tablist grid shrink-0 grid-cols-4 border-b app-border"
        >
          {TAB_ITEMS.map(({ id, label, icon: Icon }, idx) => {
            const selected = isSheetVisible && activeTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  if (isDesktop) tabRefs.current[id] = el;
                }}
                id={isDesktop ? `tab-${id}` : undefined}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleTabClick(id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`flex h-11 items-center justify-center gap-2 text-xs font-medium leading-none transition-colors duration-150 cursor-pointer ${
                  selected ? '' : 'app-text-muted hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {isDesktop && tabContent}
      </aside>

      {/* Mobile GPU-Composited Sliding Sheet Container (slides behind fixed z-30 tab bar) */}
      <div
        ref={mobileSheetWrapRef}
        style={{ transform: mobileSheetTransform }}
        className="fixed inset-x-0 bottom-[calc(3.25rem+env(safe-area-inset-bottom))] z-20 flex h-[76dvh] flex-col will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] md:hidden"
      >
        {/* Mobile Floating "Para onde você vai?" CTA Bar */}
        <button
          type="button"
          onClick={() => {
            if (plannedRoutes.length > 0) {
              setActiveTab('rotas');
              setSheetSnap('half');
            } else {
              openMobileRoutePicker();
            }
          }}
          className={`absolute -top-14 left-3 right-16 flex h-11 items-center gap-2.5 rounded-[10px] border px-3 text-left app-panel transition-opacity duration-200 active:scale-[0.99] cursor-pointer ${
            sheetSnap === 'closed' ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          <Search className="h-4 w-4 shrink-0 app-accent-text" strokeWidth={1.75} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {plannedRoutes.length > 0 && originText && destText
              ? `${originText} → ${destText}`
              : 'Para onde você vai?'}
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 app-text-muted" strokeWidth={1.5} aria-hidden="true" />
        </button>

        {/* Mobile GPS Button anchored directly above sliding sheet edge */}
        <button
          type="button"
          onClick={handleLocateGps}
          aria-label="Usar minha localização GPS"
          title="Minha localização"
          className={`absolute -top-14 right-3 flex h-11 w-11 items-center justify-center rounded-[10px] border app-panel transition-opacity duration-200 active:scale-[0.98] cursor-pointer ${
            sheetSnap !== 'full' ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          {locatingGps ? (
            <Loader2 className="h-[18px] w-[18px] animate-spin app-accent-text" strokeWidth={1.5} />
          ) : (
            <Crosshair className="h-[18px] w-[18px] app-accent-text" strokeWidth={1.5} />
          )}
        </button>

        {/* Inner Sheet Card (inert when closed so floating CTA & GPS remain clickable) */}
        <aside
          ref={sheetRef}
          aria-label="Painel de paradas, linhas, rotas e favoritos"
          aria-hidden={!isSheetVisible}
          className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-2xl border-t app-panel ${
            sheetSnap === 'closed' ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        >
          {/* Mobile Drag Pill + Close Button */}
          <div className="relative flex h-9 w-full shrink-0 items-center justify-center">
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
            <button
              type="button"
              onClick={() => setSheetSnap('closed')}
              aria-label="Recolher painel"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md app-text-muted app-hover cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>

          {!isDesktop && tabContent}
        </aside>
      </div>

      {/* Mobile Fixed Opaque 4-Tab Bottom Bar */}
      <div
        role="tablist"
        aria-label="Seções do Busão FSA"
        className="main-tablist fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t app-border app-panel pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {TAB_ITEMS.map(({ id, label, icon: Icon }, idx) => {
          const selected = isSheetVisible && activeTab === id;
          return (
            <button
              key={id}
              ref={(el) => {
                if (!isDesktop) tabRefs.current[id] = el;
              }}
              id={!isDesktop ? `tab-${id}` : undefined}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => handleTabClick(id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`flex h-13 flex-col items-center justify-center gap-1 text-xs font-medium leading-none transition-colors duration-150 cursor-pointer ${
                selected ? '' : 'app-text-muted hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Mobile Full-Screen Route Picker (Uber/Google Maps style) */}
      <MobileRoutePicker
        open={mobileRoutePickerOpen}
        initialField={mobilePickerInitialField}
        activeField={mobilePickerField}
        onActiveFieldChange={setMobilePickerField}
        originText={originText}
        destText={destText}
        referenceCenter={userLocation ?? searchCenter}
        recentPlaces={recentPlaces}
        favoriteStops={favorites
          .filter((f): f is Extract<FavoriteItem, { type: 'stop' }> => f.type === 'stop')
          .map((f) => ({ cod: f.cod, nome: f.nome, lat: f.lat, lon: f.lon }))}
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
            if (!nextOrigin && userLocation) {
              const gpsOrigin: SelectedPlace = {
                lat: userLocation.lat,
                lon: userLocation.lon,
                label: 'Minha localização',
              };
              setOriginText(gpsOrigin.label);
              setRouteOrigin(gpsOrigin);
              nextOrigin = gpsOrigin;
            }
          }

          if (nextOrigin && nextDest) {
            setMobileRoutePickerOpen(false);
            setActiveTab('rotas');
            setSheetSnap('half');
          }
        }}
        onClearRecents={clearRecentPlaces}
        onClose={() => setMobileRoutePickerOpen(false)}
      />
    </div>
  );
}
