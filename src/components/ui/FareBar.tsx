'use client';

import { RefreshCw, Ticket } from 'lucide-react';
import {
  FSA_FARES,
  formatBRL,
  getFareById,
  getNextFareId,
  type FareId,
} from '@/lib/fares';

export interface FareBarProps {
  fareId: FareId;
  onFareChange: (id: FareId) => void;
  mode?: 'cycle' | 'strip' | 'grid';
  className?: string;
}

export default function FareBar({
  fareId,
  onFareChange,
  mode = 'strip',
  className = '',
}: FareBarProps) {
  const active = getFareById(fareId);

  if (mode === 'cycle') {
    const next = getFareById(getNextFareId(fareId));
    return (
      <button
        type="button"
        onClick={() => onFareChange(next.id)}
        title={`Tarifa de referência: ${active.label} (${formatBRL(active.value)}). Toque para alternar para ${next.label}.`}
        aria-label={`Tarifa atual: ${active.label}, ${formatBRL(active.value)}. Alternar para ${next.label}`}
        className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border app-border app-card px-2.5 py-1 text-xs transition-colors duration-150 app-hover cursor-pointer ${className}`}
      >
        <Ticket className="h-3.5 w-3.5 shrink-0 app-accent-text" strokeWidth={1.75} />
        <span className="font-medium app-text-secondary">{active.shortLabel}</span>
        <span className="font-signage font-semibold">{formatBRL(active.value)}</span>
        <RefreshCw className="h-3 w-3 shrink-0 app-text-muted" strokeWidth={1.75} aria-hidden="true" />
      </button>
    );
  }

  if (mode === 'grid') {
    return (
      <section
        aria-label="Tarifas de referência"
        className={`rounded-xl border app-border app-card p-3 ${className}`}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Ticket className="h-3.5 w-3.5 app-accent-text" strokeWidth={1.75} />
            <h3 className="text-xs font-semibold">Tarifas de referência</h3>
          </div>
          <span className="rounded-md app-subtle px-1.5 py-0.5 text-[11px] font-medium app-text-muted">
            Referência
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {FSA_FARES.map((fare) => {
            const selected = fare.id === fareId;
            return (
              <button
                key={fare.id}
                type="button"
                onClick={() => onFareChange(fare.id)}
                aria-pressed={selected}
                className={`flex flex-col items-start gap-1 rounded-lg border p-2 text-left transition-colors duration-150 cursor-pointer ${
                  selected
                    ? 'border-[var(--accent)] app-accent-soft'
                    : 'app-border app-subtle app-hover'
                }`}
              >
                <span className="text-[11px] font-medium leading-tight">
                  {fare.label}
                </span>
                <span className="font-signage text-sm font-semibold leading-none">
                  {formatBRL(fare.value)}
                </span>
                <span className="text-[10px] leading-tight app-text-muted">
                  {fare.note}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  // Default: 'strip' (single compact row — zero duplicate fare label)
  return (
    <div
      role="region"
      aria-label="Tarifa de referência"
      className={`flex items-center gap-1.5 rounded-xl border app-border app-card p-1.5 ${className}`}
    >
      <span
        className="flex shrink-0 items-center gap-1 pl-1 pr-0.5 text-[11px] font-medium app-text-muted"
        title="Tarifas de referência"
      >
        <Ticket className="h-3.5 w-3.5 app-accent-text" strokeWidth={1.75} aria-hidden="true" />
        <span className="hidden sm:inline">Ref.</span>
      </span>

      <div className="grid min-w-0 flex-1 grid-cols-3 gap-1 rounded-lg app-subtle p-0.5">
        {FSA_FARES.map((fare) => {
          const selected = fare.id === fareId;
          return (
            <button
              key={fare.id}
              type="button"
              onClick={() => onFareChange(fare.id)}
              aria-pressed={selected}
              className={`min-h-[34px] rounded-md px-1.5 py-1 text-center transition-colors duration-150 cursor-pointer ${
                selected
                  ? 'app-accent-bg shadow-xs'
                  : 'app-text-secondary hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="block text-[11px] font-medium leading-none">
                {fare.shortLabel}
              </span>
              <span
                className={`font-signage mt-0.5 block text-[11px] leading-none ${
                  selected ? 'opacity-95' : 'app-text-muted'
                }`}
              >
                {formatBRL(fare.value)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
