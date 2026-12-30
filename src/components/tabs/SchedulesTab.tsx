'use client';

import { useMemo, useState } from 'react';
import { Clock, Radio, Search, Star, X } from 'lucide-react';
import {
  getVehicleImageSrc,
  getVehicleLabel,
  inferVehicleType,
  type FareId,
} from '@/lib/fares';
import {
  formatTransitName,
  normalizeSearch,
} from '@/lib/format-transit';
import type { BusLine, LineTimetableResponse } from '@/lib/types';
import FareBar from '../ui/FareBar';
import RoutePlate from '../ui/RoutePlate';
import ScheduleGrid from '../ui/ScheduleGrid';

export interface SchedulesTabProps {
  allLines: BusLine[];
  loadingLines: boolean;
  favoriteLineCodes: number[];
  selectedLine: BusLine | null;
  onSelectLine: (line: BusLine) => void;
  lineTimetable: LineTimetableResponse | null;
  loadingTimetable: boolean;
  selectedDayType: string;
  onSelectDayType: (day: string) => void;
  fareId: FareId;
  onFareChange: (id: FareId) => void;
  onTrackLine?: (line: BusLine) => void;
}

function getShortLineName(nom: string): string {
  const formatted = formatTransitName(nom);
  const firstSegment = formatted.split(/\s*[-/]\s*/)[0] ?? formatted;
  return firstSegment.length > 20 ? `${firstSegment.slice(0, 19).trimEnd()}…` : firstSegment;
}

export default function SchedulesTab({
  allLines,
  loadingLines,
  favoriteLineCodes,
  selectedLine,
  onSelectLine,
  lineTimetable,
  loadingTimetable,
  selectedDayType,
  onSelectDayType,
  fareId,
  onFareChange,
  onTrackLine,
}: SchedulesTabProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const favoriteSet = useMemo(() => new Set(favoriteLineCodes), [favoriteLineCodes]);

  const orderedFilteredLines = useMemo(() => {
    const q = normalizeSearch(searchQuery.trim());
    const matched = q
      ? allLines.filter(
          (l) => normalizeSearch(l.sgl).includes(q) || normalizeSearch(l.nom).includes(q)
        )
      : allLines;

    const favs: BusLine[] = [];
    const others: BusLine[] = [];
    for (const line of matched) {
      if (favoriteSet.has(line.cod)) {
        favs.push(line);
      } else {
        others.push(line);
      }
    }
    return [...favs, ...others];
  }, [allLines, searchQuery, favoriteSet]);

  const vehicleKind = selectedLine
    ? inferVehicleType(selectedLine.sgl, selectedLine.nom)
    : 'padrao';

  return (
    <div className="flex flex-col gap-3 p-3">
      {/* Compact Line Search */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 app-text-muted"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar linha para ver horários"
          aria-label="Buscar linha para consultar horários"
          className="h-10 w-full rounded-xl border app-border app-subtle pl-9 pr-8 text-xs outline-none transition-colors duration-150 placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Limpar busca de linha"
            className="absolute right-0.5 top-1/2 flex h-9 w-9 min-h-[36px] min-w-[36px] -translate-y-1/2 items-center justify-center rounded-xl app-text-muted transition-colors duration-150 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Horizontal Scrollable Line Chips (favorites first) */}
      {loadingLines ? (
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-9 w-28 shrink-0 animate-pulse rounded-lg app-subtle" />
          ))}
        </div>
      ) : orderedFilteredLines.length === 0 ? (
        <p className="rounded-lg app-subtle px-3 py-2 text-center text-xs app-text-muted">
          Nenhuma linha encontrada para “{searchQuery.trim()}”
        </p>
      ) : (
        <ul
          className="no-scrollbar scroll-fade-x flex gap-2 overflow-x-auto pb-1 pr-6"
          aria-label="Selecionar linha"
        >
          {orderedFilteredLines.map((line) => {
            const isSelected = selectedLine?.cod === line.cod;
            const isFav = favoriteSet.has(line.cod);
            return (
              <li key={line.cod} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectLine(line)}
                  aria-pressed={isSelected}
                  className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-left transition-colors duration-150 cursor-pointer ${
                    isSelected
                      ? 'border-[var(--accent)] app-accent-soft'
                      : 'app-border app-card app-hover'
                  }`}
                >
                  <RoutePlate
                    sigla={line.sgl}
                    variant={isSelected ? 'accent' : 'dark'}
                    size="sm"
                  />
                  <span className="max-w-[120px] truncate text-xs font-medium">
                    {getShortLineName(line.nom)}
                  </span>
                  {isFav && (
                    <Star
                      className="h-3 w-3 shrink-0 app-fav-active"
                      strokeWidth={1.75}
                      aria-label="Linha favorita"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Selected Line Summary & Timetable */}
      {!selectedLine ? (
        <div className="rounded-xl border app-border app-subtle p-5 text-center">
          <Clock className="mx-auto mb-2 h-6 w-6 app-text-muted" strokeWidth={1.75} />
          <p className="text-sm font-medium">Escolha uma linha acima para ver os horários</p>
          <p className="mt-1 text-xs app-text-muted">
            Consulte saídas por dia útil, sábado e domingo em tempo real de Feira de Santana
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Summary Card */}
          <div className="flex items-center gap-3 rounded-xl border app-border app-card p-3">
            <div className="bus-render-frame flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg p-1">
              <img
                src={getVehicleImageSrc(vehicleKind)}
                alt={`Ônibus tipo ${getVehicleLabel(vehicleKind)}`}
                className="bus-render-img h-full w-full"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <RoutePlate sigla={selectedLine.sgl} variant="dark" size="sm" />
                <span className="rounded-[5px] app-subtle px-1.5 py-0.5 text-[11px] font-medium app-text-secondary">
                  {getVehicleLabel(vehicleKind)}
                </span>
              </div>
              <h2 className="mt-1 truncate text-xs font-semibold leading-snug">
                {formatTransitName(selectedLine.nom)}
              </h2>
              {onTrackLine && (
                <button
                  type="button"
                  onClick={() => onTrackLine(selectedLine)}
                  className="mt-1.5 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl app-accent-soft px-2.5 py-1 text-[11px] font-semibold transition-opacity duration-150 hover:opacity-85 cursor-pointer"
                >
                  <Radio className="h-3 w-3" strokeWidth={1.75} />
                  Ver ônibus ao vivo
                </button>
              )}
            </div>
          </div>

          {/* Shared Day Tabs + Time Grids */}
          <ScheduleGrid
            lineTimetable={lineTimetable}
            loading={loadingTimetable}
            selectedDayType={selectedDayType}
            onSelectDayType={onSelectDayType}
          />
        </div>
      )}

      {/* Fare Reference Grid */}
      <FareBar fareId={fareId} onFareChange={onFareChange} mode="grid" className="mt-1" />
    </div>
  );
}
