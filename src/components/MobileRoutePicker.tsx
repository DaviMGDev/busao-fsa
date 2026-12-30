'use client';

import { useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Clock,
  Crosshair,
  Flag,
  MapPin,
  Star,
  X,
} from 'lucide-react';
import {
  FSA_LANDMARKS,
  formatDistance,
  haversineMeters,
} from '@/lib/fsa-places';
import { formatTransitName } from '@/lib/format-transit';
import type { GeocodedPlace } from '@/lib/types';
import { ListSkeleton } from './ui/Feedback';

export interface RecentPlace {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lon: number;
}

interface MobileRoutePickerProps {
  open: boolean;
  initialField: 'origin' | 'destination';
  activeField: 'origin' | 'destination';
  onActiveFieldChange: (field: 'origin' | 'destination') => void;
  originText: string;
  destText: string;
  referenceCenter: { lat: number; lon: number };
  recentPlaces: RecentPlace[];
  favoriteStops: Array<{ cod: number; nome: string; lat: number; lon: number }>;
  placeSuggestions: GeocodedPlace[];
  loadingSuggestions: boolean;
  onOriginTextChange: (v: string) => void;
  onDestTextChange: (v: string) => void;
  onClearOrigin: () => void;
  onClearDest: () => void;
  onSwapEndpoints: () => void;
  onUseGpsForOrigin: () => void;
  onPickOnMap: (field: 'origin' | 'destination') => void;
  onSelectPlace: (
    field: 'origin' | 'destination',
    place: { label: string; subtitle?: string; lat: number; lon: number }
  ) => void;
  onClearRecents: () => void;
  onClose: () => void;
}

export default function MobileRoutePicker({
  open,
  initialField,
  activeField,
  onActiveFieldChange,
  originText,
  destText,
  referenceCenter,
  recentPlaces,
  favoriteStops,
  placeSuggestions,
  loadingSuggestions,
  onOriginTextChange,
  onDestTextChange,
  onClearOrigin,
  onClearDest,
  onSwapEndpoints,
  onUseGpsForOrigin,
  onPickOnMap,
  onSelectPlace,
  onClearRecents,
  onClose,
}: MobileRoutePickerProps) {
  const originInputRef = useRef<HTMLInputElement | null>(null);
  const destInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      if (initialField === 'origin') originInputRef.current?.focus();
      else destInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, initialField]);

  const sortedLandmarks = useMemo(() => {
    const recentKeys = new Set(recentPlaces.map((r) => r.label.trim().toLowerCase()));
    return FSA_LANDMARKS.filter(
      (lm) => !recentKeys.has(lm.label.trim().toLowerCase())
    )
      .map((lm) => ({
        ...lm,
        dist: haversineMeters(referenceCenter.lat, referenceCenter.lon, lm.lat, lm.lon),
      }))
      .sort((a, b) => a.dist - b.dist);
  }, [recentPlaces, referenceCenter.lat, referenceCenter.lon]);

  if (!open) return null;

  const activeQuery = (activeField === 'origin' ? originText : destText).trim();

  const handleSelectAndAdvance = (
    field: 'origin' | 'destination',
    place: { label: string; subtitle?: string; lat: number; lon: number }
  ) => {
    onSelectPlace(field, place);
    // If the opposite field is still empty, focus it smoothly
    if (field === 'origin' && !destText.trim()) {
      onActiveFieldChange('destination');
      window.setTimeout(() => destInputRef.current?.focus(), 40);
    } else if (field === 'destination' && !originText.trim()) {
      onActiveFieldChange('origin');
      window.setTimeout(() => originInputRef.current?.focus(), 40);
    }
  };

  const handleInputKeyDown = (
    field: 'origin' | 'destination',
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key === 'Escape') {
      onClose();
      return;
    }
    if (e.key === 'Enter') {
      if (activeQuery && placeSuggestions.length > 0) {
        e.preventDefault();
        const top = placeSuggestions[0];
        handleSelectAndAdvance(field, {
          label: top.label,
          subtitle: top.subtitle,
          lat: top.lat,
          lon: top.lon,
        });
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Planejar rota"
      className="fixed inset-0 z-50 flex flex-col app-surface md:hidden"
    >
      {/* Top Bar */}
      <div className="flex shrink-0 items-center gap-2 border-b app-border app-card px-3 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Voltar"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" strokeWidth={1.75} />
        </button>
        <h2 className="text-sm font-semibold">Planejar rota</h2>
      </div>

      {/* Origin & Destination Inputs */}
      <div className="flex shrink-0 items-center gap-2 px-3 pb-3 pt-3">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div
            className={`flex items-center gap-2.5 rounded-xl border px-3 app-card transition-colors duration-150 ${
              activeField === 'origin' ? 'border-[var(--accent)]' : 'app-border'
            }`}
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--accent)]"
              aria-hidden="true"
            />
            <input
              ref={originInputRef}
              type="text"
              value={originText}
              onFocus={() => onActiveFieldChange('origin')}
              onChange={(e) => onOriginTextChange(e.target.value)}
              onKeyDown={(e) => handleInputKeyDown('origin', e)}
              placeholder="Origem"
              aria-label="Origem"
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:outline-none placeholder:text-[var(--text-muted)]"
            />
            {originText && (
              <button
                type="button"
                onClick={() => {
                  onClearOrigin();
                  onActiveFieldChange('origin');
                  originInputRef.current?.focus();
                }}
                aria-label="Limpar origem"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg app-text-muted cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            )}
          </div>

          <div
            className={`flex items-center gap-2.5 rounded-xl border px-3 app-card transition-colors duration-150 ${
              activeField === 'destination' ? 'border-[var(--accent)]' : 'app-border'
            }`}
          >
            <Flag
              className="h-4 w-4 shrink-0 app-amber-text"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              ref={destInputRef}
              type="text"
              value={destText}
              onFocus={() => onActiveFieldChange('destination')}
              onChange={(e) => onDestTextChange(e.target.value)}
              onKeyDown={(e) => handleInputKeyDown('destination', e)}
              placeholder="Para onde?"
              aria-label="Destino"
              className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none focus-visible:outline-none placeholder:text-[var(--text-muted)]"
            />
            {destText && (
              <button
                type="button"
                onClick={() => {
                  onClearDest();
                  onActiveFieldChange('destination');
                  destInputRef.current?.focus();
                }}
                aria-label="Limpar destino"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg app-text-muted cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onSwapEndpoints}
          aria-label="Inverter origem e destino"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border app-border app-subtle app-text-secondary transition-colors duration-150 app-hover cursor-pointer"
        >
          <ArrowUpDown className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Horizontal Shortcuts Strip */}
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b app-border px-3 pb-3 no-scrollbar">
        <button
          type="button"
          onClick={() => {
            onUseGpsForOrigin();
            if (!destText.trim()) {
              onActiveFieldChange('destination');
              window.setTimeout(() => destInputRef.current?.focus(), 60);
            }
          }}
          className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-medium transition-opacity duration-150 hover:opacity-90 cursor-pointer ${
            activeField === 'origin' && originText.trim() !== 'Minha localização'
              ? 'border-transparent app-accent-soft'
              : 'app-border app-card app-text-secondary'
          }`}
        >
          <Crosshair className="h-4 w-4" strokeWidth={1.75} />
          Minha localização
        </button>
        <button
          type="button"
          onClick={() => onPickOnMap(activeField)}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border app-border app-card px-3 py-1.5 text-xs font-medium transition-colors duration-150 app-hover cursor-pointer"
        >
          <MapPin className="h-4 w-4 app-text-secondary" strokeWidth={1.75} />
          Escolher no mapa
        </button>
        {favoriteStops.slice(0, 4).map((fav) => (
          <button
            key={fav.cod}
            type="button"
            onClick={() =>
              handleSelectAndAdvance(activeField, {
                label: formatTransitName(fav.nome),
                subtitle: `Parada #${fav.cod}`,
                lat: fav.lat,
                lon: fav.lon,
              })
            }
            className="inline-flex min-h-[36px] max-w-[180px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border app-border app-card px-3 py-1.5 text-xs font-medium transition-colors duration-150 app-hover cursor-pointer"
          >
            <Star className="h-3.5 w-3.5 shrink-0 app-fav-active" strokeWidth={1.75} />
            <span className="truncate">{formatTransitName(fav.nome)}</span>
          </button>
        ))}
      </div>

      {/* Scrollable Results / Recents / Landmarks */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))] custom-scroll">
        {activeQuery ? (
          loadingSuggestions ? (
            <div className="p-3">
              <ListSkeleton rows={5} />
            </div>
          ) : placeSuggestions.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm font-medium">Nenhum local encontrado</p>
              <p className="mt-1 text-xs app-text-muted">
                Tente outro bairro, rua ou escolha direto no mapa
              </p>
            </div>
          ) : (
            <ul className="divide-y app-border">
              {placeSuggestions.map((place) => {
                const dist = haversineMeters(
                  referenceCenter.lat,
                  referenceCenter.lon,
                  place.lat,
                  place.lon
                );
                return (
                  <li key={place.id}>
                    <button
                      type="button"
                      onClick={() =>
                        handleSelectAndAdvance(activeField, {
                          label: place.label,
                          subtitle: place.subtitle,
                          lat: place.lat,
                          lon: place.lon,
                        })
                      }
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 app-hover cursor-pointer"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          place.source === 'landmark'
                            ? 'app-accent-soft'
                            : 'app-subtle app-text-secondary'
                        }`}
                      >
                        <MapPin className="h-4 w-4" strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{place.label}</p>
                        <p className="truncate text-xs app-text-muted">{place.subtitle}</p>
                      </div>
                      <span className="font-signage shrink-0 text-right text-xs font-medium app-text-muted">
                        {formatDistance(dist)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : (
          <div className="flex flex-col">
            {recentPlaces.length > 0 && (
              <section>
                <div className="flex items-center justify-between px-4 pb-1.5 pt-3">
                  <h3 className="text-xs font-semibold app-text-muted">Recentes</h3>
                  <button
                    type="button"
                    onClick={onClearRecents}
                    className="text-xs font-medium app-accent-text hover:underline cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
                <ul className="divide-y app-border">
                  {recentPlaces.map((item) => {
                    const dist = haversineMeters(
                      referenceCenter.lat,
                      referenceCenter.lon,
                      item.lat,
                      item.lon
                    );
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectAndAdvance(activeField, {
                              label: item.label,
                              subtitle: item.subtitle,
                              lat: item.lat,
                              lon: item.lon,
                            })
                          }
                          className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 app-hover cursor-pointer"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl app-subtle app-text-secondary">
                            <Clock className="h-4 w-4" strokeWidth={1.75} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{item.label}</p>
                            <p className="truncate text-xs app-text-muted">{item.subtitle}</p>
                          </div>
                          <span className="font-signage shrink-0 text-right text-xs font-medium app-text-muted">
                            {formatDistance(dist)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {sortedLandmarks.length > 0 && (
            <section>
              <h3 className="px-4 pb-1.5 pt-4 text-xs font-semibold app-text-muted">
                Locais em Feira de Santana
              </h3>
              <ul className="divide-y app-border">
                {sortedLandmarks.map((lm) => (
                  <li key={lm.id}>
                    <button
                      type="button"
                      onClick={() =>
                        handleSelectAndAdvance(activeField, {
                          label: lm.label,
                          subtitle: 'Feira de Santana, BA',
                          lat: lm.lat,
                          lon: lm.lon,
                        })
                      }
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 app-hover cursor-pointer"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl app-accent-soft">
                        <MapPin className="h-4 w-4" strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{lm.label}</p>
                        <p className="truncate text-xs app-text-muted">Feira de Santana, BA</p>
                      </div>
                      <span className="font-signage shrink-0 text-right text-xs font-medium app-text-muted">
                        {formatDistance(lm.dist)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
