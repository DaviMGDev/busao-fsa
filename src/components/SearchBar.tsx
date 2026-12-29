'use client';

import { useMemo, useState } from 'react';
import { Accessibility, ArrowRight, Bus, MapPin, Search, X } from 'lucide-react';
import type { FsaLandmark } from '@/lib/fsa-places';
import { formatTransitName } from '@/lib/format-transit';
import type { BusLine } from '@/lib/types';
import ThemeToggle, { type ResolvedTheme } from './ThemeToggle';
import RoutePlate from './ui/RoutePlate';

interface SearchBarProps {
  compact?: boolean;
  query: string;
  onQueryChange: (q: string) => void;
  matchedLandmarks: FsaLandmark[];
  filteredLines: BusLine[];
  accessibleOnly: boolean;
  onToggleAccessible: () => void;
  onResetHome: () => void;
  onSelectLandmark: (lm: FsaLandmark) => void;
  onRouteToLandmark: (lm: FsaLandmark) => void;
  onSelectLine: (line: BusLine) => void;
  onThemeChange: (theme: ResolvedTheme) => void;
}

type DropdownEntry =
  | { kind: 'landmark'; item: FsaLandmark }
  | { kind: 'line'; item: BusLine };

export default function SearchBar({
  compact = false,
  query,
  onQueryChange,
  matchedLandmarks,
  filteredLines,
  accessibleOnly,
  onToggleAccessible,
  onResetHome,
  onSelectLandmark,
  onRouteToLandmark,
  onSelectLine,
  onThemeChange,
}: SearchBarProps) {
  const [focused, setFocused] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);

  const visibleLines = useMemo(() => filteredLines.slice(0, 8), [filteredLines]);
  const entries = useMemo<DropdownEntry[]>(() => {
    return [
      ...matchedLandmarks.map((item) => ({ kind: 'landmark' as const, item })),
      ...visibleLines.map((item) => ({ kind: 'line' as const, item })),
    ];
  }, [matchedLandmarks, visibleLines]);

  const showDropdown = focused && query.trim().length > 0;

  const activateEntry = (entry: DropdownEntry) => {
    if (entry.kind === 'landmark') onSelectLandmark(entry.item);
    else onSelectLine(entry.item);
    onQueryChange('');
    setFocused(false);
    setActiveIdx(-1);
  };

  return (
    <div
      className={`relative flex items-center gap-2 ${
        compact
          ? 'rounded-2xl border p-2 app-panel'
          : 'border-b app-border p-2'
      }`}
    >
      {/* Quiet Brand Button */}
      <button
        type="button"
        onClick={onResetHome}
        className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg px-2 transition-colors duration-150 app-hover active:scale-[0.98] md:h-10 cursor-pointer"
        title="Busão FSA — Voltar ao centro"
        aria-label="Busão FSA — Voltar ao centro"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-md app-accent-bg">
          <Bus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </span>
        {!compact && (
          <span className="hidden text-sm font-semibold tracking-tight lg:inline">
            Busão FSA
          </span>
        )}
      </button>

      {/* Omni-search Input */}
      <div className="relative min-w-0 flex-1">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 app-text-muted"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          value={query}
          onChange={(e) => {
            onQueryChange(e.target.value);
            setActiveIdx(-1);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 180)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setFocused(false);
              setActiveIdx(-1);
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'ArrowDown' && entries.length > 0) {
              e.preventDefault();
              setActiveIdx((prev) => (prev + 1) % entries.length);
            } else if (e.key === 'ArrowUp' && entries.length > 0) {
              e.preventDefault();
              setActiveIdx((prev) => (prev <= 0 ? entries.length - 1 : prev - 1));
            } else if (e.key === 'Enter' && showDropdown && entries.length > 0) {
              e.preventDefault();
              const target = entries[activeIdx >= 0 ? activeIdx : 0];
              if (target) activateEntry(target);
            }
          }}
          placeholder="Buscar linha ou local"
          aria-label="Buscar linha ou local em Feira de Santana"
          aria-expanded={showDropdown}
          aria-controls={compact ? 'search-listbox-mobile' : 'search-listbox-desktop'}
          className="h-11 w-full rounded-lg border app-border app-subtle pl-9 pr-8 text-sm outline-none transition-colors duration-150 placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] md:h-10"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              onQueryChange('');
              setActiveIdx(-1);
            }}
            aria-label="Limpar busca"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 app-text-muted transition-colors duration-150 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        )}
      </div>

      {/* Accessibility Toggle */}
      <button
        type="button"
        onClick={onToggleAccessible}
        aria-pressed={accessibleOnly}
        aria-label="Filtrar veículos acessíveis"
        title="Filtrar veículos acessíveis (com elevador)"
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border transition-colors duration-150 active:scale-[0.98] md:h-10 md:w-10 cursor-pointer ${
          accessibleOnly
            ? 'border-[var(--accent)] app-accent-bg'
            : 'app-border app-subtle app-text-secondary app-hover hover:text-[var(--text-primary)]'
        }`}
      >
        <Accessibility className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />
      </button>

      <ThemeToggle onResolvedChange={onThemeChange} />

      {/* Dropdown Results */}
      {showDropdown && (
        <div
          id={compact ? 'search-listbox-mobile' : 'search-listbox-desktop'}
          role="listbox"
          aria-label="Resultados da busca"
          className="absolute left-2 right-2 top-[calc(100%+4px)] z-50 max-h-80 overflow-y-auto rounded-xl border p-2 app-panel custom-scroll"
        >
          {entries.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs app-text-muted">
              Nada encontrado para “{query.trim()}”
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {matchedLandmarks.length > 0 && (
                <div className="flex flex-col gap-1">
                  <p className="px-2 pt-1 text-xs font-medium app-text-muted">Locais</p>
                  {matchedLandmarks.map((lm, idx) => {
                    const isHighlighted = activeIdx === idx;
                    return (
                      <div
                        key={lm.id}
                        role="option"
                        aria-selected={isHighlighted}
                        className={`flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors duration-150 ${
                          isHighlighted ? 'app-subtle' : 'app-hover'
                        }`}
                      >
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            onSelectLandmark(lm);
                            onQueryChange('');
                            setFocused(false);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md app-subtle app-text-secondary">
                            <MapPin className="h-4 w-4" strokeWidth={1.5} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{lm.label}</p>
                            <p className="text-xs app-text-muted">Ver paradas próximas</p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            onRouteToLandmark(lm);
                            onQueryChange('');
                            setFocused(false);
                          }}
                          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-medium app-accent-bg transition-opacity duration-150 hover:opacity-90 cursor-pointer"
                        >
                          Ir
                          <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {visibleLines.length > 0 && (
                <div className="flex flex-col gap-1">
                  <p className="px-2 pt-1 text-xs font-medium app-text-muted">Linhas</p>
                  {visibleLines.map((line, i) => {
                    const entryIdx = matchedLandmarks.length + i;
                    const isHighlighted = activeIdx === entryIdx;
                    return (
                      <button
                        key={line.cod}
                        type="button"
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onSelectLine(line);
                          onQueryChange('');
                          setFocused(false);
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors duration-150 cursor-pointer ${
                          isHighlighted ? 'app-subtle' : 'app-hover'
                        }`}
                      >
                        <RoutePlate sigla={line.sgl} variant="soft" />
                        <span className="truncate text-sm font-normal">
                          {formatTransitName(line.nom)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
