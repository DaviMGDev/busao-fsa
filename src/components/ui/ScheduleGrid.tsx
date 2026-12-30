'use client';

import { useMemo } from 'react';
import { Clock } from 'lucide-react';
import {
  formatTransitName,
  getCurrentBahiaMinutes,
  normalizeSearch,
  parseHHMM,
} from '@/lib/format-transit';
import type { LineTimetableResponse } from '@/lib/types';
import { ListSkeleton } from './Feedback';

export interface ScheduleGridProps {
  lineTimetable: LineTimetableResponse | null;
  loading: boolean;
  selectedDayType: string;
  onSelectDayType: (day: string) => void;
  emptySubtitle?: string;
}

function getShortDayLabel(tipoDia: string): string {
  const n = normalizeSearch(tipoDia);
  if (n.includes('util')) return 'Dia Útil';
  if (n.includes('sab')) return 'Sábado';
  if (n.includes('dom')) return 'Domingo';
  return formatTransitName(tipoDia);
}

export default function ScheduleGrid({
  lineTimetable,
  loading,
  selectedDayType,
  onSelectDayType,
  emptySubtitle = 'Tente acompanhar os veículos no mapa ao vivo.',
}: ScheduleGridProps) {
  const dayTypes = useMemo(() => {
    if (!lineTimetable) return [];
    return Array.from(new Set(lineTimetable.qros.map((q) => q.tipoDia)));
  }, [lineTimetable]);

  const effectiveDayType = useMemo(() => {
    if (selectedDayType && dayTypes.includes(selectedDayType)) return selectedDayType;
    return dayTypes[0] ?? '';
  }, [selectedDayType, dayTypes]);

  const groupedSchedules = useMemo(() => {
    if (!lineTimetable || !effectiveDayType) return [];
    const byOrigin = new Map<string, string[]>();
    for (const q of lineTimetable.qros) {
      if (q.tipoDia !== effectiveDayType) continue;
      const origin = q.origem || 'Saídas';
      const arr = byOrigin.get(origin) ?? [];
      arr.push(q.horario);
      byOrigin.set(origin, arr);
    }
    return Array.from(byOrigin.entries());
  }, [lineTimetable, effectiveDayType]);

  const hasIdenticalDirections = useMemo(() => {
    if (groupedSchedules.length < 2) return false;
    const firstKey = groupedSchedules[0][1].join(',');
    return groupedSchedules.every(([, times]) => times.join(',') === firstKey);
  }, [groupedSchedules]);

  if (loading) return <ListSkeleton rows={3} />;

  if (!lineTimetable || lineTimetable.qros.length === 0) {
    return (
      <div className="rounded-xl border app-border app-subtle p-4 text-center">
        <Clock className="mx-auto mb-1.5 h-5 w-5 app-text-muted" strokeWidth={1.75} />
        <p className="text-xs font-medium">Quadro de horários indisponível.</p>
        <p className="mt-0.5 text-xs app-text-muted">{emptySubtitle}</p>
      </div>
    );
  }

  const currentBahiaMin = getCurrentBahiaMinutes();

  return (
    <div className="flex flex-col gap-3">
      {/* 3-way Day Type Segmented Tabs */}
      <div
        role="tablist"
        aria-label="Tipo de dia"
        className="grid gap-1 rounded-xl border app-border app-subtle p-1"
        style={{
          gridTemplateColumns: `repeat(${Math.min(Math.max(dayTypes.length, 1), 3)}, minmax(0, 1fr))`,
        }}
      >
        {dayTypes.map((dt) => {
          const active = effectiveDayType === dt;
          return (
            <button
              key={dt}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectDayType(dt)}
              className={`min-h-[40px] rounded-xl px-2 py-1.5 text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                active
                  ? 'app-accent-bg shadow-xs'
                  : 'app-text-secondary hover:text-[var(--text-primary)]'
              }`}
            >
              {getShortDayLabel(dt)}
            </button>
          );
        })}
      </div>

      {/* Legend + upstream duplicate-direction note */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] app-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm app-accent-bg" aria-hidden="true" />
          Próxima saída (horário da Bahia)
        </span>
        {hasIdenticalDirections && (
          <span className="rounded-md app-subtle px-1.5 py-0.5 text-[11px] app-text-muted">
            Horários informados pelo sistema
          </span>
        )}
      </div>

      {/* Grouped Time Grids */}
      {groupedSchedules.map(([origin, times]) => {
        const nextIdx = times.findIndex((t) => {
          const mins = parseHHMM(t);
          return mins !== null && mins >= currentBahiaMin;
        });
        const nextTime = nextIdx >= 0 ? times[nextIdx] : null;
        return (
          <section
            key={origin}
            className="rounded-xl border app-border app-card p-3"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h3 className="truncate text-xs font-semibold">
                {formatTransitName(origin)}
              </h3>
              <div className="flex shrink-0 items-center gap-1.5">
                {nextTime && (
                  <span className="font-signage rounded-[5px] app-accent-soft px-1.5 py-0.5 text-[11px] font-semibold">
                    Próx. {nextTime}
                  </span>
                )}
                <span className="font-signage text-[11px] app-text-muted">
                  {times.length} saídas
                </span>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
              {times.map((time, idx) => {
                const isNext = idx === nextIdx;
                const mins = parseHHMM(time);
                const isPast = mins !== null && mins < currentBahiaMin;
                return (
                  <span
                    key={`${origin}-${time}-${idx}`}
                    className={`font-signage rounded-[6px] py-1.5 text-center text-xs leading-none ${
                      isNext
                        ? 'app-accent-bg font-semibold'
                        : isPast
                          ? 'app-subtle app-text-muted font-medium'
                          : 'app-subtle font-medium'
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
  );
}
