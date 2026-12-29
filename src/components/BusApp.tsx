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
  Bus,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Loader2,
  MapPin,
  Minus,
  Navigation,
  Pause,
  Play,
  Plus,
  RefreshCw,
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
  LineDetailsResponse,
  LineTimetableResponse,
  LineVehiclesResponse,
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
        Carregando mapa de Feira de Santana…
      </div>
    </div>
  ),
});

type MainTab = 'paradas' | 'linhas' | 'favoritos';
type LineSubTab = 'aovivo' | 'horarios';
type SheetSnap = 'peek' | 'half' | 'full';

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
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half');

  // Global data
  const [allLines, setAllLines] = useState<BusLine[]>([]);
  const [loadingLines, setLoadingLines] = useState(true);
  const [linesError, setLinesError] = useState<string | null>(null);

  // Search state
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
  const [userLocation, setUserLocation] = useState<{ lat: number; lon: number } | null>(
    null
  );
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

  // Favorites
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const triggerFly = useCallback((lat: number, lon: number, zoom = 16) => {
    flyNonceRef.current += 1;
    setFlyTarget({ lat, lon, zoom, nonce: flyNonceRef.current });
  }, []);

  // Load favorites from localStorage
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FAVORITES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setFavorites(parsed);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const persistFavorites = useCallback((next: FavoriteItem[]) => {
    setFavorites(next);
    try {
      window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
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
        persistFavorites(
          favorites.filter((f) => !(f.type === 'stop' && f.cod === stop.cod))
        );
        showToast('Parada removida dos favoritos');
      } else {
        persistFavorites([
          {
            type: 'stop',
            cod: stop.cod,
            nome: stop.nome,
            lat: stop.lat,
            lon: stop.lon,
          },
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
        persistFavorites(
          favorites.filter((f) => !(f.type === 'line' && f.cod === line.cod))
        );
        showToast(`Linha ${line.sgl} removida dos favoritos`);
      } else {
        persistFavorites([
          { type: 'line', cod: line.cod, sgl: line.sgl, nom: line.nom },
          ...favorites,
        ]);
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

  // Initial load
  useEffect(() => {
    fetchAllLines();
    fetchNearbyStops(FSA_CENTER[0], FSA_CENTER[1], 1000);
  }, [fetchAllLines, fetchNearbyStops]);

  // Fetch stop details
  const fetchStopDetails = useCallback(
    async (cod: number, acessOnly: boolean, silent = false) => {
      if (!silent) {
        setLoadingStopDetails(true);
        setStopDetailsError(null);
      } else {
        setIsRefreshingLive(true);
      }
      try {
        const res = await fetch(
          `/api/paradas/${cod}?acessiveis=${acessOnly ? 'true' : 'false'}`
        );
        if (!res.ok) throw new Error('Falha na previsão');
        const data: StopDetailsResponse = await res.json();
        setStopDetails(data);
        setStopDetailsError(null);
      } catch {
        if (!silent) {
          setStopDetailsError('Não foi possível obter previsões desta parada.');
        }
      } finally {
        setLoadingStopDetails(false);
        setIsRefreshingLive(false);
      }
    },
    []
  );

  // Select a stop
  const handleSelectStop = useCallback(
    (stop: BusStop) => {
      setSelectedLine(null);
      setLineDetails(null);
      setLineTimetable(null);
      setSelectedStop(stop);
      setActiveTab('paradas');
      setSheetSnap((prev) => (prev === 'peek' ? 'half' : prev));
      setCountdown(REFRESH_INTERVAL_SEC);
      triggerFly(stop.lat, stop.lon, 16);
      fetchStopDetails(stop.cod, accessibleOnly, false);
    },
    [accessibleOnly, fetchStopDetails, triggerFly]
  );

  // Re-fetch active stop predictions if accessibility toggle changes
  useEffect(() => {
    if (selectedStop) {
      fetchStopDetails(selectedStop.cod, accessibleOnly, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessibleOnly]);

  // Fetch line timetable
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

  // Select a line
  const handleSelectLine = useCallback(
    async (line: BusLine) => {
      setSelectedStop(null);
      setStopDetails(null);
      setSelectedLine(line);
      setActiveTab('linhas');
      setLineSubTab('aovivo');
      setSearchFocused(false);
      setSheetSnap((prev) => (prev === 'peek' ? 'half' : prev));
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
    },
    []
  );

  // Lazy-load timetable when switching to Horários sub-tab
  useEffect(() => {
    if (selectedLine && lineSubTab === 'horarios' && !lineTimetable && !loadingTimetable) {
      fetchTimetable(selectedLine.cod);
    }
  }, [selectedLine, lineSubTab, lineTimetable, loadingTimetable, fetchTimetable]);

  // Refresh live vehicles for active line
  const refreshLineVehicles = useCallback(async () => {
    if (!selectedLine) return;
    setIsRefreshingLive(true);
    try {
      const itCsv = lineDetails?.codItinerarios?.join(',') ?? '';
      const params = new URLSearchParams({ sgl: selectedLine.sgl });
      if (itCsv) params.set('itinerarios', itCsv);
      const res = await fetch(
        `/api/linhas/${selectedLine.cod}/veiculos?${params.toString()}`
      );
      if (!res.ok) return;
      const data: LineVehiclesResponse = await res.json();
      setLineDetails((prev) =>
        prev && prev.cod === selectedLine.cod
          ? {
              ...prev,
              veiculos: data.veiculos,
              codItinerarios:
                data.codItinerarios.length > 0
                  ? data.codItinerarios
                  : prev.codItinerarios,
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
    if (selectedStop) {
      fetchStopDetails(selectedStop.cod, accessibleOnly, true);
    } else if (selectedLine) {
      refreshLineVehicles();
    } else {
      fetchNearbyStops(searchCenter.lat, searchCenter.lon, 1000);
    }
  }, [
    selectedStop,
    selectedLine,
    accessibleOnly,
    searchCenter,
    fetchStopDetails,
    refreshLineVehicles,
    fetchNearbyStops,
  ]);

  // Auto-refresh interval when viewing live stop or line
  const hasLiveTarget = Boolean(selectedStop || selectedLine);
  useEffect(() => {
    if (!autoRefresh || !hasLiveTarget) return;
    const id = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          if (selectedStop) {
            fetchStopDetails(selectedStop.cod, accessibleOnly, true);
          } else if (selectedLine) {
            refreshLineVehicles();
          }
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

  // GPS locate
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
        setActiveTab('paradas');
        triggerFly(latitude, longitude, 16);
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
  }, [fetchNearbyStops, showToast, triggerFly]);

  // Map click handler
  const handleMapClick = useCallback(
    (lat: number, lon: number) => {
      if (selectedLine) return; // Don't discard active line on accidental map tap
      setSelectedStop(null);
      setStopDetails(null);
      setActiveTab('paradas');
      fetchNearbyStops(lat, lon, 1000);
    },
    [selectedLine, fetchNearbyStops]
  );

  // Filtered lines
  const filteredLines = useMemo(() => {
    const q = normalizeSearch(searchQuery.trim());
    if (!q) return allLines;
    return allLines.filter(
      (l) =>
        normalizeSearch(l.sgl).includes(q) || normalizeSearch(l.nom).includes(q)
    );
  }, [allLines, searchQuery]);

  // Vehicles filtered by accessibility when flagged
  const visibleVehicles = useMemo(() => {
    const list = lineDetails?.veiculos ?? [];
    if (!accessibleOnly) return list;
    // Only filter when the API provided explicit accessibility flag
    const hasFlags = list.some((v) => v.acessivel !== undefined);
    return hasFlags ? list.filter((v) => v.acessivel) : list;
  }, [lineDetails?.veiculos, accessibleOnly]);

  // Timetable grouping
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

  // Map stops to display (line stops vs nearby stops)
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
      if (match) {
        handleSelectLine(match);
      } else if (codLinha) {
        handleSelectLine({ cod: codLinha, sgl, nom: `Linha ${sgl}` });
      } else {
        showToast(`Linha ${sgl} não encontrada na lista.`);
      }
    },
    [allLines, handleSelectLine, showToast]
  );

  const cycleSheet = () => {
    setSheetSnap((prev) =>
      prev === 'peek' ? 'half' : prev === 'half' ? 'full' : 'peek'
    );
  };

  const sheetHeightClass =
    sheetSnap === 'peek'
      ? 'h-[118px]'
      : sheetSnap === 'half'
        ? 'h-[48dvh]'
        : 'h-[82dvh]';

  return (
    <div className="relative h-dvh w-screen overflow-hidden app-surface">
      {/* Full-screen Map Layer */}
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
          flyTarget={flyTarget}
          fitNonce={fitNonce}
          onStopClick={handleSelectStop}
          onMapClick={handleMapClick}
          onMapReady={(actions) => {
            mapActionsRef.current = actions;
          }}
        />
      </div>

      {/* Floating Top Bar + Landmark Chips */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex flex-col gap-2 p-3 md:left-4 md:right-auto md:top-4 md:w-[400px] md:p-0">
        <div className="pointer-events-auto relative flex items-center gap-2 rounded-2xl border p-2 shadow-lg app-glass">
          {/* Brand */}
          <button
            type="button"
            onClick={() => {
              setSelectedLine(null);
              setLineDetails(null);
              setSelectedStop(null);
              setStopDetails(null);
              setActiveTab('paradas');
              triggerFly(FSA_CENTER[0], FSA_CENTER[1], 14);
              fetchNearbyStops(FSA_CENTER[0], FSA_CENTER[1], 1000);
            }}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-2.5 font-bold tracking-tight app-accent-bg shadow-sm transition hover:opacity-95 cursor-pointer"
            title="Voltar ao centro de Feira de Santana"
          >
            <Bus className="h-4 w-4" aria-hidden="true" />
            <span className="hidden text-sm sm:inline">Busão FSA</span>
          </button>

          {/* Search input */}
          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 app-text-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchFocused(false);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              placeholder="Buscar linha (ex: 003)…"
              aria-label="Buscar linha de ônibus"
              className="h-10 w-full rounded-xl border app-border app-subtle pl-8 pr-8 text-sm outline-none transition focus:border-emerald-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 app-text-muted hover:opacity-80 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Accessibility filter */}
          <button
            type="button"
            onClick={() => {
              setAccessibleOnly((prev) => {
                const next = !prev;
                showToast(
                  next
                    ? 'Filtro de acessibilidade ativado'
                    : 'Mostrando todos os veículos'
                );
                return next;
              });
            }}
            aria-pressed={accessibleOnly}
            aria-label="Filtrar veículos acessíveis"
            title="Filtrar veículos acessíveis (com elevador)"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer ${
              accessibleOnly
                ? 'border-emerald-500 app-accent-bg shadow-sm'
                : 'app-border app-subtle hover:opacity-85'
            }`}
          >
            <Accessibility className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>

          {/* Theme toggle */}
          <ThemeToggle onResolvedChange={setTheme} />

          {/* Live search dropdown */}
          {searchFocused && searchQuery.trim().length > 0 && (
            <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-72 overflow-y-auto rounded-2xl border p-1.5 shadow-xl app-glass custom-scroll">
              {filteredLines.length === 0 ? (
                <p className="px-3 py-4 text-center text-sm app-text-muted">
                  Nenhuma linha encontrada para “{searchQuery}”.
                </p>
              ) : (
                filteredLines.slice(0, 12).map((line) => (
                  <button
                    key={line.cod}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      handleSelectLine(line);
                      setSearchQuery('');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-emerald-500/10 cursor-pointer"
                  >
                    <span className="inline-flex min-w-[46px] shrink-0 items-center justify-center rounded-lg px-2 py-1 text-xs font-extrabold app-accent-soft">
                      {line.sgl}
                    </span>
                    <span className="truncate text-sm font-medium">{line.nom}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* FSA Quick-jump chips */}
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
                setActiveTab('paradas');
                triggerFly(lm.lat, lm.lon, lm.zoom ?? 16);
                fetchNearbyStops(lm.lat, lm.lon, 1000);
              }}
              className="shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm app-glass transition hover:border-emerald-500 hover:text-emerald-600 cursor-pointer"
            >
              {lm.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Right Floating Map Controls */}
      <div className="fixed right-3 top-[124px] z-20 flex flex-col items-end gap-2 md:right-4 md:top-4">
        {/* Auto-refresh pill */}
        <div className="flex items-center overflow-hidden rounded-full border shadow-lg app-glass">
          <button
            type="button"
            onClick={() => setAutoRefresh((prev) => !prev)}
            aria-label={autoRefresh ? 'Pausar atualização automática' : 'Retomar atualização automática'}
            title={autoRefresh ? 'Pausar auto-refresh' : 'Retomar auto-refresh'}
            className="flex h-9 items-center gap-1.5 pl-3 pr-2 text-xs font-semibold transition hover:opacity-80 cursor-pointer"
          >
            {autoRefresh ? (
              <Pause className="h-3.5 w-3.5 app-accent-text" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5 app-text-muted" aria-hidden="true" />
            )}
            <span className="tabular-nums">
              {hasLiveTarget
                ? autoRefresh
                  ? `${countdown}s`
                  : 'Pausado'
                : 'Ao vivo'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleManualRefresh}
            aria-label="Atualizar agora"
            title="Atualizar agora"
            className="flex h-9 w-9 items-center justify-center border-l app-border transition hover:bg-emerald-500/10 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshingLive ? 'animate-spin app-accent-text' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* GPS Button */}
        <button
          type="button"
          onClick={handleLocateGps}
          aria-label="Usar minha localização GPS"
          title="Minha localização"
          className="flex h-11 w-11 items-center justify-center rounded-full border shadow-lg app-glass transition hover:border-emerald-500 cursor-pointer"
        >
          {locatingGps ? (
            <Loader2 className="h-5 w-5 animate-spin app-accent-text" aria-hidden="true" />
          ) : (
            <Crosshair className="h-5 w-5 app-accent-text" aria-hidden="true" />
          )}
        </button>

        {/* Zoom controls */}
        <div className="hidden flex-col overflow-hidden rounded-full border shadow-lg app-glass sm:flex">
          <button
            type="button"
            onClick={() => mapActionsRef.current?.zoomIn()}
            aria-label="Aumentar zoom"
            className="flex h-9 w-9 items-center justify-center border-b app-border transition hover:bg-emerald-500/10 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapActionsRef.current?.zoomOut()}
            aria-label="Diminuir zoom"
            className="flex h-9 w-9 items-center justify-center transition hover:bg-emerald-500/10 cursor-pointer"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-[120px] z-50 -translate-x-1/2 rounded-full bg-slate-900/90 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur md:bottom-5 md:left-auto md:right-5 md:top-auto md:translate-x-0"
        >
          {toast}
        </div>
      )}

      {/* Responsive Side Panel (Desktop) / Bottom Sheet (Mobile) */}
      <aside
        aria-label="Painel de paradas, linhas e favoritos"
        className={`fixed inset-x-0 bottom-0 z-20 flex flex-col rounded-t-3xl border-t shadow-2xl app-glass transition-[height] duration-300 ease-out md:bottom-4 md:left-4 md:right-auto md:top-[126px] md:h-auto md:w-[400px] md:rounded-2xl md:border ${sheetHeightClass}`}
      >
        {/* Mobile drag/snap handle */}
        <button
          type="button"
          onClick={cycleSheet}
          aria-label="Alternar altura do painel"
          className="flex w-full shrink-0 flex-col items-center gap-1 pt-2.5 pb-1 md:hidden cursor-pointer"
        >
          <span className="h-1 w-10 rounded-full bg-slate-400/50" />
          <span className="flex items-center gap-1 text-[11px] font-medium app-text-muted">
            {sheetSnap === 'full' ? (
              <>
                <ChevronDown className="h-3 w-3" /> Recolher
              </>
            ) : (
              <>
                <ChevronUp className="h-3 w-3" />{' '}
                {sheetSnap === 'peek' ? 'Expandir' : 'Ver mais'}
              </>
            )}
          </span>
        </button>

        {/* Accessible Tablist */}
        <div
          role="tablist"
          aria-label="Seções do Busão FSA"
          className="grid shrink-0 grid-cols-3 border-b app-border"
        >
          {(
            [
              { id: 'paradas', label: 'Paradas', icon: MapPin },
              { id: 'linhas', label: 'Linhas', icon: Bus },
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
                  setActiveTab(id);
                  if (sheetSnap === 'peek') setSheetSnap('half');
                }}
                className={`flex h-11 items-center justify-center gap-1.5 text-xs font-semibold transition cursor-pointer ${
                  selected ? '' : 'app-text-muted hover:opacity-80'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Panel Content */}
        <div className="min-h-0 flex-1 overflow-y-auto custom-scroll">
          {/* PARADAS TAB */}
          <div
            role="tabpanel"
            aria-labelledby="tab-paradas"
            hidden={activeTab !== 'paradas'}
          >
            {activeTab === 'paradas' && (
              <div className="p-3">
                {selectedStop ? (
                  /* Stop Detail View */
                  <div className="flex flex-col gap-3">
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStop(null);
                          setStopDetails(null);
                        }}
                        aria-label="Voltar para paradas próximas"
                        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border app-border app-subtle hover:opacity-85 cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-sm font-bold leading-snug">
                          {selectedStop.nome}
                        </h2>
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
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border app-border app-subtle transition hover:border-amber-400 cursor-pointer"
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

                    {/* Predictions */}
                    <section>
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider app-text-muted">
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
                        <div className="rounded-xl border app-border app-subtle p-4 text-center">
                          <Clock className="mx-auto mb-1.5 h-5 w-5 app-text-muted" />
                          <p className="text-xs font-semibold">
                            Nenhuma previsão nos próximos 30 min
                          </p>
                          <p className="mt-1 text-[11px] app-text-muted">
                            A API do SIU Mobile retorna apenas ônibus a menos de 30 minutos ou saídas próximas.
                          </p>
                        </div>
                      ) : (
                        <ul className="flex flex-col gap-2">
                          {stopDetails?.previsoes.map((p, idx) => (
                            <li key={`${p.sgLin}-${p.numVeicGestor}-${idx}`}>
                              <button
                                type="button"
                                onClick={() => openLineByCodeOrSigla(null, p.sgLin)}
                                className="flex w-full items-center gap-3 rounded-xl border app-border app-surface p-2.5 text-left transition hover:border-emerald-500 cursor-pointer"
                              >
                                <span className="inline-flex min-w-[48px] shrink-0 items-center justify-center rounded-lg px-2 py-1.5 text-xs font-extrabold app-accent-bg">
                                  {p.sgLin}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-xs font-semibold">
                                      {p.apelidoLinha || `Linha ${p.sgLin}`}
                                    </span>
                                    {p.acessivel && (
                                      <Accessibility
                                        className="h-3.5 w-3.5 shrink-0 text-blue-500"
                                        aria-label="Acessível"
                                      />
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
                                      className={`inline-flex items-baseline gap-0.5 rounded-lg px-2 py-1 text-sm font-extrabold tabular-nums ${
                                        p.minutes <= 3
                                          ? 'bg-emerald-500 text-white'
                                          : 'app-accent-soft'
                                      }`}
                                    >
                                      {p.minutes === 0 ? 'Agora' : `${p.minutes} min`}
                                    </span>
                                  ) : (
                                    <span className="inline-flex rounded-lg app-subtle px-2 py-1 text-xs font-bold">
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

                    {/* Lines serving this stop */}
                    {stopDetails && stopDetails.linhas.length > 0 && (
                      <section>
                        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider app-text-muted">
                          Linhas nesta parada ({stopDetails.linhas.length})
                        </h3>
                        <ul className="flex flex-col gap-1.5">
                          {stopDetails.linhas.map((l) => (
                            <li key={l.codLinha}>
                              <button
                                type="button"
                                onClick={() =>
                                  openLineByCodeOrSigla(l.codLinha, l.numLinha)
                                }
                                className="flex w-full items-center gap-2.5 rounded-xl border app-border app-subtle px-2.5 py-2 text-left transition hover:border-emerald-500 cursor-pointer"
                              >
                                <span className="inline-flex min-w-[44px] shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-xs font-bold app-accent-soft">
                                  {l.numLinha}
                                </span>
                                <span className="truncate text-xs font-medium">
                                  {l.descricao}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                ) : (
                  /* Nearby Stops List */
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between px-0.5">
                      <h2 className="text-xs font-bold uppercase tracking-wider app-text-muted">
                        Paradas próximas ({nearbyStops.length})
                      </h2>
                      <span className="text-[11px] app-text-muted">Raio 1 km</span>
                    </div>
                    <p className="px-0.5 text-[11px] app-text-muted">
                      Toque em qualquer ponto do mapa para buscar paradas naquela região.
                    </p>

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
                      <div className="rounded-xl border app-border app-subtle p-4 text-center text-xs app-text-muted">
                        Nenhuma parada encontrada em 1 km deste ponto.
                      </div>
                    ) : (
                      <ul className="flex flex-col gap-1.5">
                        {nearbyStops.map((stop) => (
                          <li key={stop.cod}>
                            <button
                              type="button"
                              onClick={() => handleSelectStop(stop)}
                              className="flex w-full items-center gap-2.5 rounded-xl border app-border app-surface px-3 py-2.5 text-left transition hover:border-emerald-500 cursor-pointer"
                            >
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg app-accent-soft">
                                <MapPin className="h-4 w-4" aria-hidden="true" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold">
                                  {stop.nome}
                                </p>
                                <p className="text-[11px] app-text-muted">
                                  Parada #{stop.cod}
                                  {stop.siu ? ` · ${stop.siu}` : ''}
                                </p>
                              </div>
                              {stop.distanceMeters !== undefined && (
                                <span className="shrink-0 text-[11px] font-semibold app-text-muted tabular-nums">
                                  {formatDistance(stop.distanceMeters)}
                                </span>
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

          {/* LINHAS TAB */}
          <div
            role="tabpanel"
            aria-labelledby="tab-linhas"
            hidden={activeTab !== 'linhas'}
          >
            {activeTab === 'linhas' && (
              <div className="p-3">
                {selectedLine ? (
                  /* Line Detail View */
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
                        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border app-border app-subtle hover:opacity-85 cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex shrink-0 items-center rounded-lg px-2 py-0.5 text-xs font-extrabold app-accent-bg">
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
                        <h2 className="mt-1 text-xs font-bold leading-snug">
                          {selectedLine.nom}
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleLineFavorite(selectedLine)}
                        aria-label={
                          isLineFavorite(selectedLine.cod)
                            ? 'Remover linha dos favoritos'
                            : 'Favoritar linha'
                        }
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border app-border app-subtle transition hover:border-amber-400 cursor-pointer"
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

                    {/* Sub-tabs */}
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
                        className={`rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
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
                        className={`rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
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
                          {/* Active vehicles */}
                          <section>
                            <div className="mb-1.5 flex items-center justify-between">
                              <h3 className="text-xs font-bold uppercase tracking-wider app-text-muted">
                                Veículos em circulação
                              </h3>
                              {lineDetails?.horaConsulta && (
                                <span className="text-[11px] app-text-muted">
                                  {lineDetails.horaConsulta.split(' ')[1] ??
                                    lineDetails.horaConsulta}
                                </span>
                              )}
                            </div>

                            {visibleVehicles.length === 0 ? (
                              <div className="rounded-xl border app-border app-subtle p-3 text-center text-xs app-text-muted">
                                Nenhum ônibus desta linha localizado no GPS neste instante. Consulte a aba <strong>Horários</strong>.
                              </div>
                            ) : (
                              <ul className="flex flex-col gap-1.5">
                                {visibleVehicles.map((v) => {
                                  const itIdx = Math.max(
                                    0,
                                    (lineDetails?.codItinerarios ?? []).indexOf(
                                      v.codItinerario
                                    )
                                  );
                                  const dotColor =
                                    ROUTE_COLORS[itIdx % ROUTE_COLORS.length];
                                  return (
                                    <li key={`${v.numVeicGestor}-${v.codItinerario}`}>
                                      <button
                                        type="button"
                                        onClick={() => triggerFly(v.lat, v.lon, 16)}
                                        className="flex w-full items-center gap-2.5 rounded-xl border app-border app-surface px-3 py-2 text-left transition hover:border-emerald-500 cursor-pointer"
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
                                          <Accessibility className="h-4 w-4 text-blue-500" />
                                        )}
                                      </button>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </section>

                          {/* Line stops */}
                          {lineDetails && lineDetails.paradas.length > 0 && (
                            <section>
                              <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider app-text-muted">
                                Paradas da linha ({lineDetails.paradas.length})
                              </h3>
                              <ul className="flex flex-col gap-1.5">
                                {lineDetails.paradas.map((s) => (
                                  <li key={s.cod}>
                                    <button
                                      type="button"
                                      onClick={() => handleSelectStop(s)}
                                      className="flex w-full items-center gap-2.5 rounded-xl border app-border app-surface px-2.5 py-2 text-left transition hover:border-emerald-500 cursor-pointer"
                                    >
                                      <MapPin className="h-3.5 w-3.5 shrink-0 app-accent-text" />
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-xs font-medium">
                                          {s.nome}
                                        </p>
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
                      <div className="rounded-xl border app-border app-subtle p-4 text-center text-xs app-text-muted">
                        Quadro de horários não disponível no SIU Mobile para esta linha.
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3">
                        {/* Day type selector */}
                        <div className="flex flex-wrap gap-1.5">
                          {dayTypes.map((dt) => (
                            <button
                              key={dt}
                              type="button"
                              onClick={() => setSelectedDayType(dt)}
                              className={`rounded-full border px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                                selectedDayType === dt
                                  ? 'border-emerald-500 app-accent-bg'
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
                            <section key={origin} className="rounded-xl border app-border app-surface p-3">
                              <h3 className="mb-2 text-xs font-bold">{origin}</h3>
                              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
                                {times.map((time, idx) => {
                                  const isNext = idx === nextIdx;
                                  const mins = parseHHMM(time);
                                  const isPast =
                                    mins !== null && mins < currentBahiaMin;
                                  return (
                                    <span
                                      key={`${origin}-${time}-${idx}`}
                                      className={`rounded-lg py-1.5 text-center text-xs font-semibold tabular-nums ${
                                        isNext
                                          ? 'app-accent-bg shadow-sm'
                                          : isPast
                                            ? 'app-subtle app-text-muted opacity-60'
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
                  /* All Lines Directory */
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between px-0.5">
                      <h2 className="text-xs font-bold uppercase tracking-wider app-text-muted">
                        Linhas de Feira de Santana ({filteredLines.length})
                      </h2>
                    </div>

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
                      <ul className="flex flex-col gap-1.5">
                        {filteredLines.map((line) => (
                          <li key={line.cod}>
                            <button
                              type="button"
                              onClick={() => handleSelectLine(line)}
                              className="flex w-full items-center gap-2.5 rounded-xl border app-border app-surface px-2.5 py-2 text-left transition hover:border-emerald-500 cursor-pointer"
                            >
                              <span className="inline-flex min-w-[48px] shrink-0 items-center justify-center rounded-lg px-2 py-1 text-xs font-extrabold app-accent-soft">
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

          {/* FAVORITOS TAB */}
          <div
            role="tabpanel"
            aria-labelledby="tab-favoritos"
            hidden={activeTab !== 'favoritos'}
          >
            {activeTab === 'favoritos' && (
              <div className="p-3">
                {favorites.length === 0 ? (
                  <div className="rounded-2xl border app-border app-subtle p-6 text-center">
                    <Star className="mx-auto mb-2 h-6 w-6 app-text-muted" />
                    <p className="text-sm font-semibold">Nenhum favorito ainda</p>
                    <p className="mt-1 text-xs app-text-muted">
                      Toque na estrela em qualquer parada ou linha para acessar rápido aqui.
                    </p>
                  </div>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {favorites.map((fav) => (
                      <li
                        key={`${fav.type}-${fav.cod}`}
                        className="flex items-center gap-2 rounded-xl border app-border app-surface p-2"
                      >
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
                              handleSelectLine({
                                cod: fav.cod,
                                sgl: fav.sgl,
                                nom: fav.nom,
                              });
                            }
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                        >
                          {fav.type === 'stop' ? (
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg app-accent-soft">
                              <MapPin className="h-4 w-4" />
                            </span>
                          ) : (
                            <span className="inline-flex min-w-[46px] shrink-0 items-center justify-center rounded-lg px-2 py-1 text-xs font-extrabold app-accent-bg">
                              {fav.sgl}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold">
                              {fav.type === 'stop' ? fav.nome : fav.nom}
                            </p>
                            <p className="text-[11px] app-text-muted">
                              {fav.type === 'stop'
                                ? `Parada #${fav.cod}`
                                : `Linha ${fav.sgl}`}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            persistFavorites(
                              favorites.filter(
                                (f) => !(f.type === fav.type && f.cod === fav.cod)
                              )
                            )
                          }
                          aria-label="Remover favorito"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg app-text-muted transition hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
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
      </aside>
    </div>
  );
}
