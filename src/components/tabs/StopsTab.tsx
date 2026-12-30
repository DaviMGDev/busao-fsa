'use client';

import { useMemo, useState } from 'react';
import {
  Accessibility,
  ArrowLeft,
  ArrowRight,
  Clock,
  Footprints,
  MapPin,
  Navigation,
  Radio,
  Route as RouteIcon,
  Search,
  Star,
  X,
} from 'lucide-react';
import { estimateWalkMinutes, formatDistance } from '@/lib/fsa-places';
import {
  formatLivePrevBadge,
  formatTransitName,
  normalizeSearch,
} from '@/lib/format-transit';
import {
  OCCUPANCY_META,
  formatOccupancyAge,
  getActiveOccupancy,
  type OccupancyMap,
} from '@/lib/occupancy';
import type { BusStop, StopDetailsResponse } from '@/lib/types';
import { ErrorBanner, ListSkeleton } from '../ui/Feedback';
import RoutePlate from '../ui/RoutePlate';

export interface StopsTabProps {
  selectedStop: BusStop | null;
  stopDetails: StopDetailsResponse | null;
  loadingStopDetails: boolean;
  stopDetailsError: string | null;
  nearbyStops: BusStop[];
  loadingStops: boolean;
  stopsError: string | null;
  searchOriginLabel: string;
  accessibleOnly: boolean;
  isStopFavorite: (cod: number) => boolean;
  onToggleStopFavorite: (stop: BusStop) => void;
  onBackToNearby: () => void;
  onSelectStop: (stop: BusStop) => void;
  onOpenLine: (codLinha: number | null, sgl: string) => void;
  onGoToRoutes: () => void;
  onRetryStops: () => void;
  onRetryStopDetails: () => void;
  onRouteToStop?: (stop: BusStop) => void;
  onToggleAccessible?: () => void;
  showAccessibleToggle?: boolean;
  onTrackLine?: (codLinha: number | null, sgl: string, vehicleNum?: string) => void;
  occupancyReports?: OccupancyMap;
  showGoToRoutesCta?: boolean;
}

export default function StopsTab({
  selectedStop,
  stopDetails,
  loadingStopDetails,
  stopDetailsError,
  nearbyStops,
  loadingStops,
  stopsError,
  searchOriginLabel,
  accessibleOnly,
  isStopFavorite,
  onToggleStopFavorite,
  onBackToNearby,
  onSelectStop,
  onOpenLine,
  onGoToRoutes,
  onRetryStops,
  onRetryStopDetails,
  onRouteToStop,
  onToggleAccessible,
  showAccessibleToggle = true,
  onTrackLine,
  occupancyReports = {},
  showGoToRoutesCta = true,
}: StopsTabProps) {
  const [stopFilter, setStopFilter] = useState('');

  const filteredNearbyStops = useMemo(() => {
    const raw = stopFilter.trim();
    if (!raw) return nearbyStops;
    const q = normalizeSearch(raw);
    const codeQ = raw.replace(/^#/, '').trim();
    return nearbyStops.filter((stop) => {
      const nameMatch = normalizeSearch(stop.nome).includes(q);
      const codMatch = codeQ.length > 0 && String(stop.cod).includes(codeQ);
      const siuMatch =
        codeQ.length > 0 && normalizeSearch(stop.siu ?? '').includes(normalizeSearch(codeQ));
      return nameMatch || codMatch || siuMatch;
    });
  }, [nearbyStops, stopFilter]);

  if (selectedStop) {
    const favorite = isStopFavorite(selectedStop.cod);
    return (
      <div className="flex flex-col gap-3 p-3">
        {/* Detail Header */}
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={onBackToNearby}
            aria-label="Voltar para paradas próximas"
            className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-card app-text-primary shadow-xs transition-colors duration-150 app-hover cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold leading-snug">
              {formatTransitName(selectedStop.nome)}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs app-text-muted">
              <span className="font-signage inline-flex items-center rounded-[5px] app-subtle px-1.5 py-0.5 text-[11px] font-medium">
                #{selectedStop.cod}
              </span>
              {selectedStop.siu && (
                <span className="font-signage inline-flex items-center rounded-[5px] app-amber-soft px-1.5 py-0.5 text-[11px] font-medium">
                  Cód. {selectedStop.siu}
                </span>
              )}
              {stopDetails?.horaConsulta && (
                <span className="font-signage text-[11px]">
                  · Atualizado às {stopDetails.horaConsulta.split(' ')[1] ?? stopDetails.horaConsulta}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onToggleStopFavorite(selectedStop)}
            aria-label={favorite ? 'Remover parada dos favoritos' : 'Favoritar parada'}
            className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-subtle transition-colors duration-150 app-hover cursor-pointer"
          >
            <Star
              className={`h-4 w-4 ${favorite ? 'app-fav-active' : 'app-text-muted'}`}
              strokeWidth={1.75}
            />
          </button>
        </div>

        {/* Action Row: Route + Accessible toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (onRouteToStop) {
                onRouteToStop(selectedStop);
              } else {
                onGoToRoutes();
              }
            }}
            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl app-accent-bg px-3 py-1.5 text-xs font-semibold transition-opacity duration-150 hover:opacity-92 cursor-pointer"
          >
            <Navigation className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            Ir até aqui
          </button>
          {showAccessibleToggle && onToggleAccessible && (
            <button
              type="button"
              onClick={onToggleAccessible}
              aria-pressed={accessibleOnly}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                accessibleOnly
                  ? 'border-[var(--accent)] app-accent-soft'
                  : 'app-border app-subtle app-text-secondary app-hover'
              }`}
            >
              <Accessibility className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              Somente acessíveis
            </button>
          )}
        </div>

        {/* Upcoming Arrivals */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-0.5">
            <h3 className="text-xs font-semibold app-text-secondary">
              Próximas chegadas
            </h3>
            {stopDetails && stopDetails.previsoes.length > 0 && (
              <span className="font-signage text-[11px] app-text-muted">
                {stopDetails.previsoes.length} previstas
              </span>
            )}
          </div>

          {loadingStopDetails ? (
            <ListSkeleton rows={3} />
          ) : stopDetailsError ? (
            <ErrorBanner message={stopDetailsError} onRetry={onRetryStopDetails} />
          ) : (stopDetails?.previsoes.length ?? 0) === 0 ? (
            <div className="rounded-xl border app-border app-subtle p-4 text-center">
              <Clock className="mx-auto mb-2 h-5 w-5 app-text-muted" strokeWidth={1.75} />
              <p className="text-xs font-medium">Sem previsão nos próximos 30 min</p>
              <p className="mt-1 text-xs app-text-muted">
                Previsões aparecem quando há ônibus a menos de 30 min ou prestes a sair
              </p>
            </div>
          ) : (
            <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
              {stopDetails?.previsoes.map((p, idx) => {
                const occ = getActiveOccupancy(
                  occupancyReports,
                  p.sgLin,
                  p.numVeicGestor || undefined
                );
                const occMeta = occ ? OCCUPANCY_META[occ.level] : null;
                const handleOpenLive = () => {
                  if (p.numVeicGestor && onTrackLine) {
                    onTrackLine(null, p.sgLin, p.numVeicGestor || undefined);
                  } else {
                    onOpenLine(null, p.sgLin);
                  }
                };
                const isImminent = p.minutes !== null && p.minutes <= 3;

                return (
                  <li key={`${p.sgLin}-${p.numVeicGestor}-${idx}`}>
                    <button
                      type="button"
                      onClick={handleOpenLive}
                      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                    >
                      <RoutePlate
                        sigla={p.sgLin}
                        variant={isImminent ? 'accent' : 'dark'}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium">
                            {p.apelidoLinha
                              ? formatTransitName(p.apelidoLinha)
                              : `Linha ${p.sgLin}`}
                          </span>
                          {p.acessivel && (
                            <Accessibility
                              role="img"
                              className="h-3.5 w-3.5 shrink-0 app-accent-text"
                              strokeWidth={1.75}
                              aria-label="Veículo acessível"
                            />
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] app-text-muted">
                          {p.numVeicGestor && (
                            <span>
                              Carro nº <span className="font-signage">{p.numVeicGestor}</span>
                            </span>
                          )}
                          {occ && occMeta && (
                            <span className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)]">
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${occMeta.dotClass}`}
                                aria-hidden="true"
                              />
                              {occMeta.shortLabel}
                              <span className="app-text-muted font-normal">
                                · {formatOccupancyAge(occ.updatedAt)}
                              </span>
                            </span>
                          )}
                          {p.numVeicGestor ? (
                            <span className="inline-flex items-center gap-1 font-medium app-accent-text">
                              <Radio className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                              Ver ônibus ao vivo
                            </span>
                          ) : (
                            <span className="app-text-muted">Ver detalhes da linha</span>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        {p.minutes !== null ? (
                          <span
                            className={`font-signage inline-flex rounded-[6px] px-2 py-1 text-xs font-semibold leading-none ${
                              isImminent ? 'app-accent-bg' : 'app-accent-soft'
                            }`}
                          >
                            {p.minutes === 0 ? 'Agora' : `${p.minutes} min`}
                          </span>
                        ) : (
                          <span className="font-signage inline-flex rounded-[6px] px-2 py-1 text-xs font-medium leading-none app-badge-warn">
                            {p.departureTime
                              ? `Saída ${p.departureTime}`
                              : formatLivePrevBadge(p.prev)}
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Lines Serving Stop */}
        {stopDetails && stopDetails.linhas.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="px-0.5 text-xs font-semibold app-text-secondary">
              Linhas nesta parada ({stopDetails.linhas.length})
            </h3>
            <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
              {stopDetails.linhas.map((l) => {
                const occ = getActiveOccupancy(occupancyReports, l.numLinha);
                const occMeta = occ ? OCCUPANCY_META[occ.level] : null;
                return (
                  <li key={l.codLinha}>
                    <button
                      type="button"
                      onClick={() => onOpenLine(l.codLinha, l.numLinha)}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                    >
                      <RoutePlate sigla={l.numLinha} variant="subtle" />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium">
                        {formatTransitName(l.descricao)}
                      </span>
                      {occMeta && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md app-subtle px-1.5 py-0.5 text-[11px] font-medium app-text-secondary">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${occMeta.dotClass}`}
                            aria-hidden="true"
                          />
                          {occMeta.shortLabel}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 p-3">
      {/* Quick Route CTA */}
      {showGoToRoutesCta && (
        <button
          type="button"
          onClick={onGoToRoutes}
          className="flex w-full items-center gap-3 rounded-xl border app-border app-card px-3 py-3 text-left transition-colors duration-150 hover:border-[var(--accent)] cursor-pointer"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl app-accent-bg">
            <RouteIcon className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-tight">Para onde ir?</p>
            <p className="mt-0.5 text-xs app-text-muted">
              Planeje ônibus, baldeação e caminhada
            </p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 app-text-muted" strokeWidth={1.75} />
        </button>
      )}

      {/* Nearby Stops */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2 className="text-xs font-semibold app-text-secondary">
            Paradas próximas ({filteredNearbyStops.length})
          </h2>
          <span className="truncate text-xs app-text-muted">
            Perto de {searchOriginLabel}
          </span>
        </div>

        {/* Local stop filter */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 app-text-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="text"
            value={stopFilter}
            onChange={(e) => setStopFilter(e.target.value)}
            placeholder="Filtrar por nome ou código (#2028)"
            aria-label="Filtrar paradas próximas por nome ou código"
            className="h-10 w-full rounded-xl border app-border app-subtle pl-9 pr-10 text-xs outline-none transition-colors duration-150 placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
          />
          {stopFilter && (
            <button
              type="button"
              onClick={() => setStopFilter('')}
              aria-label="Limpar filtro de paradas"
              className="absolute right-0.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl app-text-muted transition-colors duration-150 hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        {loadingStops ? (
          <ListSkeleton rows={5} />
        ) : stopsError ? (
          <ErrorBanner message={stopsError} onRetry={onRetryStops} />
        ) : nearbyStops.length === 0 ? (
          <div className="flex flex-col items-center gap-2.5 rounded-xl border app-border app-subtle p-4 text-center">
            <p className="text-xs app-text-muted">
              Nenhuma parada encontrada em 1 km deste ponto.
            </p>
            <button
              type="button"
              onClick={onBackToNearby}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border app-border app-card px-3.5 text-xs font-medium transition-colors duration-150 app-hover cursor-pointer"
            >
              <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Ver mapa
            </button>
          </div>
        ) : filteredNearbyStops.length === 0 ? (
          <div className="rounded-xl border app-border app-subtle p-4 text-center text-xs app-text-muted">
            Nenhuma parada encontrada para “{stopFilter.trim()}”
          </div>
        ) : (
          <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
            {filteredNearbyStops.map((stop) => {
              const fav = isStopFavorite(stop.cod);
              return (
                <li key={stop.cod}>
                  <button
                    type="button"
                    onClick={() => onSelectStop(stop)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-subtle app-text-secondary">
                      <MapPin className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-xs font-medium">
                          {formatTransitName(stop.nome)}
                        </p>
                        {fav && (
                          <Star
                            className="h-3 w-3 shrink-0 app-fav-active"
                            strokeWidth={1.75}
                            aria-label="Parada salva"
                          />
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] app-text-muted">
                        <span className="font-signage">#{stop.cod}</span>
                        {stop.siu ? (
                          <>
                            {' · '}
                            <span className="font-signage">Cód. {stop.siu}</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                    {stop.distanceMeters !== undefined && (
                      <div className="shrink-0 text-right">
                        <span className="font-signage block text-xs font-semibold">
                          {formatDistance(stop.distanceMeters)}
                        </span>
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] app-text-muted">
                          <Footprints className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          {estimateWalkMinutes(stop.distanceMeters)} min a pé
                        </span>
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="px-0.5 text-center text-xs app-text-muted">
          Escolha outro ponto no mapa para atualizar as paradas próximas
        </p>
      </section>
    </div>
  );
}
