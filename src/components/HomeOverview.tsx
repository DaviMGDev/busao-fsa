'use client';

import {
  ChevronRight,
  Footprints,
  MapPin,
  Navigation,
  Search,
  Star,
} from 'lucide-react';
import type { FareId } from '@/lib/fares';
import { formatTransitName } from '@/lib/format-transit';
import {
  type FsaLandmark,
  estimateWalkMinutes,
  formatDistance,
} from '@/lib/fsa-places';
import type { BusStop } from '@/lib/types';
import FareBar from './ui/FareBar';
import { ListSkeleton } from './ui/Feedback';

export interface HomeOverviewProps {
  activeLandmarkId?: string | null;
  onSelectLandmark?: (lm: FsaLandmark) => void;
  nearbyStops: BusStop[];
  loadingStops: boolean;
  searchOriginLabel: string;
  onSelectStop: (stop: BusStop) => void;
  onOpenAllStops: () => void;
  onOpenRoutePicker: () => void;
  favoriteCount: number;
  onOpenSaved: () => void;
  fareId: FareId;
  onFareChange: (id: FareId) => void;
  activeRouteSummary?: string | null;
  onOpenActiveRoute?: () => void;
}

export function HomeOverview({
  nearbyStops,
  loadingStops,
  searchOriginLabel,
  onSelectStop,
  onOpenAllStops,
  onOpenRoutePicker,
  favoriteCount,
  onOpenSaved,
  fareId,
  onFareChange,
  activeRouteSummary,
  onOpenActiveRoute,
}: HomeOverviewProps) {
  const topStops = nearbyStops.slice(0, 3);

  return (
    <div className="flex flex-col gap-2 px-3 pb-2 pt-1">
      {/* Active Route Resume Pill */}
      {activeRouteSummary && onOpenActiveRoute && (
        <button
          type="button"
          onClick={onOpenActiveRoute}
          className="flex w-full items-center gap-2.5 rounded-xl border border-[var(--accent)] app-accent-soft px-3 py-2.5 text-left transition-opacity duration-150 hover:opacity-90 cursor-pointer"
        >
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl app-accent-bg"
            aria-hidden="true"
          >
            <Navigation className="h-3.5 w-3.5" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold leading-tight">Última rota</p>
            <p className="truncate text-xs opacity-90">{activeRouteSummary}</p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0" strokeWidth={1.75} />
        </button>
      )}

      {/* Prominent "Para onde ir?" Trigger */}
      <button
        type="button"
        onClick={onOpenRoutePicker}
        className="flex min-h-[48px] w-full items-center gap-2.5 rounded-xl border app-border app-card px-3 py-2 text-left transition-colors duration-150 hover:border-[var(--accent)] cursor-pointer"
      >
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl app-accent-soft"
          aria-hidden="true"
        >
          <Search className="h-4 w-4" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold leading-tight">
            Para onde ir?
          </span>
          <span className="mt-0.5 block truncate text-[11px] app-text-muted">
            Ônibus, a pé ou com baldeação
          </span>
        </span>
        <span className="shrink-0 rounded-xl app-accent-bg px-2.5 py-1 text-[11px] font-semibold">
          Rotas
        </span>
      </button>

      {/* Nearby Stops Preview */}
      <section className="flex flex-col gap-2">
        <div className="flex items-end justify-between gap-2 px-0.5">
          <div className="min-w-0">
            <h3 className="text-xs font-semibold leading-tight">Paradas próximas</h3>
            <p className="truncate text-[11px] app-text-muted">
              Perto de {searchOriginLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAllStops}
            className="shrink-0 text-xs font-medium app-accent-text hover:underline cursor-pointer"
          >
            Ver todas
          </button>
        </div>

        {loadingStops && topStops.length === 0 ? (
          <ListSkeleton rows={3} />
        ) : topStops.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl border app-border app-card px-3 py-4 text-xs app-text-muted">
            <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>Nenhuma parada encontrada nesta área.</span>
          </div>
        ) : (
          <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
            {topStops.map((stop) => {
              const codeLabel = stop.siu || String(stop.cod);
              const walkMin =
                stop.distanceMeters !== undefined
                  ? estimateWalkMinutes(stop.distanceMeters)
                  : null;
              return (
                <li key={stop.cod}>
                  <button
                    type="button"
                    onClick={() => onSelectStop(stop)}
                    className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                  >
                    <span className="font-signage shrink-0 rounded-md app-subtle px-1.5 py-1 text-[11px] font-medium app-text-secondary">
                      #{codeLabel}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium leading-snug">
                        {formatTransitName(stop.nome)}
                      </p>
                      {walkMin !== null && (
                        <p className="font-signage mt-0.5 inline-flex items-center gap-1 text-[11px] app-text-muted">
                          <Footprints className="h-3 w-3" strokeWidth={1.75} />
                          {walkMin} min a pé
                        </p>
                      )}
                    </div>
                    {stop.distanceMeters !== undefined && (
                      <span className="font-signage shrink-0 text-xs font-medium app-text-secondary">
                        {formatDistance(stop.distanceMeters)}
                      </span>
                    )}
                    <ChevronRight
                      className="h-4 w-4 shrink-0 app-text-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Quick Saved Row */}
      {favoriteCount > 0 && (
        <button
          type="button"
          onClick={onOpenSaved}
          className="flex w-full items-center gap-2.5 rounded-xl border app-border app-card px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl app-amber-soft"
            aria-hidden="true"
          >
            <Star className="h-4 w-4 app-fav-active" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold leading-tight">
              Favoritos ({favoriteCount})
            </p>
            <p className="text-[11px] app-text-muted">
              Acesso rápido a paradas e linhas
            </p>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 app-text-muted" strokeWidth={1.75} />
        </button>
      )}

      {/* Compact Fare Strip */}
      <FareBar fareId={fareId} onFareChange={onFareChange} mode="strip" />
    </div>
  );
}

export default HomeOverview;
