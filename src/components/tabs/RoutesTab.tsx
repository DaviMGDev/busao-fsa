'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Bus,
  ChevronDown,
  ChevronRight,
  Clock,
  Crosshair,
  Footprints,
  Loader2,
  MapPin,
  Moon,
  Navigation,
  X,
} from 'lucide-react';
import {
  FSA_CENTER,
  FSA_LANDMARKS,
  ROUTE_COLORS,
  formatDistance,
  haversineMeters,
} from '@/lib/fsa-places';
import {
  formatLivePrevBadge,
  formatTransitName,
  normalizeSearch,
} from '@/lib/format-transit';
import {
  type FareId,
  formatBRL,
  getFareById,
  getVehicleImageSrc,
  getVehicleLabel,
  inferVehicleType,
} from '@/lib/fares';
import {
  OCCUPANCY_META,
  type OccupancyMap,
  getActiveOccupancy,
} from '@/lib/occupancy';
import type { GeocodedPlace, PlannedRoute, RouteLegBus } from '@/lib/types';
import FareBar from '../ui/FareBar';
import { ErrorBanner, ListSkeleton } from '../ui/Feedback';
import RoutePlate from '../ui/RoutePlate';

type PlaceField = 'origin' | 'destination';
type RouteSortMode = 'fastest' | 'least_walk' | 'direct';

interface SelectedPlace {
  lat: number;
  lon: number;
  label: string;
}

export interface RoutesTabProps {
  isDesktop?: boolean;
  onOpenMobilePicker?: (field: PlaceField) => void;
  originText: string;
  destText: string;
  onOriginTextChange: (v: string) => void;
  onDestTextChange: (v: string) => void;
  onClearOrigin: () => void;
  onClearDest: () => void;
  activePlaceField: PlaceField | null;
  onActivePlaceFieldChange: (f: PlaceField | null) => void;
  placeSuggestions: GeocodedPlace[];
  loadingSuggestions: boolean;
  onPickSuggestion: (field: PlaceField, place: GeocodedPlace) => void;
  onUseGpsForOrigin: () => void;
  onStartPickOnMap: (field: PlaceField) => void;
  onSwapEndpoints: () => void;
  onSelectPreset: (origin: SelectedPlace, dest: SelectedPlace) => void;
  planningRoute: boolean;
  routeError: string | null;
  plannedRoutes: PlannedRoute[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  onClearAll: () => void;
  onRetryRoute: () => void;
  onOpenLine: (codLinha: number | null, sgl: string) => void;
  departAt: string;
  onDepartAtChange: (val: string) => void;
  onInspectStop?: (stop: { cod: number; nome: string; lat: number; lon: number }) => void;
  fareId?: FareId;
  onFareChange?: (id: FareId) => void;
  occupancyReports?: OccupancyMap;
  onOpenSchedules?: (codLinha: number | null, sgl: string) => void;
  onTrackLine?: (codLinha: number | null, sgl: string) => void;
  onStartTrip?: (route: PlannedRoute) => void;
  locatingGps?: boolean;
  onBack?: () => void;
  referenceCenter?: { lat: number; lon: number };
  recentPlaces?: Array<{ label: string; lat: number; lon: number }>;
  onQuickDestination?: (place: { label: string; lat: number; lon: number }) => void;
}

function landmarkToPlace(id: string): SelectedPlace {
  const lm = FSA_LANDMARKS.find((item) => item.id === id) ?? FSA_LANDMARKS[0];
  return { lat: lm.lat, lon: lm.lon, label: lm.label };
}

const ROUTE_PRESETS: Array<{ label: string; o: SelectedPlace; d: SelectedPlace }> = [
  {
    label: 'Tomba → UEFS',
    o: landmarkToPlace('tomba'),
    d: landmarkToPlace('uefs'),
  },
  {
    label: 'Terminal Central → Boulevard',
    o: landmarkToPlace('terminal-central'),
    d: landmarkToPlace('boulevard'),
  },
  {
    label: 'Feiraguay → UEFS',
    o: landmarkToPlace('feiraguay'),
    d: landmarkToPlace('uefs'),
  },
];

const SORT_OPTIONS: Array<{ id: RouteSortMode; label: string }> = [
  { id: 'fastest', label: 'Mais rápida' },
  { id: 'least_walk', label: 'Menos caminhada' },
  { id: 'direct', label: 'Sem baldeação' },
];

export default function RoutesTab({
  isDesktop = true,
  onOpenMobilePicker,
  originText,
  destText,
  onOriginTextChange,
  onDestTextChange,
  onClearOrigin,
  onClearDest,
  activePlaceField,
  onActivePlaceFieldChange,
  placeSuggestions,
  loadingSuggestions,
  onPickSuggestion,
  onUseGpsForOrigin,
  onStartPickOnMap,
  onSwapEndpoints,
  onSelectPreset,
  planningRoute,
  routeError,
  plannedRoutes,
  selectedRouteId,
  onSelectRoute,
  onClearAll,
  onRetryRoute,
  onOpenLine,
  departAt,
  onDepartAtChange,
  onInspectStop,
  fareId = 'cartao',
  onFareChange,
  occupancyReports,
  onOpenSchedules,
  onTrackLine,
  onStartTrip,
  locatingGps = false,
  onBack,
  referenceCenter,
  recentPlaces = [],
  onQuickDestination,
}: RoutesTabProps) {
  const [sortMode, setSortMode] = useState<RouteSortMode>('fastest');
  const [expandedRouteId, setExpandedRouteId] = useState<string | null>(null);
  const [showMorningRoutes, setShowMorningRoutes] = useState(false);
  const firstRouteKey = plannedRoutes[0]?.id ?? '';

  // Start collapsed on mobile (fits 2–3 cards in half view) and expanded on desktop
  useEffect(() => {
    if (!firstRouteKey) {
      setExpandedRouteId(null);
      return;
    }
    setExpandedRouteId(isDesktop ? firstRouteKey : null);
  }, [firstRouteKey, isDesktop]);

  const handleInputKeyDown = (field: PlaceField, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      onActivePlaceFieldChange(null);
      (e.target as HTMLInputElement).blur();
    } else if (e.key === 'Enter' && placeSuggestions.length > 0) {
      e.preventDefault();
      onPickSuggestion(field, placeSuggestions[0]);
    }
  };

  const showMobileCompactHeader =
    !isDesktop && (plannedRoutes.length > 0 || planningRoute || Boolean(routeError));

  const { displayedRoutes, noDirectBusFound } = useMemo(() => {
    if (plannedRoutes.length === 0) {
      return { displayedRoutes: [] as PlannedRoute[], noDirectBusFound: false };
    }

    if (sortMode === 'least_walk') {
      const sorted = [...plannedRoutes].sort(
        (a, b) => a.totalWalkMeters - b.totalWalkMeters || a.totalMinutes - b.totalMinutes
      );
      return { displayedRoutes: sorted, noDirectBusFound: false };
    }

    if (sortMode === 'direct') {
      const directBusCount = plannedRoutes.filter(
        (r) => r.id !== 'walk-only' && r.transfers === 0 && r.legs.some((l) => l.type === 'bus')
      ).length;
      if (directBusCount === 0) {
        const prioritized = [...plannedRoutes].sort(
          (a, b) => a.transfers - b.transfers || a.totalMinutes - b.totalMinutes
        );
        return { displayedRoutes: prioritized, noDirectBusFound: true };
      }
      const filtered = plannedRoutes
        .filter((r) => r.transfers === 0 || r.id === 'walk-only')
        .sort((a, b) => a.totalMinutes - b.totalMinutes);
      return { displayedRoutes: filtered, noDirectBusFound: false };
    }

    // default: 'fastest' ("Chega 1º")
    const sorted = [...plannedRoutes].sort((a, b) => a.totalMinutes - b.totalMinutes);
    return { displayedRoutes: sorted, noDirectBusFound: false };
  }, [plannedRoutes, sortMode]);

  const fastestBusMin = useMemo(() => {
    const busDurations = plannedRoutes
      .filter((r) => r.id !== 'walk-only' && r.legs.some((l) => l.type === 'bus'))
      .map((r) => r.totalMinutes);
    return busDurations.length > 0 ? Math.min(...busDurations) : null;
  }, [plannedRoutes]);

  const handleSortTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') {
      return;
    }
    e.preventDefault();
    const lastIdx = SORT_OPTIONS.length - 1;
    const nextIdx =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? lastIdx
          : e.key === 'ArrowRight'
            ? (idx + 1) % SORT_OPTIONS.length
            : (idx - 1 + SORT_OPTIONS.length) % SORT_OPTIONS.length;
    setSortMode(SORT_OPTIONS[nextIdx].id);
    const parent = e.currentTarget.parentElement;
    const tabs = parent?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[nextIdx]?.focus();
  };

  const activeFieldValue =
    activePlaceField === 'origin'
      ? originText.trim()
      : activePlaceField === 'destination'
        ? destText.trim()
        : '';
  const showDesktopInputHint =
    isDesktop &&
    Boolean(activePlaceField) &&
    activeFieldValue.length > 0 &&
    !(activePlaceField === 'origin' && activeFieldValue === 'Minha localização');

  const activeFare = getFareById(fareId);

  const { activeNowRoutes, morningRoutes, hasNoBusesNow } = useMemo(() => {
    const active = displayedRoutes.filter((r) => !r.isMorningOnly);
    const morning = displayedRoutes.filter((r) => Boolean(r.isMorningOnly));
    const hasActiveBus = active.some(
      (r) => r.id !== 'walk-only' && r.legs.some((l) => l.type === 'bus')
    );
    return {
      activeNowRoutes: active,
      morningRoutes: morning,
      hasNoBusesNow: !departAt && !hasActiveBus && morning.length > 0,
    };
  }, [displayedRoutes, departAt]);

  const formatWaitHint = (minutes: number): string => {
    if (minutes <= 0) return 'saindo agora';
    if (minutes < 60) return `em ${minutes} min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `em ${h}h${String(m).padStart(2, '0')}` : `em ${h}h`;
  };

  const renderRouteCard = (route: PlannedRoute) => {
    const isSelected = route.id === selectedRouteId;
    const isExpanded = route.id === expandedRouteId;
    const firstBus = route.legs.find((l): l is RouteLegBus => l.type === 'bus');
    const isWalkOnly = route.id === 'walk-only' || !firstBus;
    const isFasterOnFoot =
      isWalkOnly && fastestBusMin !== null && route.totalMinutes < fastestBusMin;
    const walkSavingsMin = isFasterOnFoot ? fastestBusMin - route.totalMinutes : 0;

    const busBadgeLabel = firstBus
      ? firstBus.liveWaitMinutes !== null && firstBus.liveWaitMinutes !== undefined
        ? firstBus.liveWaitMinutes === 0
          ? 'Ônibus no ponto agora'
          : `Ônibus no ponto em ${firstBus.liveWaitMinutes} min`
        : firstBus.livePrevText
          ? `Ônibus: ${formatLivePrevBadge(firstBus.livePrevText)}`
          : firstBus.nextDepartureTime
            ? route.minutesUntilDeparture && route.minutesUntilDeparture > 0
              ? `Sai às ${firstBus.nextDepartureTime} (${formatWaitHint(route.minutesUntilDeparture)})`
              : `Próx. saída ${firstBus.nextDepartureTime}`
            : null
      : null;
    const isLiveBadge = Boolean(firstBus && firstBus.departureSource === 'live');

    const vehicleKind = firstBus ? inferVehicleType(firstBus.sgl, firstBus.nom) : null;
    const activeOcc =
      firstBus && occupancyReports
        ? getActiveOccupancy(occupancyReports, firstBus.sgl)
        : null;
    const occMeta = activeOcc ? OCCUPANCY_META[activeOcc.level] : null;

    return (
      <div
        key={route.id}
        className={`rounded-xl border transition-colors duration-150 ${
          isSelected
            ? 'border-[var(--accent)] app-card shadow-xs'
            : 'app-border app-card opacity-95 hover:opacity-100'
        }`}
      >
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => {
            onSelectRoute(route.id);
            setExpandedRouteId((prev) => (prev === route.id ? null : route.id));
          }}
          className="flex w-full flex-col gap-1.5 p-2.5 text-left md:gap-2 md:p-3 cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-signage text-lg font-semibold leading-none">
                  {route.totalMinutes} min
                </span>
                <span
                  className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                    isWalkOnly
                      ? isFasterOnFoot
                        ? 'app-badge-direct'
                        : 'app-walk-pill'
                      : route.transfers === 0
                        ? 'app-badge-direct'
                        : 'app-badge-transfer'
                  }`}
                >
                  {isWalkOnly
                    ? isFasterOnFoot
                      ? 'Mais rápido a pé'
                      : 'A pé'
                    : route.transfers === 0
                      ? 'Sem baldeação'
                      : '1 baldeação'}
                </span>
                {occMeta && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-none ${occMeta.badgeClass}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${occMeta.dotClass}`}
                      aria-hidden="true"
                    />
                    {occMeta.shortLabel}
                  </span>
                )}
              </div>

              {(route.estimatedDepartureTime || busBadgeLabel || walkSavingsMin > 0) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {route.estimatedDepartureTime && route.estimatedArrivalTime && (
                    <span className="font-signage text-xs app-text-secondary">
                      {route.estimatedDepartureTime} → {route.estimatedArrivalTime}
                    </span>
                  )}
                  {walkSavingsMin > 0 ? (
                    <span className="font-signage rounded-md px-2 py-0.5 text-[11px] font-medium app-badge-direct">
                      Economiza {walkSavingsMin} min vs ônibus
                    </span>
                  ) : (
                    busBadgeLabel && (
                      <span
                        className={`font-signage rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          isLiveBadge ? 'app-badge-direct' : 'app-badge-warn'
                        }`}
                      >
                        {busBadgeLabel}
                      </span>
                    )
                  )}
                </div>
              )}

              {!isWalkOnly && firstBus?.nom && (
                <p className="truncate text-[11px] app-text-muted">
                  <span className="font-semibold app-text-secondary">{firstBus.sgl}</span>{' '}
                  {formatTransitName(firstBus.nom)}
                </p>
              )}
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1">
              {!isWalkOnly && vehicleKind && (
                <div className="bus-render-frame overflow-hidden rounded-lg p-1">
                  <img
                    src={getVehicleImageSrc(vehicleKind)}
                    alt={getVehicleLabel(vehicleKind)}
                    className="bus-render-img h-7 w-12"
                  />
                </div>
              )}
              <span className="font-signage flex items-center gap-1 text-xs app-text-muted">
                <Footprints className="h-3.5 w-3.5" strokeWidth={1.75} />
                {formatDistance(route.totalWalkMeters)}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                let busIdx = 0;
                return route.legs.map((leg, i) => {
                  const color =
                    leg.type === 'bus'
                      ? ROUTE_COLORS[busIdx++ % ROUTE_COLORS.length]
                      : undefined;
                  return (
                    <span key={i} className="inline-flex items-center gap-1.5">
                      {i > 0 && (
                        <ArrowRight
                          className="h-3 w-3 app-text-muted"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      )}
                      {leg.type === 'walk' ? (
                        <span className="font-signage inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium app-walk-pill">
                          <Footprints className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {leg.durationMinutes} min
                        </span>
                      ) : (
                        <RoutePlate
                          sigla={leg.sgl}
                          variant="colored"
                          color={color}
                          icon={<Bus className="h-3.5 w-3.5" strokeWidth={1.75} />}
                        />
                      )}
                    </span>
                  );
                });
              })()}
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 app-text-muted transition-transform duration-150 ${
                isExpanded ? 'rotate-180' : ''
              }`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </div>
        </button>

        {isExpanded && (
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
                        <div className="flex flex-col items-center">
                          {leg.type === 'walk' ? (
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md app-walk-pill">
                              <Footprints className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </span>
                          ) : (
                            <span
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white"
                              style={{ backgroundColor: busColor }}
                            >
                              <Bus className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </span>
                          )}
                          {!isLast &&
                            (leg.type === 'walk' ? (
                              <span className="my-1 min-h-6 w-0 flex-1 border-l-2 border-dotted border-[var(--border-strong)]" />
                            ) : (
                              <span
                                className="my-1 min-h-8 w-1 flex-1 rounded-full"
                                style={{ backgroundColor: busColor }}
                              />
                            ))}
                        </div>

                        <div className={`min-w-0 flex-1 ${isLast ? 'pb-0.5' : 'pb-3'}`}>
                          {leg.type === 'walk' ? (
                            <>
                              <p className="text-xs font-medium">
                                Caminhe{' '}
                                <span className="font-signage">
                                  {formatDistance(leg.distanceMeters)}
                                </span>{' '}
                                <span className="font-signage app-text-muted">
                                  ({leg.durationMinutes} min)
                                </span>
                              </p>
                              <p className="truncate text-xs app-text-muted">
                                Até {formatTransitName(leg.toLabel)}
                              </p>
                            </>
                          ) : (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => onOpenLine(leg.codLinha, leg.sgl)}
                                  title={`Ver linha ${leg.sgl} ao vivo`}
                                  className="transition-opacity duration-150 hover:opacity-85 cursor-pointer"
                                >
                                  <RoutePlate
                                    sigla={leg.sgl}
                                    variant="colored"
                                    color={busColor}
                                  />
                                </button>
                                <span className="font-signage text-xs font-medium">
                                  ~{leg.estimatedMinutes} min · {leg.stopCount} paradas
                                </span>
                              </div>
                              {leg.nom && (
                                <p className="mt-1 truncate text-xs font-medium app-text-secondary">
                                  {formatTransitName(leg.nom)}
                                </p>
                              )}
                              {leg.transferWaitMinutes && leg !== firstBus && (
                                <p className="mt-0.5 text-[11px] font-medium text-[var(--amber)]">
                                  Espera segura ~{leg.transferWaitMinutes} min{' '}
                                  {leg.transferWaitSource === 'live'
                                    ? '(previsão ao vivo)'
                                    : leg.transferWaitSource === 'schedule'
                                      ? '(tabela + margem)'
                                      : '(margem estimada)'}
                                </p>
                              )}
                              <p className="mt-1 truncate text-xs app-text-muted">
                                Embarque:{' '}
                                {onInspectStop ? (
                                  <button
                                    type="button"
                                    onClick={() => onInspectStop(leg.boardStop)}
                                    className="font-medium app-accent-text hover:underline cursor-pointer"
                                  >
                                    {formatTransitName(leg.boardStop.nome)}
                                  </button>
                                ) : (
                                  formatTransitName(leg.boardStop.nome)
                                )}
                              </p>
                              <p className="truncate text-xs app-text-muted">
                                Desembarque: {formatTransitName(leg.alightStop.nome)}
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

            {!isWalkOnly && firstBus && (
              <div className="mt-2.5 flex flex-col gap-2 border-t app-border pt-2.5">
                {(onOpenSchedules || onStartTrip || onTrackLine) && (
                  <div className="flex items-center gap-2">
                    {onOpenSchedules && (
                      <button
                        type="button"
                        onClick={() => onOpenSchedules(firstBus.codLinha, firstBus.sgl)}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border app-border app-subtle px-3 text-xs font-medium transition-colors duration-150 app-hover cursor-pointer"
                      >
                        <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Horários
                      </button>
                    )}
                    {(onStartTrip || onTrackLine) && (
                      <button
                        type="button"
                        onClick={() =>
                          onStartTrip
                            ? onStartTrip(route)
                            : onTrackLine?.(firstBus.codLinha, firstBus.sgl)
                        }
                        className="inline-flex min-h-[40px] flex-[1.6] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold app-accent-bg transition-opacity duration-150 hover:opacity-95 cursor-pointer"
                      >
                        <Navigation className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Iniciar viagem
                      </button>
                    )}
                  </div>
                )}
                {onFareChange ? (
                  <div className="flex items-center justify-start pt-0.5">
                    <FareBar fareId={fareId} onFareChange={onFareChange} mode="cycle" />
                  </div>
                ) : (
                  <p className="px-1.5 text-[11px] app-text-muted">
                    Tarifa unitária (ref.):{' '}
                    <span className="font-medium app-text-secondary">
                      {activeFare.shortLabel}
                    </span>{' '}
                    <span className="font-signage font-semibold text-[var(--text-primary)]">
                      {formatBRL(activeFare.value)}
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3">
      {/* Mobile Compact Route Header when results are displayed (external boxed Back button!) */}
      {showMobileCompactHeader ? (
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Voltar"
              className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-card app-text-primary shadow-xs transition-colors duration-150 app-hover cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenMobilePicker?.('destination')}
            className="flex h-10 min-h-[40px] min-w-0 flex-1 items-center gap-1.5 rounded-xl border app-border app-subtle px-3 text-left transition-colors duration-150 app-hover cursor-pointer"
            aria-label="Editar origem ou destino da rota"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" aria-hidden="true" />
            <span className="truncate text-xs font-medium">{originText || 'Origem'}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 app-text-muted" strokeWidth={1.75} />
            <span className="truncate text-xs font-medium">{destText || 'Destino'}</span>
          </button>
          <button
            type="button"
            onClick={onSwapEndpoints}
            aria-label="Inverter origem e destino"
            className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-card app-text-secondary transition-colors duration-150 app-hover cursor-pointer"
          >
            <ArrowUpDown className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      ) : !isDesktop ? (
        <div className="flex items-start gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Voltar"
              className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-card app-text-primary shadow-xs transition-colors duration-150 app-hover cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
          <div className="relative min-w-0 flex-1 rounded-xl border app-border app-subtle p-2">
            <div className="flex flex-col gap-2 pr-12">
              <button
                type="button"
                onClick={() => onOpenMobilePicker?.('origin')}
                className="flex h-11 items-center gap-2.5 rounded-xl border app-border app-card px-3 text-left text-sm transition-colors duration-150 hover:border-[var(--accent)] cursor-pointer"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent)]" aria-hidden="true" />
                <span className={`truncate ${originText ? 'font-medium' : 'app-text-muted'}`}>
                  {originText || 'Origem'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onOpenMobilePicker?.('destination')}
                className="flex h-11 items-center gap-2.5 rounded-xl border app-border app-card px-3 text-left text-sm transition-colors duration-150 hover:border-[var(--accent)] cursor-pointer"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--amber)]" aria-hidden="true" />
                <span className={`truncate ${destText ? 'font-medium' : 'app-text-muted'}`}>
                  {destText || 'Para onde ir?'}
                </span>
              </button>
            </div>
            <button
              type="button"
              onClick={onSwapEndpoints}
              aria-label="Inverter origem e destino"
              className="absolute right-2 top-1/2 flex h-10 w-10 min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-xl border app-border app-card app-text-secondary transition-colors duration-150 app-hover cursor-pointer"
            >
              <ArrowUpDown className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      ) : (
        /* Desktop Inline Planner Inputs Card */
        <div className="relative rounded-xl border app-border app-subtle p-2">
          <div className="flex flex-col gap-2 pr-12">
            {/* Origin */}
            <div className="relative flex items-center gap-2 rounded-xl border app-border app-card px-2.5 transition-colors duration-150 focus-within:border-[var(--accent)]">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={originText}
                onChange={(e) => onOriginTextChange(e.target.value)}
                onFocus={() => onActivePlaceFieldChange('origin')}
                onBlur={() => setTimeout(() => onActivePlaceFieldChange(null), 180)}
                onKeyDown={(e) => handleInputKeyDown('origin', e)}
                placeholder="Origem"
                aria-label="Endereço ou local de origem"
                className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--text-muted)]"
              />
              {originText && (
                <button
                  type="button"
                  onClick={onClearOrigin}
                  aria-label="Limpar origem"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl app-text-muted transition-colors duration-150 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              )}
              <button
                type="button"
                onClick={onUseGpsForOrigin}
                disabled={locatingGps}
                aria-busy={locatingGps}
                title={locatingGps ? 'Obtendo localização…' : 'Usar meu GPS como origem'}
                aria-label={locatingGps ? 'Obtendo sua localização GPS' : 'Usar meu GPS como origem'}
                className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-all duration-150 cursor-pointer ${
                  locatingGps
                    ? 'app-accent-soft ring-2 ring-[var(--accent)]/35'
                    : 'app-text-secondary app-hover hover:text-[var(--text-primary)]'
                }`}
              >
                {locatingGps ? (
                  <>
                    <span
                      className="bus-marker-pulse pointer-events-none absolute inset-0 rounded-xl bg-[var(--accent)] opacity-20"
                      aria-hidden="true"
                    />
                    <Loader2 className="relative h-4 w-4 animate-spin app-accent-text" strokeWidth={2} />
                  </>
                ) : (
                  <Crosshair className="h-4 w-4" strokeWidth={1.75} />
                )}
              </button>
              <button
                type="button"
                onClick={() => onStartPickOnMap('origin')}
                title="Escolher origem no mapa"
                aria-label="Escolher origem no mapa"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
              >
                <MapPin className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Destination */}
            <div className="relative flex items-center gap-2 rounded-xl border app-border app-card px-2.5 transition-colors duration-150 focus-within:border-[var(--accent)]">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--amber)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={destText}
                onChange={(e) => onDestTextChange(e.target.value)}
                onFocus={() => onActivePlaceFieldChange('destination')}
                onBlur={() => setTimeout(() => onActivePlaceFieldChange(null), 180)}
                onKeyDown={(e) => handleInputKeyDown('destination', e)}
                placeholder="Destino"
                aria-label="Endereço ou local de destino"
                className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--text-muted)]"
              />
              {destText && (
                <button
                  type="button"
                  onClick={onClearDest}
                  aria-label="Limpar destino"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl app-text-muted transition-colors duration-150 hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              )}
              <button
                type="button"
                onClick={() => onStartPickOnMap('destination')}
                title="Escolher destino no mapa"
                aria-label="Escolher destino no mapa"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
              >
                <MapPin className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* Swap Button */}
          <button
            type="button"
            onClick={onSwapEndpoints}
            aria-label="Inverter origem e destino"
            title="Inverter origem e destino"
            className="absolute right-2 top-1/2 flex h-10 w-10 min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-xl border app-border app-card app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowUpDown className="h-4 w-4" strokeWidth={1.75} />
          </button>

          {/* Subtle hint when user typed in desktop input without picking */}
          {showDesktopInputHint && (
            <p className="mt-1.5 px-1 text-[11px] app-text-muted">
              Escolha um local da lista abaixo ou no mapa
            </p>
          )}

          {/* Suggestions Dropdown */}
          {activePlaceField && (
            <div className="mt-2 max-h-52 overflow-y-auto rounded-xl border app-border app-card p-1 custom-scroll">
              {loadingSuggestions ? (
                <div className="flex items-center justify-center gap-2 py-3 text-xs app-text-muted">
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  Buscando locais em Feira de Santana
                </div>
              ) : placeSuggestions.length === 0 ? (
                <p className="px-3 py-2 text-xs app-text-muted">
                  Nenhum local encontrado. Tente outro nome ou escolha no mapa
                </p>
              ) : (
                placeSuggestions.map((place) => (
                  <button
                    key={place.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onPickSuggestion(activePlaceField, place)}
                    className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left transition-colors duration-150 app-hover cursor-pointer"
                  >
                    <MapPin
                      className={`h-4 w-4 shrink-0 ${
                        place.source === 'landmark' ? 'app-accent-text' : 'app-text-muted'
                      }`}
                      strokeWidth={1.75}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium">{place.label}</p>
                      <p className="truncate text-xs app-text-muted">{place.subtitle}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Sort Bar — ALL 3 options ALWAYS visible, zero horizontal hiding */}
      {plannedRoutes.length > 0 && (
        <div
          role="tablist"
          aria-label="Ordenar opções de rota"
          className="grid grid-cols-3 gap-1 rounded-xl border app-border app-subtle p-1"
        >
          {SORT_OPTIONS.map((opt, idx) => {
            const active = sortMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                onClick={() => setSortMode(opt.id)}
                onKeyDown={(e) => handleSortTabKeyDown(e, idx)}
                className={`flex min-h-[36px] items-center justify-center rounded-lg px-1.5 text-center text-[11px] font-medium leading-tight transition-colors duration-150 sm:text-xs cursor-pointer ${
                  active
                    ? 'app-card text-[var(--accent)] shadow-xs font-semibold'
                    : 'app-text-secondary hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Departure Time + Count + Limpar on ONE clean visible row (no overflow!) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onDepartAtChange('')}
            aria-pressed={!departAt}
            className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
              !departAt
                ? 'border-transparent app-accent-bg'
                : 'app-border app-subtle app-text-secondary app-hover'
            }`}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            Agora
          </button>
          <label
            className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
              departAt
                ? 'border-[var(--accent)] app-accent-soft'
                : 'app-border app-subtle app-text-secondary app-hover'
            }`}
          >
            <span>Às</span>
            <input
              type="time"
              value={departAt}
              onChange={(e) => onDepartAtChange(e.target.value)}
              aria-label="Horário de saída"
              className="font-signage w-[60px] bg-transparent text-xs outline-none"
            />
          </label>
        </div>

        {(plannedRoutes.length > 0 || originText || destText) && (
          <div className="flex items-center gap-2 text-xs">
            {plannedRoutes.length > 0 && (
              <span className="font-signage app-text-muted">
                {displayedRoutes.length} {displayedRoutes.length === 1 ? 'opção' : 'opções'}
              </span>
            )}
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex min-h-[34px] items-center rounded-xl border app-border app-subtle px-2.5 font-medium app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
            >
              Limpar
            </button>
          </div>
        )}
      </div>

      {/* Empty State — 1-Tap Quick Destinations (consistent with Mobile "Uber de ônibus") */}
      {!planningRoute && plannedRoutes.length === 0 && !routeError && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-0.5">
            <p className="text-xs font-semibold leading-tight">Ir direto para</p>
            <span className="text-[11px] app-text-muted">Toque para traçar rota</span>
          </div>
          {onQuickDestination ? (
            <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
              {(() => {
                const center = referenceCenter ?? { lat: FSA_CENTER[0], lon: FSA_CENTER[1] };
                const quickIds = [
                  'uefs',
                  'boulevard',
                  'terminal-central',
                  'terminal-norte',
                  'rodoviaria',
                  'feiraguay',
                ];
                const items: Array<{
                  key: string;
                  label: string;
                  lat: number;
                  lon: number;
                  isRecent: boolean;
                  dist: number;
                }> = [];
                const seen = new Set<string>();
                for (const r of recentPlaces.slice(0, 2)) {
                  const norm = normalizeSearch(r.label);
                  if (seen.has(norm)) continue;
                  seen.add(norm);
                  items.push({
                    key: `recent-${r.label}`,
                    label: r.label,
                    lat: r.lat,
                    lon: r.lon,
                    isRecent: true,
                    dist: haversineMeters(center.lat, center.lon, r.lat, r.lon),
                  });
                }
                for (const id of quickIds) {
                  const lm = FSA_LANDMARKS.find((item) => item.id === id);
                  if (!lm) continue;
                  const norm = normalizeSearch(lm.label);
                  if (seen.has(norm)) continue;
                  seen.add(norm);
                  items.push({
                    key: `lm-${lm.id}`,
                    label: lm.label,
                    lat: lm.lat,
                    lon: lm.lon,
                    isRecent: false,
                    dist: haversineMeters(center.lat, center.lon, lm.lat, lm.lon),
                  });
                }
                return items.slice(0, 6).map((item) => (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() =>
                        onQuickDestination({
                          label: item.label,
                          lat: item.lat,
                          lon: item.lon,
                        })
                      }
                      className="flex min-h-[42px] w-full items-center gap-2.5 px-3 py-2 text-left transition-colors duration-150 app-hover cursor-pointer"
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          item.isRecent ? 'app-subtle app-text-secondary' : 'app-amber-soft'
                        }`}
                        aria-hidden="true"
                      >
                        {item.isRecent ? (
                          <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                        ) : (
                          <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium leading-snug">{item.label}</p>
                        <p className="text-[11px] app-text-muted">
                          {item.isRecent ? 'Destino recente' : 'Feira de Santana'}
                        </p>
                      </div>
                      <span className="font-signage shrink-0 text-xs font-medium app-text-secondary">
                        {formatDistance(item.dist)}
                      </span>
                      <ChevronRight
                        className="h-4 w-4 shrink-0 app-text-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                ));
              })()}
            </ul>
          ) : (
            <div className="flex flex-wrap gap-2">
              {ROUTE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onSelectPreset(preset.o, preset.d)}
                  className="min-h-[36px] rounded-xl border app-border app-card px-3 py-1.5 text-xs font-medium transition-colors duration-150 hover:border-[var(--accent)] cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}
          <p className="px-0.5 text-xs app-text-muted">
            Rotas calculadas a partir das paradas oficiais de Feira de Santana. Tempos a bordo são
            estimados.
          </p>
        </div>
      )}

      {planningRoute && <ListSkeleton rows={3} />}

      {routeError && <ErrorBanner message={routeError} onRetry={onRetryRoute} />}

      {/* Route Options */}
      {plannedRoutes.length > 0 && (
        <div className="flex flex-col gap-2 md:gap-2.5">
          {noDirectBusFound && (
            <p className="rounded-lg border app-border app-amber-soft px-2.5 py-1.5 text-xs">
              Sem linha direta neste trecho — exibindo opções com baldeação.
            </p>
          )}

          {hasNoBusesNow && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--amber)] app-amber-soft p-3 text-xs">
              <Moon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Sem ônibus circulando agora</p>
                <p className="mt-0.5 opacity-90">
                  As linhas deste trecho só voltam a rodar mais tarde. Você pode ir a pé (se disponível), escolher um horário em <strong>Às</strong> ou ver as primeiras saídas abaixo.
                </p>
              </div>
            </div>
          )}

          {activeNowRoutes.map((route) => renderRouteCard(route))}

          {morningRoutes.length > 0 && (
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                aria-expanded={showMorningRoutes}
                onClick={() => setShowMorningRoutes((v) => !v)}
                className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border app-border app-subtle px-3 text-left text-xs font-medium app-text-secondary transition-colors duration-150 app-hover cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Moon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  Próximas saídas pela manhã ({morningRoutes.length})
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 transition-transform duration-150 ${showMorningRoutes ? 'rotate-180' : ''}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
              {showMorningRoutes && morningRoutes.map((route) => renderRouteCard(route))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
