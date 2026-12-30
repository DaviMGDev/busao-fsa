'use client';

import { useMemo, useState } from 'react';
import {
  Accessibility,
  ArrowLeft,
  MapPin,
  Navigation,
  Radio,
  Search,
  Star,
  X,
} from 'lucide-react';
import {
  getVehicleImageSrc,
  getVehicleLabel,
  inferVehicleType,
} from '@/lib/fares';
import { ROUTE_COLORS } from '@/lib/fsa-places';
import {
  formatActiveBusCount,
  formatTransitName,
  normalizeSearch,
} from '@/lib/format-transit';
import {
  OCCUPANCY_META,
  formatOccupancyAge,
  getActiveOccupancy,
  type OccupancyMap,
} from '@/lib/occupancy';
import type {
  BusLine,
  BusStop,
  BusVehicle,
  LineDetailsResponse,
  LineTimetableResponse,
} from '@/lib/types';
import { ErrorBanner, ListSkeleton } from '../ui/Feedback';
import RoutePlate from '../ui/RoutePlate';
import ScheduleGrid from '../ui/ScheduleGrid';

type LineSubTab = 'aovivo' | 'horarios';

export interface LinesTabProps {
  allLines: BusLine[];
  globalSearchQuery: string;
  onClearGlobalSearch: () => void;
  loadingLines: boolean;
  linesError: string | null;
  selectedLine: BusLine | null;
  lineSubTab: LineSubTab;
  onLineSubTabChange: (tab: LineSubTab) => void;
  lineDetails: LineDetailsResponse | null;
  loadingLineDetails: boolean;
  lineDetailsError: string | null;
  visibleVehicles: BusVehicle[];
  lineTimetable: LineTimetableResponse | null;
  loadingTimetable: boolean;
  selectedDayType: string;
  onSelectDayType: (dt: string) => void;
  isLineFavorite: (cod: number) => boolean;
  onToggleLineFavorite: (line: BusLine) => void;
  onSelectLine: (line: BusLine) => void;
  onBackToList: () => void;
  onSelectStop: (stop: BusStop) => void;
  onFocusVehicle: (lat: number, lon: number) => void;
  onRetryLines: () => void;
  onRetryLineDetails: () => void;
  savedOnly?: boolean;
  onSavedOnlyChange?: (v: boolean) => void;
  favoriteStops?: Array<{ cod: number; nome: string; lat: number; lon: number }>;
  onTrackLine?: (line: BusLine, vehicleNum?: string) => void;
  occupancyReports?: OccupancyMap;
}

export default function LinesTab({
  allLines,
  globalSearchQuery,
  onClearGlobalSearch,
  loadingLines,
  linesError,
  selectedLine,
  lineSubTab,
  onLineSubTabChange,
  lineDetails,
  loadingLineDetails,
  lineDetailsError,
  visibleVehicles,
  lineTimetable,
  loadingTimetable,
  selectedDayType,
  onSelectDayType,
  isLineFavorite,
  onToggleLineFavorite,
  onSelectLine,
  onBackToList,
  onSelectStop,
  onFocusVehicle,
  onRetryLines,
  onRetryLineDetails,
  savedOnly,
  onSavedOnlyChange,
  favoriteStops = [],
  onTrackLine,
  occupancyReports = {},
}: LinesTabProps) {
  const [localFilter, setLocalFilter] = useState('');
  const [directionFilter, setDirectionFilter] = useState<string>('all');
  const [internalSavedOnly, setInternalSavedOnly] = useState(false);

  const isSavedControlled = savedOnly !== undefined && onSavedOnlyChange !== undefined;
  const activeSavedOnly = isSavedControlled ? savedOnly : internalSavedOnly;
  const setActiveSavedOnly = (next: boolean) => {
    if (isSavedControlled) {
      onSavedOnlyChange(next);
    } else {
      setInternalSavedOnly(next);
    }
  };

  const activeFilter = localFilter.trim() || globalSearchQuery.trim();

  const favoriteLineCount = useMemo(
    () => allLines.reduce((acc, l) => acc + (isLineFavorite(l.cod) ? 1 : 0), 0),
    [allLines, isLineFavorite]
  );

  const totalSavedCount = favoriteLineCount + favoriteStops.length;

  const filteredLines = useMemo(() => {
    const q = normalizeSearch(activeFilter);
    return allLines.filter((l) => {
      if (activeSavedOnly && !isLineFavorite(l.cod)) return false;
      if (!q) return true;
      return normalizeSearch(l.sgl).includes(q) || normalizeSearch(l.nom).includes(q);
    });
  }, [allLines, activeFilter, activeSavedOnly, isLineFavorite]);

  const filteredFavoriteStops = useMemo(() => {
    if (!activeSavedOnly) return [];
    const q = normalizeSearch(activeFilter);
    if (!q) return favoriteStops;
    return favoriteStops.filter(
      (s) => normalizeSearch(s.nome).includes(q) || String(s.cod).includes(q)
    );
  }, [activeSavedOnly, favoriteStops, activeFilter]);

  const directions = useMemo(() => {
    const stops = lineDetails?.paradas ?? [];
    const set = new Set<string>();
    for (const s of stops) {
      if (s.sent) set.add(s.sent);
    }
    return Array.from(set);
  }, [lineDetails?.paradas]);

  const visibleLineStops = useMemo(() => {
    const stops = lineDetails?.paradas ?? [];
    if (directionFilter === 'all' || !directions.includes(directionFilter)) return stops;
    return stops.filter((s) => s.sent === directionFilter);
  }, [lineDetails?.paradas, directionFilter, directions]);

  if (selectedLine) {
    const favorite = isLineFavorite(selectedLine.cod);
    const vehicleKind = inferVehicleType(selectedLine.sgl, selectedLine.nom);
    const lineOcc = getActiveOccupancy(occupancyReports, selectedLine.sgl);
    const lineOccMeta = lineOcc ? OCCUPANCY_META[lineOcc.level] : null;

    return (
      <div className="flex flex-col gap-3 p-3">
        {/* Line Detail Header */}
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={() => {
              setDirectionFilter('all');
              onBackToList();
            }}
            aria-label="Voltar para lista de linhas"
            className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-subtle app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <RoutePlate sigla={selectedLine.sgl} variant="dark" />
              <span className="inline-flex items-center gap-1.5 text-xs font-medium app-text-secondary">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      visibleVehicles.length > 0 ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                />
                {formatActiveBusCount(visibleVehicles.length)}
              </span>
            </div>
            <h2 className="mt-1.5 text-sm font-semibold leading-snug">
              {formatTransitName(selectedLine.nom)}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onToggleLineFavorite(selectedLine)}
            aria-label={favorite ? 'Remover linha dos favoritos' : 'Favoritar linha'}
            className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-subtle transition-colors duration-150 app-hover cursor-pointer"
          >
            <Star
              className={`h-4 w-4 ${favorite ? 'app-fav-active' : 'app-text-muted'}`}
              strokeWidth={1.75}
            />
          </button>
        </div>

        {/* Compact Bus Render Summary + Track Live CTA */}
        <div className="flex items-center gap-3 rounded-xl border app-border app-card p-2.5">
          <div className="bus-render-frame flex h-12 w-18 shrink-0 items-center justify-center overflow-hidden rounded-lg p-1">
            <img
              src={getVehicleImageSrc(vehicleKind)}
              alt={`Ônibus ${getVehicleLabel(vehicleKind)}`}
              className="bus-render-img h-full w-full"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-[5px] app-subtle px-1.5 py-0.5 text-[11px] font-medium app-text-secondary">
                {getVehicleLabel(vehicleKind)}
              </span>
              {lineOcc && lineOccMeta && (
                <span
                  className={`inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium ${lineOccMeta.badgeClass}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${lineOccMeta.dotClass}`}
                    aria-hidden="true"
                  />
                  {lineOccMeta.shortLabel}
                  <span className="opacity-80">· {formatOccupancyAge(lineOcc.updatedAt)}</span>
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug app-text-muted">
              {visibleVehicles.length > 0
                ? 'GPS ativo nesta linha.'
                : 'Sem ônibus no GPS agora.'}
            </p>
          </div>
          {onTrackLine && (
            <button
              type="button"
              onClick={() => onTrackLine(selectedLine)}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl app-accent-bg px-3 py-1.5 text-xs font-semibold transition-opacity duration-150 hover:opacity-92 cursor-pointer"
            >
              <Radio className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>Ver ônibus ao vivo</span>
            </button>
          )}
        </div>

        {/* Segmented Control */}
        <div
          role="tablist"
          aria-label="Detalhes da linha"
          className="grid grid-cols-2 rounded-xl border app-border app-subtle p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={lineSubTab === 'aovivo'}
            onClick={() => onLineSubTabChange('aovivo')}
            className={`rounded-lg py-2 text-xs font-medium transition-colors duration-150 cursor-pointer ${
              lineSubTab === 'aovivo'
                ? 'app-card shadow-xs text-[var(--text-primary)]'
                : 'app-text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            Ao vivo e paradas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={lineSubTab === 'horarios'}
            onClick={() => onLineSubTabChange('horarios')}
            className={`rounded-lg py-2 text-xs font-medium transition-colors duration-150 cursor-pointer ${
              lineSubTab === 'horarios'
                ? 'app-card shadow-xs text-[var(--text-primary)]'
                : 'app-text-muted hover:text-[var(--text-primary)]'
            }`}
          >
            Horários
          </button>
        </div>

        {lineSubTab === 'aovivo' ? (
          loadingLineDetails ? (
            <ListSkeleton rows={4} />
          ) : lineDetailsError ? (
            <ErrorBanner message={lineDetailsError} onRetry={onRetryLineDetails} />
          ) : (
            <div className="flex flex-col gap-4">
              {/* Active Vehicles */}
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-0.5">
                  <h3 className="text-xs font-semibold app-text-secondary">
                    Veículos em circulação
                  </h3>
                  {lineDetails?.horaConsulta && (
                    <span className="font-signage text-[11px] app-text-muted">
                      Atualizado às {lineDetails.horaConsulta.split(' ')[1] ?? lineDetails.horaConsulta}
                    </span>
                  )}
                </div>

                {visibleVehicles.length === 0 ? (
                  <div className="rounded-xl border app-border app-subtle p-3 text-center text-xs app-text-muted">
                    Nenhum ônibus no GPS agora. Consulte a aba Horários
                  </div>
                ) : (
                  <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
                    {visibleVehicles.map((v) => {
                      const itIdx = Math.max(
                        0,
                        (lineDetails?.codItinerarios ?? []).indexOf(v.codItinerario)
                      );
                      const dotColor = ROUTE_COLORS[itIdx % ROUTE_COLORS.length];
                      const vehOcc = getActiveOccupancy(
                        occupancyReports,
                        selectedLine.sgl,
                        v.numVeicGestor || undefined
                      );
                      const vehOccMeta = vehOcc ? OCCUPANCY_META[vehOcc.level] : null;

                      return (
                        <li
                          key={`${v.numVeicGestor}-${v.codItinerario}`}
                          className="flex items-center gap-2 px-3 py-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => onFocusVehicle(v.lat, v.lon)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left transition-opacity duration-150 hover:opacity-80 cursor-pointer"
                          >
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
                              style={{ backgroundColor: dotColor }}
                            >
                              <Navigation className="h-4 w-4" strokeWidth={1.75} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-xs font-medium">
                                  Carro nº{' '}
                                  <span className="font-signage font-semibold">
                                    {v.numVeicGestor || '—'}
                                  </span>
                                </p>
                                {v.acessivel && (
                                  <Accessibility
                                    role="img"
                                    className="h-3.5 w-3.5 shrink-0 app-accent-text"
                                    strokeWidth={1.75}
                                    aria-label="Veículo acessível"
                                  />
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] app-text-muted">
                                <span>Toque para focar no mapa</span>
                                {vehOcc && vehOccMeta && (
                                  <span className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)]">
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full ${vehOccMeta.dotClass}`}
                                      aria-hidden="true"
                                    />
                                    {vehOccMeta.shortLabel}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Verified Stops */}
              {lineDetails && lineDetails.paradas.length > 0 && (
                <section className="flex flex-col gap-2">
                  <div className="flex items-center justify-between px-0.5">
                    <h3 className="text-xs font-semibold app-text-secondary">
                      Paradas da linha ({visibleLineStops.length})
                    </h3>
                  </div>

                  {directions.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDirectionFilter('all')}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                          directionFilter === 'all'
                            ? 'border-transparent app-accent-bg'
                            : 'app-border app-subtle app-text-secondary app-hover'
                        }`}
                      >
                        Todos
                      </button>
                      {directions.map((dir) => (
                        <button
                          key={dir}
                          type="button"
                          onClick={() => setDirectionFilter(dir)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                            directionFilter === dir
                              ? 'border-transparent app-accent-bg'
                              : 'app-border app-subtle app-text-secondary app-hover'
                          }`}
                        >
                          {formatTransitName(dir)}
                        </button>
                      ))}
                    </div>
                  )}

                  <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
                    {visibleLineStops.map((s, idx) => (
                      <li key={`${s.cod}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => onSelectStop(s)}
                          className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                        >
                          <span className="font-signage flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] app-subtle text-[11px] font-medium app-text-muted">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium">
                              {formatTransitName(s.nome)}
                            </p>
                            {s.sent && (
                              <p className="text-[11px] app-text-muted">
                                Sentido {formatTransitName(s.sent)}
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
        ) : (
          <ScheduleGrid
            lineTimetable={lineTimetable}
            loading={loadingTimetable}
            selectedDayType={selectedDayType}
            onSelectDayType={onSelectDayType}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 p-3">
      {/* Search + Favoritos Chip */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 app-text-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="text"
            value={localFilter}
            onChange={(e) => setLocalFilter(e.target.value)}
            placeholder="Filtrar linhas"
            aria-label="Filtrar lista de linhas"
            className="h-10 w-full rounded-xl border app-border app-subtle pl-9 pr-8 text-xs outline-none transition-colors duration-150 placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
          />
          {localFilter && (
            <button
              type="button"
              onClick={() => setLocalFilter('')}
              aria-label="Limpar filtro de linhas"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-xl p-1 app-text-muted transition-colors duration-150 hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setActiveSavedOnly(!activeSavedOnly)}
          aria-pressed={activeSavedOnly}
          className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors duration-150 cursor-pointer ${
            activeSavedOnly
              ? 'border-[var(--amber)] app-amber-soft'
              : 'app-border app-subtle app-text-secondary app-hover'
          }`}
        >
          <Star
            className={`h-3.5 w-3.5 ${activeSavedOnly ? 'app-fav-active' : ''}`}
            strokeWidth={1.75}
          />
          <span>Favoritos ({totalSavedCount})</span>
        </button>
      </div>

      {/* Explicit indicator if global search is filtering behind the scenes */}
      {!localFilter.trim() && globalSearchQuery.trim() && (
        <div className="flex items-center justify-between gap-2 rounded-lg app-accent-soft px-3 py-2 text-xs">
          <span className="truncate">
            Filtrando por “{globalSearchQuery.trim()}”
          </span>
          <button
            type="button"
            onClick={onClearGlobalSearch}
            className="shrink-0 font-semibold underline cursor-pointer"
          >
            Limpar
          </button>
        </div>
      )}

      {/* Saved Stops Section when Favoritos filter is active */}
      {activeSavedOnly && filteredFavoriteStops.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="px-0.5 text-xs font-semibold app-text-secondary">
            Paradas favoritas ({filteredFavoriteStops.length})
          </h2>
          <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
            {filteredFavoriteStops.map((stop) => (
              <li key={stop.cod}>
                <button
                  type="button"
                  onClick={() =>
                    onSelectStop({
                      cod: stop.cod,
                      siu: '',
                      nome: stop.nome,
                      lat: stop.lat,
                      lon: stop.lon,
                    })
                  }
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg app-amber-soft">
                    <MapPin className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">
                      {formatTransitName(stop.nome)}
                    </p>
                    <p className="font-signage text-[11px] app-text-muted">#{stop.cod}</p>
                  </div>
                  <Star className="h-3.5 w-3.5 shrink-0 app-fav-active" strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <h2 className="px-0.5 text-xs font-semibold app-text-secondary">
        {activeSavedOnly
          ? `Linhas favoritas (${filteredLines.length})`
          : `Linhas de Feira de Santana (${filteredLines.length})`}
      </h2>

      {loadingLines ? (
        <ListSkeleton rows={6} />
      ) : linesError ? (
        <ErrorBanner message={linesError} onRetry={onRetryLines} />
      ) : filteredLines.length === 0 ? (
        <div className="rounded-xl border app-border app-subtle p-4 text-center text-xs app-text-muted">
          {activeSavedOnly
            ? totalSavedCount === 0
              ? 'Você ainda não favoritou nenhuma linha. Toque na estrela para salvar.'
              : activeFilter
                ? `Nenhuma linha favorita encontrada para “${activeFilter}”.`
                : 'Nenhuma linha favorita ainda.'
            : `Nenhuma linha encontrada para “${activeFilter}”.`}
        </div>
      ) : (
        <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
          {filteredLines.map((line) => {
            const fav = isLineFavorite(line.cod);
            const vKind = inferVehicleType(line.sgl, line.nom);
            const occ = getActiveOccupancy(occupancyReports, line.sgl);
            const occMeta = occ ? OCCUPANCY_META[occ.level] : null;

            return (
              <li key={line.cod} className="flex items-center gap-1 pr-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDirectionFilter('all');
                    onSelectLine(line);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                >
                  <RoutePlate sigla={line.sgl} variant="dark" />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-xs font-medium leading-snug">
                      {formatTransitName(line.nom)}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] app-text-muted">
                        {getVehicleLabel(vKind)}
                      </span>
                      {occMeta && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium app-text-secondary">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${occMeta.dotClass}`}
                            aria-hidden="true"
                          />
                          {occMeta.shortLabel}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleLineFavorite(line)}
                  aria-label={fav ? `Remover ${line.sgl} dos favoritos` : `Favoritar ${line.sgl}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 app-hover cursor-pointer"
                >
                  <Star
                    className={`h-4 w-4 ${fav ? 'app-fav-active' : 'app-text-muted'}`}
                    strokeWidth={1.75}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
