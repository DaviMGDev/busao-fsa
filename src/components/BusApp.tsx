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
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Bus,
  Clock,
  Crosshair,
  Footprints,
  Loader2,
  MapPin,
  Minus,
  Navigation,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  FSA_CENTER,
  FSA_LANDMARKS,
  ROUTE_COLORS,
  formatDistance,
} from '@/lib/fsa-places';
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
import ThemeToggle, { type ResolvedTheme } from './ThemeToggle';

const BusMap = dynamic(() => import('./BusMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center app-subtle">
      <div className="flex items-center gap-2 text-sm app-text-muted">
        <Loader2 className="h-5 w-5 animate-spin app-accent-text" />
        Carregando mapa vetorial de Feira de Santana…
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

const REFRESH_INTERVAL_SEC = 15;
const FAVORITES_KEY = 'busao_fsa_favorites_v1';

function getCurrentBahiaMinutes(): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Bahia',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    return h * 60 + m;
  } catch {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }
}

function parseHHMM(text: string): number | null {
  const m = text.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h >= 24 || min >= 60) return null;
  return h * 60 + min;
}

function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export default function BusApp() {
  const [theme, setTheme] = useState<ResolvedTheme>('light');
  const [activeTab, setActiveTab] = useState<MainTab>('paradas');
  const [lineSubTab, setLineSubTab] = useState<LineSubTab>('aovivo');
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('closed');
  const dragStartYRef = useRef<number | null>(null);

  // Global lines data
  const [allLines, setAllLines] = useState<BusLine[]>([]);
  const [loadingLines, setLoadingLines] = useState(true);
  const [linesError, setLinesError] = useState<string | null>(null);

  // Omni-search bar state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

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
  const [placeSuggestions, setPlaceSuggestions] = useState<GeocodedPlace[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [pickMode, setPickMode] = useState<PlaceField | null>(null);
  const [planningRoute, setPlanningRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [plannedRoutes, setPlannedRoutes] = useState<PlannedRoute[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  // Favorites
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const triggerFly = useCallback((lat: number, lon: number, zoom = 15.5) => {
    flyNonceRef.current += 1;
    setFlyTarget({ lat, lon, zoom, nonce: flyNonceRef.current });
  }, []);

  // Favorites persistence
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FAVORITES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setFavorites(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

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
      setLinesError('Não foi possível carregar as linhas agora.');
    } finally {
      setLoadingLines(false);
    }
  }, []);

  // Fetch nearby stops
  const fetchNearbyStops = useCallback(async (lat: number, lon: number, raio = 1000) => {
    setLoadingStops(true);
    setStopsError(null);
    setSearchCenter({ lat, lon });
    try {
      const res = await fetch(
        `/api/paradas/proximas?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&raio=${raio}`
      );
      if (!res.ok) throw new Error('Falha ao buscar paradas');
      const data = await res.json();
      setNearbyStops(Array.isArray(data.paradas) ? data.paradas : []);
    } catch {
      setStopsError('Erro ao consultar paradas próximas.');
    } finally {
      setLoadingStops(false);
    }
  }, []);

  useEffect(() => {
    fetchAllLines();
    fetchNearbyStops(FSA_CENTER[0], FSA_CENTER[1], 1000);
  }, [fetchAllLines, fetchNearbyStops]);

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
      if (!silent) setStopDetailsError('Não foi possível obter previsões desta parada.');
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
    setSearchFocused(false);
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
      setLineDetailsError('Não foi possível carregar os dados desta linha.');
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
    else fetchNearbyStops(searchCenter.lat, searchCenter.lon, 1000);
  }, [
    selectedStop,
    selectedLine,
    accessibleOnly,
    searchCenter,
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

  // Debounced geocoding suggestions for Route Planner
  const activeQueryText = activePlaceField === 'origin' ? originText : destText;
  useEffect(() => {
    if (!activePlaceField) return;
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
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activePlaceField, activeQueryText]);

  const handlePlanRoute = useCallback(async (origin: SelectedPlace, dest: SelectedPlace) => {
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
      const res = await fetch(`/api/rotas/planejar?${params.toString()}`);
      if (!res.ok) throw new Error('Falha ao calcular rota');
      const data = (await res.json()) as RoutePlanResponse;
      setPlannedRoutes(data.routes);
      if (data.routes.length > 0) {
        setSelectedRouteId(data.routes[0].id);
        setFitNonce((n) => n + 1);
      } else {
        setSelectedRouteId(null);
        setRouteError('Não encontramos ônibus direto nem com 1 baldeação entre esses pontos.');
      }
    } catch {
      setRouteError('Erro ao calcular rotas agora. Tente novamente.');
    } finally {
      setPlanningRoute(false);
    }
  }, []);

  useEffect(() => {
    if (routeOrigin && routeDest && activeTab === 'rotas') {
      handlePlanRoute(routeOrigin, routeDest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeOrigin, routeDest]);

  const handleUseGpsForOrigin = useCallback(() => {
    if (!navigator.geolocation) {
      showToast('GPS não suportado neste navegador.');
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
        showToast('Não foi possível obter seu GPS.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [showToast]);

  const handleSwapEndpoints = () => {
    const tmpText = originText;
    const tmpPlace = routeOrigin;
    setOriginText(destText);
    setRouteOrigin(routeDest);
    setDestText(tmpText);
    setRouteDest(tmpPlace);
  };

  const handleLocateGps = useCallback(() => {
    if (!navigator.geolocation) {
      showToast('Geolocalização não suportada neste navegador.');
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
        clearPlannedRoute();
        setActiveTab('paradas');
        triggerFly(latitude, longitude, 15.8);
        fetchNearbyStops(latitude, longitude, 1000);
        setLocatingGps(false);
        showToast('Mostrando paradas perto de você');
      },
      () => {
        setLocatingGps(false);
        showToast('Não foi possível acessar seu GPS.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [clearPlannedRoute, fetchNearbyStops, showToast, triggerFly]);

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
      setActiveTab('paradas');
      fetchNearbyStops(lat, lon, 1000);
    },
    [pickMode, selectedLine, activeTab, fetchNearbyStops]
  );

  // Filtered lines + Omni-search landmark matches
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

  const dayTypes = useMemo(() => {
    if (!lineTimetable) return [];
    return Array.from(new Set(lineTimetable.qros.map((q) => q.tipoDia)));
  }, [lineTimetable]);

  const groupedSchedules = useMemo(() => {
    if (!lineTimetable || !selectedDayType) return [];
    const byOrigin = new Map<string, string[]>();
    for (const q of lineTimetable.qros) {
      if (q.tipoDia !== selectedDayType) continue;
      const origin = q.origem || 'Saídas';
      const arr = byOrigin.get(origin) ?? [];
      arr.push(q.horario);
      byOrigin.set(origin, arr);
    }
    return Array.from(byOrigin.entries());
  }, [lineTimetable, selectedDayType]);

  const currentBahiaMin = getCurrentBahiaMinutes();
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
      else showToast(`Linha ${sgl} não encontrada na lista.`);
    },
    [allLines, handleSelectLine, showToast]
  );

  // Mobile sheet drag & tap handlers
  const cycleSheet = () => {
    setSheetSnap((prev) => (prev === 'closed' ? 'half' : prev === 'half' ? 'full' : 'closed'));
  };

  const handleDragStart = (e: React.PointerEvent) => {
    dragStartYRef.current = e.clientY;
  };

  const handleDragEnd = (e: React.PointerEvent) => {
    if (dragStartYRef.current === null) return;
    const deltaY = e.clientY - dragStartYRef.current;
    dragStartYRef.current = null;
    if (Math.abs(deltaY) < 12) {
      cycleSheet();
      return;
    }
    if (deltaY < -40) setSheetSnap((prev) => (prev === 'closed' ? 'half' : 'full'));
    else if (deltaY > 40) setSheetSnap((prev) => (prev === 'full' ? 'half' : 'closed'));
  };

  const sheetPanelClass =
    sheetSnap === 'closed'
      ? 'max-h-0 opacity-0 pointer-events-none'
      : sheetSnap === 'half'
        ? 'max-h-[46dvh] opacity-100'
        : 'max-h-[76dvh] opacity-100';

  const mobileGpsBottom =
    sheetSnap === 'closed'
      ? 'bottom-[76px]'
      : sheetSnap === 'half'
        ? 'bottom-[calc(46dvh+74px)]'
        : 'hidden';

  // Reusable omni-search bar rendered inside desktop sidebar or mobile top bar
  const renderSearchBar = (compactOnMobile: boolean) => (
    <div
      className={`relative flex items-center gap-2 ${
        compactOnMobile
          ? 'rounded-2xl border p-2 shadow-lg app-glass'
          : 'border-b app-border p-3'
      }`}
    >
      <button
        type="button"
        onClick={() => {
          setSelectedLine(null);
          setLineDetails(null);
          setSelectedStop(null);
          setStopDetails(null);
          clearPlannedRoute();
          setActiveTab('paradas');
          triggerFly(FSA_CENTER[0], FSA_CENTER[1], 13.5);
          fetchNearbyStops(FSA_CENTER[0], FSA_CENTER[1], 1000);
        }}
        className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 font-bold tracking-tight app-accent-bg shadow-sm transition hover:opacity-95 cursor-pointer"
        title="Busão FSA — Voltar ao centro"
        aria-label="Busão FSA — Voltar ao centro"
      >
        <Bus className="h-5 w-5" aria-hidden="true" />
        {!compactOnMobile && <span className="font-signage hidden text-sm lg:inline">Busão FSA</span>}
      </button>

      <div className="relative flex-1 min-w-0">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 app-text-muted"
          aria-hidden="true"
        />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setTimeout(() => setSearchFocused(false), 200)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setSearchFocused(false);
              (e.target as HTMLInputElement).blur();
            }
          }}
          placeholder="Linha ou local…"
          aria-label="Buscar linha ou local em Feira de Santana"
          className="h-11 w-full rounded-xl border app-border app-subtle pl-9 pr-9 text-sm outline-none transition focus:border-emerald-600"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Limpar busca"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 app-text-muted hover:opacity-80 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => {
          setAccessibleOnly((prev) => {
            const next = !prev;
            showToast(
              next ? 'Filtro de acessibilidade ativado' : 'Mostrando todos os veículos'
            );
            return next;
          });
        }}
        aria-pressed={accessibleOnly}
        aria-label="Filtrar veículos acessíveis"
        title="Filtrar veículos acessíveis (com elevador)"
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer ${
          accessibleOnly
            ? 'border-emerald-600 app-accent-bg shadow-sm'
            : 'app-border app-subtle hover:opacity-85'
        }`}
      >
        <Accessibility className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>

      <ThemeToggle onResolvedChange={setTheme} />

      {/* Omni-search dropdown: lines + FSA places */}
      {searchFocused && searchQuery.trim().length > 0 && (
        <div className="absolute left-2 right-2 top-[calc(100%+4px)] z-50 max-h-80 overflow-y-auto rounded-2xl border p-1.5 shadow-xl app-glass custom-scroll">
          {matchedLandmarks.length === 0 && filteredLines.length === 0 ? (
            <p className="px-3 py-4 text-center text-sm app-text-muted">
              Nada encontrado para “{searchQuery}”.
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {matchedLandmarks.map((lm) => (
                <div
                  key={lm.id}
                  className="flex items-center gap-2 rounded-xl px-2.5 py-2 transition app-hover"
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setSelectedLine(null);
                      setLineDetails(null);
                      setSelectedStop(null);
                      setStopDetails(null);
                      clearPlannedRoute();
                      setActiveTab('paradas');
                      triggerFly(lm.lat, lm.lon, lm.zoom ?? 15.5);
                      fetchNearbyStops(lm.lat, lm.lon, 1000);
                      setSearchQuery('');
                      setSearchFocused(false);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg app-accent-soft">
                      <MapPin className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{lm.label}</p>
                      <p className="text-[11px] app-text-muted">Ver paradas próximas</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setDestText(lm.label);
                      setRouteDest({ lat: lm.lat, lon: lm.lon, label: lm.label });
                      setActiveTab('rotas');
                      setSearchQuery('');
                      setSearchFocused(false);
                      setSheetSnap('half');
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold app-accent-bg cursor-pointer"
                  >
                    Ir <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              ))}

              {filteredLines.slice(0, 10).map((line) => (
                <button
                  key={line.cod}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    handleSelectLine(line);
                    setSearchQuery('');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition app-hover cursor-pointer"
                >
                  <span className="font-signage inline-flex min-w-[46px] shrink-0 items-center justify-center rounded-lg px-2 py-1 text-xs font-bold app-accent-soft">
                    {line.sgl}
                  </span>
                  <span className="truncate text-sm font-medium">{line.nom}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // Reusable landmark chips bar (side of sidebar on desktop, below search on mobile)
  const renderLandmarkChips = () => (
    <nav
      aria-label="Locais rápidos de Feira de Santana"
      className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
    >
      {FSA_LANDMARKS.map((lm) => (
        <button
          key={lm.id}
          type="button"
          onClick={() => {
            setSelectedLine(null);
            setLineDetails(null);
            setSelectedStop(null);
            setStopDetails(null);
            clearPlannedRoute();
            setActiveTab('paradas');
            triggerFly(lm.lat, lm.lon, lm.zoom ?? 15.5);
            fetchNearbyStops(lm.lat, lm.lon, 1000);
          }}
          className="shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm app-glass transition hover:border-emerald-600 cursor-pointer"
        >
          {lm.label}
        </button>
      ))}
    </nav>
  );

  return (
    <div className="relative h-dvh w-screen overflow-hidden app-surface">
      {/* Full-screen MapLibre GL JS Vector Map */}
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
          flyTarget={flyTarget}
          fitNonce={fitNonce}
          onStopClick={handleSelectStop}
          onMapClick={handleMapClick}
          onMapReady={(actions) => {
            mapActionsRef.current = actions;
          }}
        />
      </div>

      {/* Pick-on-map banner */}
      {pickMode && (
        <div className="fixed left-1/2 top-20 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border app-border app-accent-bg px-4 py-2 text-xs font-semibold shadow-xl md:top-16">
          <MapPin className="h-4 w-4 shrink-0" />
          <span>Toque no mapa para {pickMode === 'origin' ? 'Origem' : 'Destino'}</span>
          <button
            type="button"
            onClick={() => {
              setPickMode(null);
              setSheetSnap('half');
            }}
            className="ml-1 rounded-full bg-black/20 px-2 py-0.5 text-[11px] hover:bg-black/30 cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Mobile Top Bar (search + chips stacked cleanly on < md) */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex flex-col gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:hidden">
        <div className="pointer-events-auto">{renderSearchBar(true)}</div>
        {renderLandmarkChips()}
      </header>

      {/* Desktop Landmark Chips placed TO THE SIDE of the unified sidebar */}
      <div className="pointer-events-none fixed left-[432px] right-4 top-4 z-20 hidden md:block lg:left-[452px]">
        {renderLandmarkChips()}
      </div>

      {/* Mobile contextual live pill (top-right, only when monitoring a stop/line) */}
      {hasLiveTarget && (
        <div className="fixed right-3 top-[118px] z-20 flex items-center overflow-hidden rounded-full border shadow-lg app-glass md:hidden">
          <button
            type="button"
            onClick={() => setAutoRefresh((prev) => !prev)}
            aria-label={autoRefresh ? 'Pausar atualização automática' : 'Retomar atualização automática'}
            className="flex h-9 items-center gap-1.5 pl-3 pr-2 text-xs font-semibold cursor-pointer"
          >
            {autoRefresh ? (
              <Pause className="h-3.5 w-3.5 app-accent-text" />
            ) : (
              <Play className="h-3.5 w-3.5 app-text-muted" />
            )}
            <span className="font-signage">{autoRefresh ? `${countdown}s` : 'Pausado'}</span>
          </button>
          <button
            type="button"
            onClick={handleManualRefresh}
            aria-label="Atualizar agora"
            className="flex h-9 w-9 items-center justify-center border-l app-border app-hover cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingLive ? 'animate-spin app-accent-text' : ''}`} />
          </button>
        </div>
      )}

      {/* Bottom-Right Map Controls (GPS + Zoom In/Out on Desktop; GPS above fixed bar/sheet on Mobile) */}
      <div
        className={`fixed right-3 z-20 flex items-end gap-2 transition-[bottom] duration-300 ease-out md:bottom-9 md:right-4 ${mobileGpsBottom} md:flex`}
      >
        {/* Desktop contextual live pill beside bottom-right controls */}
        {hasLiveTarget && (
          <div className="hidden items-center overflow-hidden rounded-full border shadow-lg app-glass md:flex">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              aria-label={autoRefresh ? 'Pausar atualização automática' : 'Retomar atualização automática'}
              className="flex h-10 items-center gap-1.5 pl-3.5 pr-2.5 text-xs font-semibold transition hover:opacity-80 cursor-pointer"
            >
              {autoRefresh ? (
                <Pause className="h-3.5 w-3.5 app-accent-text" />
              ) : (
                <Play className="h-3.5 w-3.5 app-text-muted" />
              )}
              <span className="font-signage">{autoRefresh ? `${countdown}s` : 'Pausado'}</span>
            </button>
            <button
              type="button"
              onClick={handleManualRefresh}
              aria-label="Atualizar agora"
              className="flex h-10 w-10 items-center justify-center border-l app-border transition app-hover cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshingLive ? 'animate-spin app-accent-text' : ''}`}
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
            className="flex h-11 w-11 items-center justify-center rounded-full border shadow-lg app-glass transition hover:border-emerald-600 cursor-pointer"
          >
            {locatingGps ? (
              <Loader2 className="h-5 w-5 animate-spin app-accent-text" aria-hidden="true" />
            ) : (
              <Crosshair className="h-5 w-5 app-accent-text" aria-hidden="true" />
            )}
          </button>

          <div className="hidden flex-col overflow-hidden rounded-full border shadow-lg app-glass md:flex">
            <button
              type="button"
              onClick={() => mapActionsRef.current?.zoomIn()}
              aria-label="Aumentar zoom"
              title="Aumentar zoom"
              className="flex h-10 w-10 items-center justify-center border-b app-border transition app-hover cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => mapActionsRef.current?.zoomOut()}
              aria-label="Diminuir zoom"
              title="Diminuir zoom"
              className="flex h-10 w-10 items-center justify-center transition app-hover cursor-pointer"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-[120px] z-50 -translate-x-1/2 rounded-full bg-slate-900/92 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur md:left-auto md:right-4 md:top-16 md:translate-x-0"
        >
          {toast}
        </div>
      )}

      {/* Unified Desktop Sidebar / Mobile Fixed Bottom Bar + Slide-up Sheet */}
      <aside
        aria-label="Painel de paradas, linhas, rotas e favoritos"
        className="fixed inset-x-0 bottom-0 z-20 flex flex-col rounded-t-3xl border-t shadow-2xl app-glass md:bottom-4 md:left-4 md:right-auto md:top-4 md:h-auto md:w-[400px] md:rounded-2xl md:border lg:w-[420px]"
      >
        {/* Desktop Integrated Search Header */}
        <div className="hidden shrink-0 md:order-1 md:block">{renderSearchBar(false)}</div>

        {/* Accessible 4-Tab Bar (fixed at bottom on mobile, below search on desktop) */}
        <div
          role="tablist"
          aria-label="Seções do Busão FSA"
          className={`order-2 grid shrink-0 grid-cols-4 app-border pb-[env(safe-area-inset-bottom)] md:order-2 md:border-t-0 md:border-b md:pb-0 ${
            sheetSnap === 'closed' ? 'border-t-0' : 'border-t'
          }`}
        >
          {(
            [
              { id: 'paradas', label: 'Paradas', icon: MapPin },
              { id: 'linhas', label: 'Linhas', icon: Bus },
              { id: 'rotas', label: 'Rotas', icon: RouteIcon },
              { id: 'favoritos', label: 'Favoritos', icon: Star },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                id={`tab-${id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
                  if (isMobile) {
                    if (sheetSnap === 'closed') {
                      setActiveTab(id);
                      setSheetSnap('half');
                    } else if (activeTab === id) {
                      setSheetSnap('closed');
                    } else {
                      setActiveTab(id);
                    }
                  } else {
                    setActiveTab(id);
                  }
                }}
                className={`flex h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold leading-none transition md:h-11 md:flex-row md:gap-1.5 md:text-xs cursor-pointer ${
                  selected ? '' : 'app-text-muted hover:opacity-80'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Expandable Sheet Panel (slides up above fixed bottom bar on mobile; always open on desktop) */}
        <div
          className={`order-1 flex min-h-0 flex-col overflow-hidden transition-[max-height,opacity] duration-300 ease-out md:order-3 md:max-h-none md:flex-1 md:opacity-100 md:pointer-events-auto ${sheetPanelClass}`}
        >
          {/* Mobile drag pill */}
          <button
            type="button"
            onPointerDown={handleDragStart}
            onPointerUp={handleDragEnd}
            aria-label="Arraste ou toque para ajustar a altura do painel"
            className="flex min-h-[32px] w-full shrink-0 touch-none items-center justify-center md:hidden cursor-grab active:cursor-grabbing"
          >
            <span className="h-1.5 w-11 rounded-full bg-current opacity-25" />
          </button>

          {/* Scrollable Content */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 custom-scroll">
          {/* PARADAS TAB */}
          <div role="tabpanel" aria-labelledby="tab-paradas" hidden={activeTab !== 'paradas'}>
            {activeTab === 'paradas' && (
              <div className="p-3">
                {selectedStop ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStop(null);
                          setStopDetails(null);
                        }}
                        aria-label="Voltar para paradas próximas"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border app-border app-subtle md:h-9 md:w-9 hover:opacity-85 cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-sm font-bold leading-snug">{selectedStop.nome}</h2>
                        <p className="mt-0.5 text-xs app-text-muted">
                          Parada #{selectedStop.cod}
                          {selectedStop.siu ? ` · SIU ${selectedStop.siu}` : ''}
                          {stopDetails?.horaConsulta
                            ? ` · ${stopDetails.horaConsulta.split(' ')[1] ?? stopDetails.horaConsulta}`
                            : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleStopFavorite(selectedStop)}
                        aria-label={
                          isStopFavorite(selectedStop.cod)
                            ? 'Remover parada dos favoritos'
                            : 'Favoritar parada'
                        }
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border app-border app-subtle md:h-9 md:w-9 transition hover:border-amber-400 cursor-pointer"
                      >
                        <Star
                          className={`h-4 w-4 ${
                            isStopFavorite(selectedStop.cod)
                              ? 'fill-amber-400 text-amber-400'
                              : 'app-text-muted'
                          }`}
                        />
                      </button>
                    </div>

                    {accessibleOnly && (
                      <div className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium app-accent-soft">
                        <Accessibility className="h-4 w-4 shrink-0" />
                        Exibindo apenas ônibus acessíveis (com elevador).
                      </div>
                    )}

                    <section>
                      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider app-text-muted">
                        Próximas chegadas
                      </h3>
                      {loadingStopDetails ? (
                        <div className="flex items-center justify-center gap-2 rounded-xl border app-border py-6 text-xs app-text-muted">
                          <Loader2 className="h-4 w-4 animate-spin app-accent-text" />
                          Consultando SIU Mobile…
                        </div>
                      ) : stopDetailsError ? (
                        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                          {stopDetailsError}
                        </div>
                      ) : (stopDetails?.previsoes.length ?? 0) === 0 ? (
                        <div className="rounded-xl app-subtle p-4 text-center">
                          <Clock className="mx-auto mb-1.5 h-5 w-5 app-text-muted" />
                          <p className="text-xs font-semibold">
                            Nenhuma previsão nos próximos 30 min
                          </p>
                          <p className="mt-1 text-[11px] app-text-muted">
                            A API do SIU Mobile retorna ônibus a menos de 30 minutos ou saídas próximas.
                          </p>
                        </div>
                      ) : (
                        <ul className="flex flex-col gap-2">
                          {stopDetails?.previsoes.map((p, idx) => (
                            <li key={`${p.sgLin}-${p.numVeicGestor}-${idx}`}>
                              <button
                                type="button"
                                onClick={() => openLineByCodeOrSigla(null, p.sgLin)}
                                className="flex w-full items-center gap-3 rounded-xl border app-border app-surface p-2.5 text-left transition hover:border-emerald-600 cursor-pointer"
                              >
                                <span className="font-signage inline-flex min-w-[50px] shrink-0 items-center justify-center rounded-lg px-2 py-1.5 text-sm font-bold app-accent-bg">
                                  {p.sgLin}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-xs font-semibold">
                                      {p.apelidoLinha || `Linha ${p.sgLin}`}
                                    </span>
                                    {p.acessivel && (
                                      <Accessibility className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                                    )}
                                  </div>
                                  {p.numVeicGestor && (
                                    <p className="text-[11px] app-text-muted">
                                      Prefixo {p.numVeicGestor}
                                    </p>
                                  )}
                                </div>
                                <div className="shrink-0 text-right">
                                  {p.minutes !== null ? (
                                    <span
                                      className={`font-signage inline-flex rounded-lg px-2.5 py-1 text-sm font-bold ${
                                        p.minutes <= 3 ? 'app-accent-bg' : 'app-accent-soft'
                                      }`}
                                    >
                                      {p.minutes === 0 ? 'Agora' : `${p.minutes} min`}
                                    </span>
                                  ) : (
                                    <span className="font-signage inline-flex rounded-lg px-2 py-1 text-xs font-bold app-badge-warn">
                                      {p.departureTime ? `Saída ${p.departureTime}` : p.prev}
                                    </span>
                                  )}
                                </div>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    {stopDetails && stopDetails.linhas.length > 0 && (
                      <section>
                        <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider app-text-muted">
                          Linhas nesta parada ({stopDetails.linhas.length})
                        </h3>
                        <ul className="divide-y app-border overflow-hidden rounded-xl border app-surface">
                          {stopDetails.linhas.map((l) => (
                            <li key={l.codLinha}>
                              <button
                                type="button"
                                onClick={() => openLineByCodeOrSigla(l.codLinha, l.numLinha)}
                                className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition app-hover cursor-pointer"
                              >
                                <span className="font-signage inline-flex min-w-[44px] shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-xs font-bold app-accent-soft">
                                  {l.numLinha}
                                </span>
                                <span className="truncate text-xs font-medium">{l.descricao}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {/* Action-oriented quick CTA */}
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('rotas');
                        if (sheetSnap === 'closed') setSheetSnap('half');
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl app-subtle px-3 py-2.5 text-left transition app-hover cursor-pointer"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg app-accent-bg">
                        <RouteIcon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold">Para onde você vai?</p>
                        <p className="text-[11px] app-text-muted">
                          Planeje sua rota com ônibus, baldeação e caminhada
                        </p>
                      </div>
                      <ArrowRight className="h-4 w-4 app-text-muted" />
                    </button>

                    <div className="flex items-center justify-between px-0.5">
                      <h2 className="text-[11px] font-bold uppercase tracking-wider app-text-muted">
                        Paradas próximas ({nearbyStops.length})
                      </h2>
                      <span className="text-[11px] app-text-muted">Raio 1 km</span>
                    </div>

                    {loadingStops ? (
                      <div className="flex items-center justify-center gap-2 py-8 text-xs app-text-muted">
                        <Loader2 className="h-4 w-4 animate-spin app-accent-text" />
                        Buscando paradas próximas…
                      </div>
                    ) : stopsError ? (
                      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                        {stopsError}
                      </div>
                    ) : nearbyStops.length === 0 ? (
                      <div className="rounded-xl app-subtle p-4 text-center text-xs app-text-muted">
                        Nenhuma parada encontrada em 1 km. Toque em outro ponto do mapa.
                      </div>
                    ) : (
                      <ul className="divide-y app-border overflow-hidden rounded-xl border app-surface">
                        {nearbyStops.map((stop) => (
                          <li key={stop.cod}>
                            <button
                              type="button"
                              onClick={() => handleSelectStop(stop)}
                              className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition app-hover cursor-pointer"
                            >
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg app-accent-soft">
                                <MapPin className="h-4 w-4" aria-hidden="true" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold">{stop.nome}</p>
                                <p className="text-[11px] app-text-muted">
                                  Parada #{stop.cod}
                                  {stop.siu ? ` · ${stop.siu}` : ''}
                                </p>
                              </div>
                              {stop.distanceMeters !== undefined && (
                                <span className="font-signage shrink-0 text-[11px] font-semibold app-text-muted">
                                  {formatDistance(stop.distanceMeters)}
                                </span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="px-0.5 text-center text-[11px] app-text-muted">
                      Toque em qualquer ponto do mapa para buscar paradas ali.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* LINHAS TAB */}
          <div role="tabpanel" aria-labelledby="tab-linhas" hidden={activeTab !== 'linhas'}>
            {activeTab === 'linhas' && (
              <div className="p-3">
                {selectedLine ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLine(null);
                          setLineDetails(null);
                          setLineTimetable(null);
                        }}
                        aria-label="Voltar para lista de linhas"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border app-border app-subtle md:h-9 md:w-9 hover:opacity-85 cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-signage inline-flex shrink-0 items-center rounded-lg px-2 py-0.5 text-sm font-bold app-accent-bg">
                            {selectedLine.sgl}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold app-accent-soft">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                visibleVehicles.length > 0
                                  ? 'bg-emerald-500 animate-pulse'
                                  : 'bg-slate-400'
                              }`}
                            />
                            {visibleVehicles.length}{' '}
                            {visibleVehicles.length === 1 ? 'ônibus' : 'ônibus'}
                          </span>
                        </div>
                        <h2 className="mt-1 text-xs font-bold leading-snug">{selectedLine.nom}</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleLineFavorite(selectedLine)}
                        aria-label={
                          isLineFavorite(selectedLine.cod)
                            ? 'Remover linha dos favoritos'
                            : 'Favoritar linha'
                        }
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border app-border app-subtle md:h-9 md:w-9 transition hover:border-amber-400 cursor-pointer"
                      >
                        <Star
                          className={`h-4 w-4 ${
                            isLineFavorite(selectedLine.cod)
                              ? 'fill-amber-400 text-amber-400'
                              : 'app-text-muted'
                          }`}
                        />
                      </button>
                    </div>

                    <div
                      role="tablist"
                      aria-label="Detalhes da linha"
                      className="grid grid-cols-2 rounded-xl border app-border app-subtle p-1"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={lineSubTab === 'aovivo'}
                        onClick={() => setLineSubTab('aovivo')}
                        className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                          lineSubTab === 'aovivo' ? 'app-surface shadow-sm' : 'app-text-muted'
                        }`}
                      >
                        Ao Vivo & Paradas
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={lineSubTab === 'horarios'}
                        onClick={() => setLineSubTab('horarios')}
                        className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                          lineSubTab === 'horarios' ? 'app-surface shadow-sm' : 'app-text-muted'
                        }`}
                      >
                        Horários
                      </button>
                    </div>

                    {lineSubTab === 'aovivo' ? (
                      loadingLineDetails ? (
                        <div className="flex items-center justify-center gap-2 py-8 text-xs app-text-muted">
                          <Loader2 className="h-4 w-4 animate-spin app-accent-text" />
                          Carregando rota e ônibus ao vivo…
                        </div>
                      ) : lineDetailsError ? (
                        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                          {lineDetailsError}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-3">
                          <section>
                            <div className="mb-1.5 flex items-center justify-between">
                              <h3 className="text-[11px] font-bold uppercase tracking-wider app-text-muted">
                                Veículos em circulação
                              </h3>
                              {lineDetails?.horaConsulta && (
                                <span className="font-signage text-[11px] app-text-muted">
                                  {lineDetails.horaConsulta.split(' ')[1] ??
                                    lineDetails.horaConsulta}
                                </span>
                              )}
                            </div>

                            {visibleVehicles.length === 0 ? (
                              <div className="rounded-xl app-subtle p-3 text-center text-xs app-text-muted">
                                Nenhum ônibus localizado no GPS agora. Consulte a aba{' '}
                                <strong>Horários</strong>.
                              </div>
                            ) : (
                              <ul className="divide-y app-border overflow-hidden rounded-xl border app-surface">
                                {visibleVehicles.map((v) => {
                                  const itIdx = Math.max(
                                    0,
                                    (lineDetails?.codItinerarios ?? []).indexOf(v.codItinerario)
                                  );
                                  const dotColor = ROUTE_COLORS[itIdx % ROUTE_COLORS.length];
                                  return (
                                    <li key={`${v.numVeicGestor}-${v.codItinerario}`}>
                                      <button
                                        type="button"
                                        onClick={() => triggerFly(v.lat, v.lon, 16)}
                                        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition app-hover cursor-pointer"
                                      >
                                        <span
                                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white"
                                          style={{ backgroundColor: dotColor }}
                                        >
                                          <Navigation className="h-3.5 w-3.5" />
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <p className="text-xs font-semibold">
                                            Prefixo {v.numVeicGestor || '—'}
                                          </p>
                                          <p className="text-[11px] app-text-muted">
                                            Itinerário {v.codItinerario} · toque para focar
                                          </p>
                                        </div>
                                        {v.acessivel && (
                                          <Accessibility className="h-4 w-4 text-sky-500" />
                                        )}
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </section>

                          {lineDetails && lineDetails.paradas.length > 0 && (
                            <section>
                              <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider app-text-muted">
                                Paradas verificadas da linha ({lineDetails.paradas.length})
                              </h3>
                              <ul className="divide-y app-border overflow-hidden rounded-xl border app-surface">
                                {lineDetails.paradas.map((s) => (
                                  <li key={s.cod}>
                                    <button
                                      type="button"
                                      onClick={() => handleSelectStop(s)}
                                      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition app-hover cursor-pointer"
                                    >
                                      <MapPin className="h-3.5 w-3.5 shrink-0 app-accent-text" />
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-xs font-medium">{s.nome}</p>
                                        {s.sent && (
                                          <p className="text-[10px] app-text-muted">
                                            Sentido: {s.sent}
                                          </p>
                                        )}
                                      </div>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </section>
                          )}
                        </div>
                      )
                    ) : loadingTimetable ? (
                      <div className="flex items-center justify-center gap-2 py-8 text-xs app-text-muted">
                        <Loader2 className="h-4 w-4 animate-spin app-accent-text" />
                        Carregando quadro de horários…
                      </div>
                    ) : !lineTimetable || lineTimetable.qros.length === 0 ? (
                      <div className="rounded-xl app-subtle p-4 text-center text-xs app-text-muted">
                        Quadro de horários não disponível no SIU Mobile para esta linha.
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap gap-1.5">
                          {dayTypes.map((dt) => (
                            <button
                              key={dt}
                              type="button"
                              onClick={() => setSelectedDayType(dt)}
                              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                                selectedDayType === dt
                                  ? 'border-emerald-600 app-accent-bg'
                                  : 'app-border app-subtle hover:opacity-85'
                              }`}
                            >
                              {dt}
                            </button>
                          ))}
                        </div>

                        {groupedSchedules.map(([origin, times]) => {
                          const nextIdx = times.findIndex((t) => {
                            const mins = parseHHMM(t);
                            return mins !== null && mins >= currentBahiaMin;
                          });
                          return (
                            <section
                              key={origin}
                              className="rounded-xl border app-border app-surface p-3"
                            >
                              <h3 className="mb-2 text-xs font-bold">{origin}</h3>
                              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
                                {times.map((time, idx) => {
                                  const isNext = idx === nextIdx;
                                  const mins = parseHHMM(time);
                                  const isPast = mins !== null && mins < currentBahiaMin;
                                  return (
                                    <span
                                      key={`${origin}-${time}-${idx}`}
                                      className={`font-signage rounded-lg py-1.5 text-center text-xs font-semibold ${
                                        isNext
                                          ? 'app-accent-bg shadow-sm'
                                          : isPast
                                            ? 'app-subtle app-text-muted opacity-55'
                                            : 'app-subtle'
                                      }`}
                                    >
                                      {time}
                                    </span>
                                  );
                                })}
                              </div>
                            </section>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <h2 className="px-0.5 text-[11px] font-bold uppercase tracking-wider app-text-muted">
                      Linhas de Feira de Santana ({filteredLines.length})
                    </h2>
                    {loadingLines ? (
                      <div className="flex items-center justify-center gap-2 py-8 text-xs app-text-muted">
                        <Loader2 className="h-4 w-4 animate-spin app-accent-text" />
                        Carregando linhas…
                      </div>
                    ) : linesError ? (
                      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                        {linesError}
                      </div>
                    ) : (
                      <ul className="divide-y app-border overflow-hidden rounded-xl border app-surface">
                        {filteredLines.map((line) => (
                          <li key={line.cod}>
                            <button
                              type="button"
                              onClick={() => handleSelectLine(line)}
                              className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition app-hover cursor-pointer"
                            >
                              <span className="font-signage inline-flex min-w-[48px] shrink-0 items-center justify-center rounded-lg px-2 py-1 text-xs font-bold app-accent-soft">
                                {line.sgl}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-xs font-medium">
                                {line.nom}
                              </span>
                              {isLineFavorite(line.cod) && (
                                <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ROTAS (ROUTE PLANNER) TAB */}
          <div role="tabpanel" aria-labelledby="tab-rotas" hidden={activeTab !== 'rotas'}>
            {activeTab === 'rotas' && (
              <div className="flex flex-col gap-3 p-3">
                <div className="relative rounded-2xl app-subtle p-2">
                  <div className="flex flex-col gap-2 pr-10">
                    <div className="relative flex items-center gap-2 rounded-xl border app-border app-surface px-2.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-600 ring-4 ring-emerald-500/20" />
                      <input
                        type="text"
                        value={originText}
                        onChange={(e) => {
                          setOriginText(e.target.value);
                          setRouteOrigin(null);
                        }}
                        onFocus={() => setActivePlaceField('origin')}
                        onBlur={() => setTimeout(() => setActivePlaceField(null), 200)}
                        placeholder="Origem (ex: Tomba, UEFS…)"
                        aria-label="Endereço ou local de origem"
                        className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleUseGpsForOrigin}
                        title="Usar meu GPS como origem"
                        aria-label="Usar meu GPS como origem"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-text-muted app-hover cursor-pointer"
                      >
                        <Crosshair className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPickMode('origin');
                          setSheetSnap('closed');
                        }}
                        title="Escolher origem no mapa"
                        aria-label="Escolher origem no mapa"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-text-muted app-hover cursor-pointer"
                      >
                        <MapPin className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="relative flex items-center gap-2 rounded-xl border app-border app-surface px-2.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600 ring-4 ring-rose-500/20" />
                      <input
                        type="text"
                        value={destText}
                        onChange={(e) => {
                          setDestText(e.target.value);
                          setRouteDest(null);
                        }}
                        onFocus={() => setActivePlaceField('destination')}
                        onBlur={() => setTimeout(() => setActivePlaceField(null), 200)}
                        placeholder="Destino (ex: Boulevard, Centro…)"
                        aria-label="Endereço ou local de destino"
                        className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setPickMode('destination');
                          setSheetSnap('closed');
                        }}
                        title="Escolher destino no mapa"
                        aria-label="Escolher destino no mapa"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-text-muted app-hover cursor-pointer"
                      >
                        <MapPin className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSwapEndpoints}
                    aria-label="Inverter origem e destino"
                    title="Inverter origem e destino"
                    className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border app-border app-surface shadow-sm transition app-hover cursor-pointer"
                  >
                    <ArrowUpDown className="h-4 w-4 app-accent-text" />
                  </button>

                  {activePlaceField && (
                    <div className="mt-2 max-h-52 overflow-y-auto rounded-xl border app-border app-surface p-1 shadow-lg custom-scroll">
                      {loadingSuggestions ? (
                        <div className="flex items-center justify-center gap-2 py-3 text-xs app-text-muted">
                          <Loader2 className="h-3.5 w-3.5 animate-spin app-accent-text" />
                          Buscando locais em Feira de Santana…
                        </div>
                      ) : placeSuggestions.length === 0 ? (
                        <p className="px-3 py-2 text-xs app-text-muted">
                          Nenhum local encontrado. Tente outro nome ou toque no pino.
                        </p>
                      ) : (
                        placeSuggestions.map((place) => (
                          <button
                            key={place.id}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              const picked: SelectedPlace = {
                                lat: place.lat,
                                lon: place.lon,
                                label: place.label,
                              };
                              if (activePlaceField === 'origin') {
                                setOriginText(place.label);
                                setRouteOrigin(picked);
                              } else {
                                setDestText(place.label);
                                setRouteDest(picked);
                              }
                              setActivePlaceField(null);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition app-hover cursor-pointer"
                          >
                            <MapPin
                              className={`h-4 w-4 shrink-0 ${
                                place.source === 'landmark'
                                  ? 'app-accent-text'
                                  : 'app-text-muted'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold">{place.label}</p>
                              <p className="truncate text-[11px] app-text-muted">
                                {place.subtitle}
                              </p>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {!planningRoute && plannedRoutes.length === 0 && !routeError && (
                  <div className="flex flex-col gap-2">
                    <p className="px-0.5 text-[11px] font-bold uppercase tracking-wider app-text-muted">
                      Sugestões rápidas
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        {
                          label: 'Tomba → UEFS',
                          o: { lat: -12.2836, lon: -38.9571, label: 'Tomba' },
                          d: { lat: -12.1997, lon: -38.9722, label: 'UEFS' },
                        },
                        {
                          label: 'Term. Central → Boulevard',
                          o: { lat: -12.2598, lon: -38.9615, label: 'Terminal Central' },
                          d: { lat: -12.2528, lon: -38.9384, label: 'Boulevard' },
                        },
                        {
                          label: 'Feiraguay → UEFS',
                          o: { lat: -12.2591, lon: -38.9686, label: 'Feiraguay' },
                          d: { lat: -12.1997, lon: -38.9722, label: 'UEFS' },
                        },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setOriginText(preset.o.label);
                            setDestText(preset.d.label);
                            setRouteOrigin(preset.o);
                            setRouteDest(preset.d);
                          }}
                          className="rounded-full border app-border app-surface px-3 py-1.5 text-xs font-semibold transition hover:border-emerald-600 cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1 px-0.5 text-[11px] app-text-muted">
                      Grafo de paradas do SIU Mobile FSA + caminhadas reais via OSRM. Tempos a bordo são estimados.
                    </p>
                  </div>
                )}

                {planningRoute && (
                  <div className="flex items-center justify-center gap-2 rounded-xl app-subtle py-6 text-xs app-text-muted">
                    <Loader2 className="h-4 w-4 animate-spin app-accent-text" />
                    Calculando melhores rotas e caminhadas…
                  </div>
                )}

                {routeError && (
                  <div className="rounded-xl border border-amber-500/30 p-3 text-xs app-badge-warn">
                    {routeError}
                  </div>
                )}

                {plannedRoutes.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between px-0.5">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider app-text-muted">
                        Melhores opções ({plannedRoutes.length})
                      </h3>
                      <button
                        type="button"
                        onClick={clearPlannedRoute}
                        className="text-xs font-semibold app-accent-text hover:underline cursor-pointer"
                      >
                        Limpar
                      </button>
                    </div>

                    {plannedRoutes.map((route) => {
                      const isSelected = route.id === selectedRouteId;
                      return (
                        <div
                          key={route.id}
                          className={`rounded-2xl border transition ${
                            isSelected
                              ? 'border-emerald-600 app-surface shadow-md'
                              : 'app-border app-surface opacity-90 hover:opacity-100'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRouteId(route.id);
                              setFitNonce((n) => n + 1);
                            }}
                            className="flex w-full flex-col gap-2 p-3 text-left cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-signage text-lg font-bold">
                                  {route.totalMinutes} min
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                    route.transfers === 0
                                      ? 'app-badge-direct'
                                      : 'app-badge-transfer'
                                  }`}
                                >
                                  {route.transfers === 0 ? 'Direta' : '1 baldeação'}
                                </span>
                              </div>
                              <span className="font-signage flex items-center gap-1 text-[11px] font-medium app-text-muted">
                                <Footprints className="h-3.5 w-3.5" />
                                {formatDistance(route.totalWalkMeters)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              {(() => {
                                let busIdx = 0;
                                return route.legs.map((leg, i) => {
                                  const color =
                                    leg.type === 'bus'
                                      ? ROUTE_COLORS[busIdx++ % ROUTE_COLORS.length]
                                      : undefined;
                                  return (
                                    <span key={i} className="inline-flex items-center gap-1">
                                      {i > 0 && (
                                        <span className="text-[10px] app-text-muted">→</span>
                                      )}
                                      {leg.type === 'walk' ? (
                                        <span className="font-signage inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold app-walk-pill">
                                          <Footprints className="h-3 w-3" />
                                          {leg.durationMinutes}m
                                        </span>
                                      ) : (
                                        <span
                                          className="font-signage inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold text-white"
                                          style={{ backgroundColor: color }}
                                        >
                                          <Bus className="h-3 w-3" />
                                          {leg.sgl}
                                        </span>
                                      )}
                                    </span>
                                  );
                                });
                              })()}
                            </div>
                          </button>

                          {/* Visual Vertical Transit Stepper */}
                          {isSelected && (
                            <div className="border-t app-border px-3 py-3">
                              {(() => {
                                let busIdx = 0;
                                return (
                                  <ol className="flex flex-col">
                                    {route.legs.map((leg, idx) => {
                                      const isLast = idx === route.legs.length - 1;
                                      const busColor =
                                        leg.type === 'bus'
                                          ? ROUTE_COLORS[busIdx++ % ROUTE_COLORS.length]
                                          : undefined;
                                      return (
                                        <li key={idx} className="flex gap-3">
                                          {/* Vertical timeline rail */}
                                          <div className="flex flex-col items-center">
                                            {leg.type === 'walk' ? (
                                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full app-walk-pill">
                                                <Footprints className="h-3 w-3" />
                                              </span>
                                            ) : (
                                              <span
                                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white shadow-sm"
                                                style={{ backgroundColor: busColor }}
                                              >
                                                <Bus className="h-3 w-3" />
                                              </span>
                                            )}
                                            {!isLast &&
                                              (leg.type === 'walk' ? (
                                                <span className="my-1 min-h-[24px] w-0 flex-1 border-l-2 border-dotted border-slate-400/70" />
                                              ) : (
                                                <span
                                                  className="my-1 min-h-[30px] w-1 flex-1 rounded-full"
                                                  style={{ backgroundColor: busColor }}
                                                />
                                              ))}
                                          </div>

                                          {/* Step content */}
                                          <div className={`min-w-0 flex-1 ${isLast ? 'pb-0.5' : 'pb-3'}`}>
                                            {leg.type === 'walk' ? (
                                              <>
                                                <p className="text-xs font-semibold">
                                                  Caminhe {formatDistance(leg.distanceMeters)}{' '}
                                                  <span className="font-signage app-text-muted">
                                                    ({leg.durationMinutes} min)
                                                  </span>
                                                </p>
                                                <p className="truncate text-[11px] app-text-muted">
                                                  Até {leg.toLabel}
                                                </p>
                                              </>
                                            ) : (
                                              <>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <span
                                                    className="font-signage rounded px-1.5 py-0.5 text-[11px] font-bold text-white"
                                                    style={{ backgroundColor: busColor }}
                                                  >
                                                    {leg.sgl}
                                                  </span>
                                                  <span className="font-signage text-xs font-semibold">
                                                    ~{leg.estimatedMinutes} min · {leg.stopCount}{' '}
                                                    paradas
                                                  </span>
                                                  {leg.livePrevText && (
                                                    <span className="rounded-full px-2 py-0.5 text-[10px] font-bold app-badge-direct">
                                                      Ao vivo: {leg.livePrevText}
                                                    </span>
                                                  )}
                                                </div>
                                                <p className="mt-0.5 truncate text-[11px] app-text-muted">
                                                  <strong className="font-semibold">Embarque:</strong>{' '}
                                                  {leg.boardStop.nome}
                                                </p>
                                                <p className="truncate text-[11px] app-text-muted">
                                                  <strong className="font-semibold">Desembarque:</strong>{' '}
                                                  {leg.alightStop.nome}
                                                </p>
                                              </>
                                            )}
                                          </div>
                                        </li>
                                      );
                                    })}
                                  </ol>
                                );
                              })()}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* FAVORITOS TAB */}
          <div role="tabpanel" aria-labelledby="tab-favoritos" hidden={activeTab !== 'favoritos'}>
            {activeTab === 'favoritos' && (
              <div className="p-3">
                {favorites.length === 0 ? (
                  <div className="rounded-2xl app-subtle p-6 text-center">
                    <Star className="mx-auto mb-2 h-6 w-6 app-text-muted" />
                    <p className="text-sm font-semibold">Nenhum favorito ainda</p>
                    <p className="mt-1 text-xs app-text-muted">
                      Toque na estrela em qualquer parada ou linha para acessar rápido aqui.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y app-border overflow-hidden rounded-xl border app-surface">
                    {favorites.map((fav) => (
                      <li key={`${fav.type}-${fav.cod}`} className="flex items-center gap-2 p-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (fav.type === 'stop') {
                              handleSelectStop({
                                cod: fav.cod,
                                siu: '',
                                nome: fav.nome,
                                lat: fav.lat,
                                lon: fav.lon,
                              });
                            } else {
                              handleSelectLine({ cod: fav.cod, sgl: fav.sgl, nom: fav.nom });
                            }
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                        >
                          {fav.type === 'stop' ? (
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-accent-soft">
                              <MapPin className="h-4 w-4" />
                            </span>
                          ) : (
                            <span className="font-signage inline-flex min-w-[46px] shrink-0 items-center justify-center rounded-lg px-2 py-1 text-xs font-bold app-accent-bg">
                              {fav.sgl}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold">
                              {fav.type === 'stop' ? fav.nome : fav.nom}
                            </p>
                            <p className="text-[11px] app-text-muted">
                              {fav.type === 'stop' ? `Parada #${fav.cod}` : `Linha ${fav.sgl}`}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            persistFavorites(
                              favorites.filter((f) => !(f.type === fav.type && f.cod === fav.cod))
                            )
                          }
                          aria-label="Remover favorito"
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl app-text-muted transition hover:bg-red-500/10 hover:text-red-500 md:h-9 md:w-9 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
