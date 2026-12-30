'use client';

import {
  ArrowRight,
  ArrowUpDown,
  Bus,
  Clock,
  Crosshair,
  Footprints,
  Loader2,
  MapPin,
  X,
} from 'lucide-react';
import { FSA_LANDMARKS, ROUTE_COLORS, formatDistance } from '@/lib/fsa-places';
import { formatLivePrevBadge, formatTransitName } from '@/lib/format-transit';
import type { GeocodedPlace, PlannedRoute, RouteLegBus } from '@/lib/types';
import { ErrorBanner, ListSkeleton } from '../ui/Feedback';
import RoutePlate from '../ui/RoutePlate';

type PlaceField = 'origin' | 'destination';

interface SelectedPlace {
  lat: number;
  lon: number;
  label: string;
}

interface RoutesTabProps {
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
    label: 'Term. Central → Boulevard',
    o: landmarkToPlace('terminal-central'),
    d: landmarkToPlace('boulevard'),
  },
  {
    label: 'Feiraguay → UEFS',
    o: landmarkToPlace('feiraguay'),
    d: landmarkToPlace('uefs'),
  },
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
}: RoutesTabProps) {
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

  return (
    <div className="flex flex-col gap-4 p-3">
      {/* Mobile Compact Route Header when results are displayed */}
      {showMobileCompactHeader ? (
        <div className="flex items-center gap-2 rounded-xl border app-border app-subtle p-1.5">
          <button
            type="button"
            onClick={() => onOpenMobilePicker?.('destination')}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors duration-150 app-hover cursor-pointer"
            aria-label="Editar origem ou destino da rota"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" aria-hidden="true" />
            <span className="truncate text-xs font-medium">
              {originText || 'Origem'}
            </span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 app-text-muted" strokeWidth={1.5} />
            <span className="truncate text-xs font-medium">
              {destText || 'Destino'}
            </span>
          </button>
          <button
            type="button"
            onClick={onSwapEndpoints}
            aria-label="Inverter origem e destino"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border app-border app-card app-text-secondary transition-colors duration-150 app-hover cursor-pointer"
          >
            <ArrowUpDown className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      ) : !isDesktop ? (
        <div className="relative rounded-xl app-subtle p-2">
          <div className="flex flex-col gap-2 pr-11">
            <button
              type="button"
              onClick={() => onOpenMobilePicker?.('origin')}
              className="flex h-11 items-center gap-2 rounded-lg border app-border app-card px-3 text-left text-sm cursor-pointer"
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent)]" aria-hidden="true" />
              <span className={`truncate ${originText ? '' : 'app-text-muted'}`}>
                {originText || 'Origem'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenMobilePicker?.('destination')}
              className="flex h-11 items-center gap-2 rounded-lg border app-border app-card px-3 text-left text-sm cursor-pointer"
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600" aria-hidden="true" />
              <span className={`truncate ${destText ? '' : 'app-text-muted'}`}>
                {destText || 'Para onde?'}
              </span>
            </button>
          </div>
          <button
            type="button"
            onClick={onSwapEndpoints}
            aria-label="Inverter origem e destino"
            className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg border app-border app-card app-text-secondary cursor-pointer"
          >
            <ArrowUpDown className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      ) : (
        /* Desktop Inline Planner Inputs Card */
        <div className="relative rounded-xl app-subtle p-2">
        <div className="flex flex-col gap-2 pr-11">
          {/* Origin */}
          <div className="relative flex items-center gap-2 rounded-lg border app-border app-card px-2.5 transition-colors duration-150 focus-within:border-[var(--accent)]">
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
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md app-text-muted transition-colors duration-150 hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            )}
            <button
              type="button"
              onClick={onUseGpsForOrigin}
              title="Usar meu GPS como origem"
              aria-label="Usar meu GPS como origem"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Crosshair className="h-4 w-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => onStartPickOnMap('origin')}
              title="Escolher origem no mapa"
              aria-label="Escolher origem no mapa"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
            >
              <MapPin className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>

          {/* Destination */}
          <div className="relative flex items-center gap-2 rounded-lg border app-border app-card px-2.5 transition-colors duration-150 focus-within:border-[var(--accent)]">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600"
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
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md app-text-muted transition-colors duration-150 hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            )}
            <button
              type="button"
              onClick={() => onStartPickOnMap('destination')}
              title="Escolher destino no mapa"
              aria-label="Escolher destino no mapa"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
            >
              <MapPin className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Swap Button */}
        <button
          type="button"
          onClick={onSwapEndpoints}
          aria-label="Inverter origem e destino"
          title="Inverter origem e destino"
          className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg border app-border app-card app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowUpDown className="h-4 w-4" strokeWidth={1.5} />
        </button>

        {/* Suggestions Dropdown */}
        {activePlaceField && (
          <div className="mt-2 max-h-52 overflow-y-auto rounded-lg border app-border app-card p-1 custom-scroll">
            {loadingSuggestions ? (
              <div className="flex items-center justify-center gap-2 py-3 text-xs app-text-muted">
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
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
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left transition-colors duration-150 app-hover cursor-pointer"
                >
                  <MapPin
                    className={`h-4 w-4 shrink-0 ${
                      place.source === 'landmark' ? 'app-accent-text' : 'app-text-muted'
                    }`}
                    strokeWidth={1.5}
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

      {/* Departure Time Selector (Sair agora / Sair às HH:MM) */}
      <div className="flex items-center gap-2">
        <Clock className="h-4 w-4 shrink-0 app-text-muted" strokeWidth={1.5} aria-hidden="true" />
        <button
          type="button"
          onClick={() => onDepartAtChange('')}
          aria-pressed={!departAt}
          className={`min-h-[32px] rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
            !departAt
              ? 'border-transparent app-accent-bg'
              : 'app-border app-subtle app-text-secondary app-hover'
          }`}
        >
          Sair agora
        </button>
        <label
          className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
            departAt
              ? 'border-[var(--accent)] app-accent-soft'
              : 'app-border app-subtle app-text-secondary app-hover'
          }`}
        >
          <span>Sair às</span>
          <input
            type="time"
            value={departAt}
            onChange={(e) => onDepartAtChange(e.target.value)}
            aria-label="Horário de saída"
            className="font-signage w-[64px] bg-transparent text-xs outline-none"
          />
        </label>
      </div>

      {/* Empty State Presets */}
      {!planningRoute && plannedRoutes.length === 0 && !routeError && (
        <div className="flex flex-col gap-2">
          <p className="px-0.5 text-xs font-medium app-text-muted">Sugestões rápidas</p>
          <div className="flex flex-wrap gap-2">
            {ROUTE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onSelectPreset(preset.o, preset.d)}
                className="min-h-[36px] rounded-lg border app-border app-card px-3 py-1.5 text-xs font-medium transition-colors duration-150 hover:border-[var(--accent)] cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <p className="px-0.5 text-xs app-text-muted">
            Rotas calculadas a partir das paradas oficiais de Feira de Santana. Tempos a bordo são estimados
          </p>
        </div>
      )}

      {planningRoute && <ListSkeleton rows={3} />}

      {routeError && <ErrorBanner message={routeError} onRetry={onRetryRoute} />}

      {/* Route Options */}
      {plannedRoutes.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-0.5">
            <h3 className="text-xs font-medium app-text-muted">
              Melhores opções ({plannedRoutes.length})
            </h3>
            <button
              type="button"
              onClick={onClearAll}
              className="text-xs font-medium app-accent-text hover:underline cursor-pointer"
            >
              Limpar
            </button>
          </div>

          {(() => {
            const busDurations = plannedRoutes
              .filter((r) => r.id !== 'walk-only' && r.legs.some((l) => l.type === 'bus'))
              .map((r) => r.totalMinutes);
            const fastestBusMin = busDurations.length > 0 ? Math.min(...busDurations) : null;

            return plannedRoutes.map((route) => {
            const isSelected = route.id === selectedRouteId;
            const firstBus = route.legs.find((l): l is RouteLegBus => l.type === 'bus');
            const isWalkOnly = route.id === 'walk-only' || !firstBus;
            const isFasterOnFoot =
              isWalkOnly && fastestBusMin !== null && route.totalMinutes < fastestBusMin;
            const walkSavingsMin = isFasterOnFoot ? fastestBusMin - route.totalMinutes : 0;
            const busBadgeLabel = firstBus
              ? firstBus.liveWaitMinutes !== null && firstBus.liveWaitMinutes !== undefined
                ? firstBus.liveWaitMinutes === 0
                  ? 'Passando agora'
                  : `Passa em ${firstBus.liveWaitMinutes} min`
                : firstBus.livePrevText
                  ? formatLivePrevBadge(firstBus.livePrevText)
                  : firstBus.nextDepartureTime
                    ? `Próx. saída ${firstBus.nextDepartureTime}`
                    : null
              : null;
            const isLiveBadge = Boolean(firstBus && firstBus.departureSource === 'live');
            return (
              <div
                key={route.id}
                className={`rounded-xl border transition-colors duration-150 ${
                  isSelected
                    ? 'border-[var(--accent)] app-card'
                    : 'app-border app-card opacity-90 hover:opacity-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectRoute(route.id)}
                  className="flex w-full flex-col gap-2 p-3 text-left cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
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
                            ? 'Direta'
                            : '1 baldeação'}
                      </span>
                    </div>
                    <span className="font-signage flex items-center gap-1 text-xs app-text-muted">
                      <Footprints className="h-4 w-4" strokeWidth={1.5} />
                      {formatDistance(route.totalWalkMeters)}
                    </span>
                  </div>

                  {/* Estimated time range + immediate next bus departure or walk savings */}
                  {(route.estimatedDepartureTime || busBadgeLabel || walkSavingsMin > 0) && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {route.estimatedDepartureTime && route.estimatedArrivalTime ? (
                        <span className="font-signage text-xs app-text-secondary">
                          {route.estimatedDepartureTime} → {route.estimatedArrivalTime}
                        </span>
                      ) : (
                        <span />
                      )}
                      {walkSavingsMin > 0 ? (
                        <span className="font-signage rounded-md px-2 py-0.5 text-xs font-medium app-badge-direct">
                          Economiza {walkSavingsMin} min vs ônibus
                        </span>
                      ) : (
                        busBadgeLabel && (
                          <span
                            className={`font-signage rounded-md px-2 py-0.5 text-xs font-medium ${
                              isLiveBadge ? 'app-badge-direct' : 'app-badge-warn'
                            }`}
                          >
                            {busBadgeLabel}
                          </span>
                        )
                      )}
                    </div>
                  )}

                  {/* Summary Legs Row */}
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
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                            )}
                            {leg.type === 'walk' ? (
                              <span className="font-signage inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium app-walk-pill">
                                <Footprints className="h-3.5 w-3.5" strokeWidth={1.5} />
                                {leg.durationMinutes} min
                              </span>
                            ) : (
                              <RoutePlate
                                sigla={leg.sgl}
                                variant="colored"
                                color={color}
                                icon={<Bus className="h-3.5 w-3.5" strokeWidth={1.5} />}
                              />
                            )}
                          </span>
                        );
                      });
                    })()}
                  </div>
                </button>

                {/* Expanded Vertical Transit Stepper */}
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
                                <div className="flex flex-col items-center">
                                  {leg.type === 'walk' ? (
                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md app-walk-pill">
                                      <Footprints className="h-3.5 w-3.5" strokeWidth={1.5} />
                                    </span>
                                  ) : (
                                    <span
                                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white"
                                      style={{ backgroundColor: busColor }}
                                    >
                                      <Bus className="h-3.5 w-3.5" strokeWidth={1.5} />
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
                                        {leg.livePrevText && (
                                          <span className="font-signage rounded-md px-2 py-0.5 text-xs font-medium app-badge-direct">
                                            {formatLivePrevBadge(leg.livePrevText)}
                                          </span>
                                        )}
                                      </div>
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
                  </div>
                )}
              </div>
            );
          });
          })()}
        </div>
      )}
    </div>
  );
}
