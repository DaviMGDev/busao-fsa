'use client';

import { useMemo } from 'react';
import {
  ChevronRight,
  Clock,
  Footprints,
  MapPin,
  Navigation,
  Search,
  Star,
} from 'lucide-react';
import type { FareId } from '@/lib/fares';
import { formatTransitName, normalizeSearch } from '@/lib/format-transit';
import {
  FSA_LANDMARKS,
  estimateWalkMinutes,
  formatDistance,
  haversineMeters,
} from '@/lib/fsa-places';
import type { BusStop } from '@/lib/types';
import type { RecentPlace } from './MobileRoutePicker';
import FareBar from './ui/FareBar';
import { ListSkeleton } from './ui/Feedback';

const QUICK_DEST_IDS = [
  'uefs',
  'boulevard',
  'terminal-central',
  'terminal-norte',
  'rodoviaria',
  'feiraguay',
] as const;

export interface HomeOverviewProps {
  originLabel: string;
  referenceCenter: { lat: number; lon: number };
  recentPlaces: RecentPlace[];
  nearbyStops: BusStop[];
  loadingStops: boolean;
  searchOriginLabel: string;
  onSelectStop: (stop: BusStop) => void;
  onOpenAllStops: () => void;
  onOpenRoutePicker: (field?: 'origin' | 'destination') => void;
  onQuickDestination: (place: { label: string; lat: number; lon: number }) => void;
  favoriteCount: number;
  onOpenSaved: () => void;
  fareId: FareId;
  onFareChange: (id: FareId) => void;
}

export function HomeOverview({
  originLabel,
  referenceCenter,
  recentPlaces,
  nearbyStops,
  loadingStops,
  searchOriginLabel,
  onSelectStop,
  onOpenAllStops,
  onOpenRoutePicker,
  onQuickDestination,
  favoriteCount,
  onOpenSaved,
  fareId,
  onFareChange,
}: HomeOverviewProps) {
  const topStops = nearbyStops.slice(0, 3);

  const quickDestinations = useMemo(() => {
    const items: Array<{
      key: string;
      label: string;
      lat: number;
      lon: number;
      isRecent: boolean;
      distMeters: number;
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
        distMeters: haversineMeters(referenceCenter.lat, referenceCenter.lon, r.lat, r.lon),
      });
    }

    for (const id of QUICK_DEST_IDS) {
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
        distMeters: haversineMeters(referenceCenter.lat, referenceCenter.lon, lm.lat, lm.lon),
      });
    }

    return items.slice(0, 6);
  }, [recentPlaces, referenceCenter.lat, referenceCenter.lon]);

  return (
    <div className="flex flex-col gap-2.5 px-3 pb-2 pt-0.5">
      {/* Uber-style Origin + "Para onde você vai?" Hero */}
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => onOpenRoutePicker('origin')}
          className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-full px-1 py-0.5 text-[11px] app-text-muted transition-colors hover:text-[var(--text-primary)] cursor-pointer"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" aria-hidden="true" />
          <span className="truncate">
            Saindo de <strong className="font-medium app-text-primary">{originLabel}</strong>
          </span>
          <ChevronRight className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onOpenRoutePicker('destination')}
          className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl border app-border app-card px-3.5 py-2.5 text-left shadow-xs transition-colors duration-150 hover:border-[var(--accent)] active:scale-[0.99] cursor-pointer"
        >
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl app-accent-soft"
            aria-hidden="true"
          >
            <Search className="h-4 w-4" strokeWidth={2} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold leading-tight">
              Para onde você vai?
            </span>
            <span className="mt-0.5 block truncate text-[11px] app-text-muted">
              Escolha o destino para ver os ônibus
            </span>
          </span>
          <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl app-accent-bg px-3 text-xs font-semibold">
            <Navigation className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Ir
          </span>
        </button>
      </div>

      {/* 1-Tap Quick Destinations (routes immediately from current location) */}
      <section className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="text-xs font-semibold leading-tight">Ir direto para</h3>
          <span className="text-[11px] app-text-muted">Toque para traçar rota</span>
        </div>

        <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
          {quickDestinations.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                onClick={() =>
                  onQuickDestination({ label: item.label, lat: item.lat, lon: item.lon })
                }
                className="flex min-h-[44px] w-full items-center gap-2.5 px-3 py-2 text-left transition-colors duration-150 app-hover cursor-pointer"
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
                  {formatDistance(item.distMeters)}
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 app-text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Nearby Stops Preview */}
      <section className="flex flex-col gap-1.5">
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
          <ListSkeleton rows={2} />
        ) : topStops.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl border app-border app-card px-3 py-3.5 text-xs app-text-muted">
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
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-3 py-2 text-left transition-colors duration-150 app-hover cursor-pointer"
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
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border app-border app-card px-3 py-2 text-left transition-colors duration-150 app-hover cursor-pointer"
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
