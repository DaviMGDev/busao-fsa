'use client';

import {
  Accessibility,
  ArrowLeft,
  ArrowRight,
  Clock,
  MapPin,
  Route as RouteIcon,
  Star,
} from 'lucide-react';
import { formatDistance } from '@/lib/fsa-places';
import { formatLivePrevBadge, formatTransitName } from '@/lib/format-transit';
import type { BusStop, StopDetailsResponse } from '@/lib/types';
import { ErrorBanner, ListSkeleton } from '../ui/Feedback';
import RoutePlate from '../ui/RoutePlate';

interface StopsTabProps {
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
}: StopsTabProps) {
  if (selectedStop) {
    const favorite = isStopFavorite(selectedStop.cod);
    return (
      <div className="flex flex-col gap-4 p-3">
        {/* Detail Header */}
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={onBackToNearby}
            aria-label="Voltar para paradas próximas"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border app-border app-subtle app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] md:h-9 md:w-9 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold leading-snug">
              {formatTransitName(selectedStop.nome)}
            </h2>
            <p className="mt-0.5 text-xs app-text-muted">
              <span className="font-signage">#{selectedStop.cod}</span>
              {selectedStop.siu ? ` · Ponto ${selectedStop.siu}` : ''}
              {stopDetails?.horaConsulta ? (
                <>
                  {' · '}
                  <span className="font-signage">
                    {stopDetails.horaConsulta.split(' ')[1] ?? stopDetails.horaConsulta}
                  </span>
                </>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onToggleStopFavorite(selectedStop)}
            aria-label={favorite ? 'Remover parada dos favoritos' : 'Favoritar parada'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border app-border app-subtle transition-colors duration-150 app-hover md:h-9 md:w-9 cursor-pointer"
          >
            <Star
              className={`h-4 w-4 ${favorite ? 'app-fav-active' : 'app-text-muted'}`}
              strokeWidth={1.5}
            />
          </button>
        </div>

        {accessibleOnly && (
          <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium app-accent-soft">
            <Accessibility className="h-4 w-4 shrink-0" strokeWidth={1.5} />
            Exibindo apenas ônibus acessíveis
          </div>
        )}

        {/* Upcoming Arrivals */}
        <section className="flex flex-col gap-2">
          <h3 className="px-0.5 text-xs font-medium app-text-muted">Próximas chegadas</h3>
          {loadingStopDetails ? (
            <ListSkeleton rows={3} />
          ) : stopDetailsError ? (
            <ErrorBanner message={stopDetailsError} onRetry={onRetryStopDetails} />
          ) : (stopDetails?.previsoes.length ?? 0) === 0 ? (
            <div className="rounded-xl app-subtle p-4 text-center">
              <Clock className="mx-auto mb-2 h-5 w-5 app-text-muted" strokeWidth={1.5} />
              <p className="text-xs font-medium">Sem previsão nos próximos 30 min</p>
              <p className="mt-1 text-xs app-text-muted">
                Previsões aparecem quando há ônibus a menos de 30 min ou prestes a sair
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {stopDetails?.previsoes.map((p, idx) => (
                <li key={`${p.sgLin}-${p.numVeicGestor}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => onOpenLine(null, p.sgLin)}
                    className="flex w-full items-center gap-3 rounded-xl border app-border app-card p-3 text-left transition-colors duration-150 hover:border-[var(--accent)] cursor-pointer"
                  >
                    <RoutePlate sigla={p.sgLin} variant="solid" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium">
                          {p.apelidoLinha
                            ? formatTransitName(p.apelidoLinha)
                            : `Linha ${p.sgLin}`}
                        </span>
                        {p.acessivel && (
                          <Accessibility
                            className="h-4 w-4 shrink-0 app-text-muted"
                            strokeWidth={1.5}
                            aria-label="Veículo acessível"
                          />
                        )}
                      </div>
                      {p.numVeicGestor && (
                        <p className="text-xs app-text-muted">
                          Prefixo <span className="font-signage">{p.numVeicGestor}</span>
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      {p.minutes !== null ? (
                        <span
                          className={`font-signage inline-flex rounded-md px-2 py-1 text-xs font-medium ${
                            p.minutes <= 3 ? 'app-accent-bg' : 'app-accent-soft'
                          }`}
                        >
                          {p.minutes === 0 ? 'Agora' : `${p.minutes} min`}
                        </span>
                      ) : (
                        <span className="font-signage inline-flex rounded-md px-2 py-1 text-xs font-medium app-badge-warn">
                          {p.departureTime
                            ? `Saída ${p.departureTime}`
                            : formatLivePrevBadge(p.prev)}
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Lines Serving Stop */}
        {stopDetails && stopDetails.linhas.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="px-0.5 text-xs font-medium app-text-muted">
              Linhas nesta parada ({stopDetails.linhas.length})
            </h3>
            <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
              {stopDetails.linhas.map((l) => (
                <li key={l.codLinha}>
                  <button
                    type="button"
                    onClick={() => onOpenLine(l.codLinha, l.numLinha)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                  >
                    <RoutePlate sigla={l.numLinha} variant="soft" />
                    <span className="truncate text-xs font-normal">
                      {formatTransitName(l.descricao)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-3">
      {/* Quick Route CTA */}
      <button
        type="button"
        onClick={onGoToRoutes}
        className="flex w-full items-center gap-3 rounded-xl app-subtle px-3 py-3 text-left transition-colors duration-150 app-hover cursor-pointer"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-accent-bg">
          <RouteIcon className="h-4 w-4" strokeWidth={1.5} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Para onde você vai?</p>
          <p className="text-xs app-text-muted">
            Planeje ônibus, baldeação e caminhada
          </p>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 app-text-muted" strokeWidth={1.5} />
      </button>

      {/* Nearby Stops */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-medium app-text-muted">
            Paradas próximas ({nearbyStops.length})
          </h2>
          <span className="truncate pl-2 text-xs app-text-muted">
            Perto de {searchOriginLabel}
          </span>
        </div>

        {loadingStops ? (
          <ListSkeleton rows={5} />
        ) : stopsError ? (
          <ErrorBanner message={stopsError} onRetry={onRetryStops} />
        ) : nearbyStops.length === 0 ? (
          <div className="rounded-xl app-subtle p-4 text-center text-xs app-text-muted">
            Nenhuma parada em 1 km. Toque em outro ponto do mapa
          </div>
        ) : (
          <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
            {nearbyStops.map((stop) => (
              <li key={stop.cod}>
                <button
                  type="button"
                  onClick={() => onSelectStop(stop)}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg app-subtle app-text-secondary">
                    <MapPin className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">
                      {formatTransitName(stop.nome)}
                    </p>
                    <p className="text-xs app-text-muted">
                      <span className="font-signage">#{stop.cod}</span>
                      {stop.siu ? ` · Ponto ${stop.siu}` : ''}
                    </p>
                  </div>
                  {stop.distanceMeters !== undefined && (
                    <span className="font-signage shrink-0 text-xs app-text-muted">
                      {formatDistance(stop.distanceMeters)}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="px-0.5 text-center text-xs app-text-muted">
          Toque no mapa para buscar paradas em outro ponto
        </p>
      </section>
    </div>
  );
}
