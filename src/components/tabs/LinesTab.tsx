'use client';

import { useMemo, useState } from 'react';
import {
  Accessibility,
  ArrowLeft,
  Navigation,
  Search,
  Star,
  X,
} from 'lucide-react';
import { ROUTE_COLORS } from '@/lib/fsa-places';
import {
  formatActiveBusCount,
  formatTransitName,
  getCurrentBahiaMinutes,
  normalizeSearch,
  parseHHMM,
} from '@/lib/format-transit';
import type {
  BusLine,
  BusStop,
  BusVehicle,
  LineDetailsResponse,
  LineTimetableResponse,
} from '@/lib/types';
import { ErrorBanner, ListSkeleton } from '../ui/Feedback';
import RoutePlate from '../ui/RoutePlate';

type LineSubTab = 'aovivo' | 'horarios';

interface LinesTabProps {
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
}: LinesTabProps) {
  const [localFilter, setLocalFilter] = useState('');
  const [directionFilter, setDirectionFilter] = useState<string>('all');

  const activeFilter = localFilter.trim() || globalSearchQuery.trim();
  const filteredLines = useMemo(() => {
    const q = normalizeSearch(activeFilter);
    if (!q) return allLines;
    return allLines.filter(
      (l) => normalizeSearch(l.sgl).includes(q) || normalizeSearch(l.nom).includes(q)
    );
  }, [allLines, activeFilter]);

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

  if (selectedLine) {
    const favorite = isLineFavorite(selectedLine.cod);
    return (
      <div className="flex flex-col gap-4 p-3">
        {/* Line Detail Header */}
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={() => {
              setDirectionFilter('all');
              onBackToList();
            }}
            aria-label="Voltar para lista de linhas"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border app-border app-subtle app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] md:h-9 md:w-9 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <RoutePlate sigla={selectedLine.sgl} variant="solid" />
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
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border app-border app-subtle transition-colors duration-150 app-hover md:h-9 md:w-9 cursor-pointer"
          >
            <Star
              className={`h-4 w-4 ${favorite ? 'app-fav-active' : 'app-text-muted'}`}
              strokeWidth={1.5}
            />
          </button>
        </div>

        {/* Segmented Control (no bottom underline — scoped only to .main-tablist) */}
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
                ? 'app-card shadow-sm text-[var(--text-primary)]'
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
                ? 'app-card shadow-sm text-[var(--text-primary)]'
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
                  <h3 className="text-xs font-medium app-text-muted">
                    Veículos em circulação
                  </h3>
                  {lineDetails?.horaConsulta && (
                    <span className="font-signage text-xs app-text-muted">
                      {lineDetails.horaConsulta.split(' ')[1] ?? lineDetails.horaConsulta}
                    </span>
                  )}
                </div>

                {visibleVehicles.length === 0 ? (
                  <div className="rounded-xl app-subtle p-3 text-center text-xs app-text-muted">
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
                      return (
                        <li key={`${v.numVeicGestor}-${v.codItinerario}`}>
                          <button
                            type="button"
                            onClick={() => onFocusVehicle(v.lat, v.lon)}
                            className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
                          >
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
                              style={{ backgroundColor: dotColor }}
                            >
                              <Navigation className="h-4 w-4" strokeWidth={1.5} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium">
                                Prefixo{' '}
                                <span className="font-signage">{v.numVeicGestor || '—'}</span>
                              </p>
                              <p className="text-xs app-text-muted">Focar no mapa</p>
                            </div>
                            {v.acessivel && (
                              <Accessibility
                                className="h-4 w-4 shrink-0 app-text-muted"
                                strokeWidth={1.5}
                                aria-label="Veículo acessível"
                              />
                            )}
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
                    <h3 className="text-xs font-medium app-text-muted">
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
                          <span className="font-signage flex h-6 w-6 shrink-0 items-center justify-center rounded-md app-subtle text-xs app-text-muted">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium">
                              {formatTransitName(s.nome)}
                            </p>
                            {s.sent && (
                              <p className="text-xs app-text-muted">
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
        ) : loadingTimetable ? (
          <ListSkeleton rows={3} />
        ) : !lineTimetable || lineTimetable.qros.length === 0 ? (
          <div className="rounded-xl app-subtle p-4 text-center text-xs app-text-muted">
            Quadro de horários não disponível para esta linha
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {dayTypes.map((dt) => (
                <button
                  key={dt}
                  type="button"
                  onClick={() => onSelectDayType(dt)}
                  className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    selectedDayType === dt
                      ? 'border-transparent app-accent-bg'
                      : 'app-border app-subtle app-text-secondary app-hover'
                  }`}
                >
                  {formatTransitName(dt)}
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
                  className="rounded-xl border app-border app-card p-3"
                >
                  <h3 className="mb-2 text-xs font-medium">{formatTransitName(origin)}</h3>
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
                    {times.map((time, idx) => {
                      const isNext = idx === nextIdx;
                      const mins = parseHHMM(time);
                      const isPast = mins !== null && mins < currentBahiaMin;
                      return (
                        <span
                          key={`${origin}-${time}-${idx}`}
                          className={`font-signage rounded-md py-1.5 text-center text-xs font-medium ${
                            isNext
                              ? 'app-accent-bg'
                              : isPast
                                ? 'app-subtle app-text-muted opacity-50'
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
    );
  }

  return (
    <div className="flex flex-col gap-3 p-3">
      {/* Local filter input */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 app-text-muted"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <input
          type="text"
          value={localFilter}
          onChange={(e) => setLocalFilter(e.target.value)}
          placeholder="Filtrar linhas"
          aria-label="Filtrar lista de linhas"
          className="h-10 w-full rounded-lg border app-border app-subtle pl-9 pr-8 text-xs outline-none transition-colors duration-150 placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
        />
        {localFilter && (
          <button
            type="button"
            onClick={() => setLocalFilter('')}
            aria-label="Limpar filtro de linhas"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 app-text-muted transition-colors duration-150 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        )}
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
            className="shrink-0 font-medium underline cursor-pointer"
          >
            Limpar
          </button>
        </div>
      )}

      <h2 className="px-0.5 text-xs font-medium app-text-muted">
        Linhas de Feira de Santana ({filteredLines.length})
      </h2>

      {loadingLines ? (
        <ListSkeleton rows={6} />
      ) : linesError ? (
        <ErrorBanner message={linesError} onRetry={onRetryLines} />
      ) : filteredLines.length === 0 ? (
        <div className="rounded-xl app-subtle p-4 text-center text-xs app-text-muted">
          Nenhuma linha encontrada para “{activeFilter}”
        </div>
      ) : (
        <ul className="divide-y app-border overflow-hidden rounded-xl border app-card">
          {filteredLines.map((line) => (
            <li key={line.cod}>
              <button
                type="button"
                onClick={() => {
                  setDirectionFilter('all');
                  onSelectLine(line);
                }}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 app-hover cursor-pointer"
              >
                <RoutePlate sigla={line.sgl} variant="soft" />
                <span className="min-w-0 flex-1 truncate text-xs font-medium">
                  {formatTransitName(line.nom)}
                </span>
                {isLineFavorite(line.cod) && (
                  <Star className="h-4 w-4 shrink-0 app-fav-active" strokeWidth={1.5} />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
