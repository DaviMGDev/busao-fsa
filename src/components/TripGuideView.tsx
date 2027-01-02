'use client';

import {
  ArrowLeft,
  Bell,
  BellOff,
  Bus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Footprints,
  MapPin,
  Navigation,
} from 'lucide-react';
import { formatActiveBusCount, formatTransitName } from '@/lib/format-transit';
import { ROUTE_COLORS, formatDistance } from '@/lib/fsa-places';
import type { BusLine, LineDetailsResponse, PlannedRoute, RouteLegBus } from '@/lib/types';
import RoutePlate from './ui/RoutePlate';

export interface TripGuideViewProps {
  route: PlannedRoute;
  stepIndex: number;
  onStepChange: (nextIdx: number) => void;
  activeLineDetails: LineDetailsResponse | null;
  loadingLine: boolean;
  dropOffAlertEnabled: boolean;
  onToggleDropOffAlert: (stopCod: number) => void;
  onOpenSchedules: (line: BusLine) => void;
  onClose: () => void;
  onFocusCoords: (lat: number, lon: number, zoom?: number) => void;
}

export default function TripGuideView({
  route,
  stepIndex,
  onStepChange,
  activeLineDetails,
  loadingLine,
  dropOffAlertEnabled,
  onToggleDropOffAlert,
  onOpenSchedules,
  onClose,
  onFocusCoords,
}: TripGuideViewProps) {
  const totalSteps = route.legs.length;
  const safeIdx = Math.max(0, Math.min(totalSteps - 1, stepIndex));
  const currentLeg = route.legs[safeIdx];
  const firstBus = route.legs.find((l): l is RouteLegBus => l.type === 'bus');

  const busColorIndex = route.legs
    .slice(0, safeIdx + 1)
    .filter((l) => l.type === 'bus').length - 1;
  const activeBusColor = ROUTE_COLORS[Math.max(0, busColorIndex) % ROUTE_COLORS.length];

  const liveVehicles =
    currentLeg.type === 'bus' &&
    activeLineDetails &&
    activeLineDetails.cod === currentLeg.codLinha
      ? activeLineDetails.veiculos
      : [];

  const handleGoStep = (next: number) => {
    const clamped = Math.max(0, Math.min(totalSteps - 1, next));
    onStepChange(clamped);
    const leg = route.legs[clamped];
    if (leg.type === 'walk' && leg.points.length > 0) {
      const target = leg.points[0];
      onFocusCoords(target[0], target[1], 16);
    } else if (leg.type === 'bus') {
      onFocusCoords(leg.boardStop.lat, leg.boardStop.lon, 15.6);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col app-surface">
      {/* Header */}
      <header className="flex shrink-0 items-center gap-2 border-b app-border app-card px-3 py-2.5">
        <button
          type="button"
          onClick={onClose}
          aria-label="Voltar às rotas"
          className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-card app-text-primary shadow-xs transition-colors duration-150 app-hover cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Navigation className="h-3.5 w-3.5 shrink-0 app-accent-text" strokeWidth={2} />
            <h2 className="truncate text-sm font-semibold leading-tight">
              Viagem guiada
            </h2>
          </div>
          <p className="font-signage truncate text-[11px] app-text-muted">
            Etapa {safeIdx + 1} de {totalSteps}
            {route.estimatedArrivalTime ? ` · Chegada ~${route.estimatedArrivalTime}` : ''}
          </p>
        </div>

        {firstBus && (
          <button
            type="button"
            onClick={() =>
              onOpenSchedules({ cod: firstBus.codLinha, sgl: firstBus.sgl, nom: firstBus.nom })
            }
            aria-label="Ver horários"
            title="Horários"
            className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-subtle app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Clock className="h-4 w-4" strokeWidth={1.75} />
          </button>
        )}
      </header>

      {/* Progress Bars */}
      <div className="flex shrink-0 gap-1 border-b app-border app-card px-3 py-2">
        {route.legs.map((leg, i) => {
          const done = i < safeIdx;
          const active = i === safeIdx;
          return (
            <button
              key={i}
              type="button"
              onClick={() => handleGoStep(i)}
              aria-label={`Ir para etapa ${i + 1}`}
              className={`h-1.5 flex-1 rounded-full transition-colors cursor-pointer ${
                active
                  ? leg.type === 'bus'
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--amber)]'
                  : done
                    ? 'bg-[var(--accent)]/50'
                    : 'bg-[var(--border-strong)]/40'
              }`}
            />
          );
        })}
      </div>

      {/* Current Step Hero Card */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3 custom-scroll">
        {currentLeg.type === 'walk' ? (
          <section className="flex flex-col gap-2.5 rounded-2xl border border-[var(--amber)]/50 app-card p-3.5 shadow-xs">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl app-walk-pill">
                <Footprints className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide app-text-muted">
                  Caminhada
                </p>
                <h3 className="text-base font-semibold leading-snug">
                  Caminhe até {formatTransitName(currentLeg.toLabel)}
                </h3>
                <p className="font-signage mt-1 text-xs app-text-secondary">
                  {formatDistance(currentLeg.distanceMeters)} · cerca de {currentLeg.durationMinutes} min a pé
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const target = currentLeg.points[currentLeg.points.length - 1];
                if (target) onFocusCoords(target[0], target[1], 16);
              }}
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border app-border app-subtle text-xs font-medium transition-colors app-hover cursor-pointer"
            >
              <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
              Ver destino no mapa
            </button>
          </section>
        ) : (
          <section className="flex flex-col gap-3 rounded-2xl border border-[var(--accent)] app-card p-3.5 shadow-xs">
            <div className="flex items-start gap-3">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                style={{ backgroundColor: activeBusColor }}
              >
                <Bus className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <RoutePlate sigla={currentLeg.sgl} variant="colored" color={activeBusColor} />
                  <span className="font-signage text-xs font-medium app-text-secondary">
                    ~{currentLeg.estimatedMinutes} min · {currentLeg.stopCount} paradas
                  </span>
                </div>
                <h3 className="mt-1 text-sm font-semibold leading-snug">
                  {formatTransitName(currentLeg.nom)}
                </h3>
                <p className="mt-0.5 flex items-center gap-1.5 text-[11px] app-text-muted">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      liveVehicles.length > 0 ? 'bg-emerald-500' : 'bg-[var(--text-muted)]'
                    }`}
                  />
                  {loadingLine
                    ? 'Buscando ônibus ao vivo…'
                    : liveVehicles.length > 0
                      ? `${formatActiveBusCount(liveVehicles.length)} no mapa`
                      : 'Sem GPS ao vivo neste momento'}
                </p>
              </div>
            </div>

            <div className="grid gap-1.5 rounded-xl app-subtle p-2.5 text-xs">
              <p className="truncate">
                <span className="app-text-muted">Embarque:</span>{' '}
                <strong className="font-medium">{formatTransitName(currentLeg.boardStop.nome)}</strong>
              </p>
              <p className="truncate">
                <span className="app-text-muted">Desembarque:</span>{' '}
                <strong className="font-medium">{formatTransitName(currentLeg.alightStop.nome)}</strong>
              </p>
              {currentLeg.transferWaitMinutes && safeIdx > 0 && (
                <p className="text-[11px] font-medium text-[var(--amber)]">
                  Espera segura ~{currentLeg.transferWaitMinutes} min para baldeação
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => onToggleDropOffAlert(currentLeg.alightStop.cod)}
              className={`inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                dropOffAlertEnabled
                  ? 'border-[var(--amber)] app-amber-soft'
                  : 'border-transparent app-accent-bg hover:opacity-95'
              }`}
            >
              {dropOffAlertEnabled ? (
                <>
                  <BellOff className="h-4 w-4" strokeWidth={1.75} />
                  Alerta de desembarque ativado (≤ 400 m)
                </>
              ) : (
                <>
                  <Bell className="h-4 w-4" strokeWidth={1.75} />
                  Me avisar perto de descer
                </>
              )}
            </button>
          </section>
        )}

        {/* Overview of All Steps */}
        <section className="flex flex-col gap-1.5">
          <p className="px-0.5 text-xs font-semibold app-text-muted">Resumo da viagem</p>
          <ol className="divide-y app-border overflow-hidden rounded-xl border app-card">
            {route.legs.map((leg, i) => {
              const active = i === safeIdx;
              return (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => handleGoStep(i)}
                    className={`flex min-h-[42px] w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                      active ? 'app-accent-soft font-semibold' : 'app-hover'
                    }`}
                  >
                    <span className="font-signage w-4 shrink-0 text-center text-[11px] app-text-muted">
                      {i + 1}
                    </span>
                    {leg.type === 'walk' ? (
                      <Footprints className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    ) : (
                      <Bus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {leg.type === 'walk'
                        ? `Caminhe ${formatDistance(leg.distanceMeters)} até ${formatTransitName(leg.toLabel)}`
                        : `${leg.sgl} · ${formatTransitName(leg.nom)}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      {/* Bottom Step Navigation */}
      <footer className="flex shrink-0 items-center gap-2 border-t app-border app-card p-3">
        <button
          type="button"
          disabled={safeIdx === 0}
          onClick={() => handleGoStep(safeIdx - 1)}
          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-xl border app-border app-subtle text-xs font-medium disabled:opacity-40 app-hover cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
          Anterior
        </button>
        {safeIdx < totalSteps - 1 ? (
          <button
            type="button"
            onClick={() => handleGoStep(safeIdx + 1)}
            className="inline-flex min-h-[42px] flex-[1.5] items-center justify-center gap-1 rounded-xl app-accent-bg text-xs font-semibold hover:opacity-95 cursor-pointer"
          >
            Próxima etapa
            <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[42px] flex-[1.5] items-center justify-center gap-1 rounded-xl app-accent-bg text-xs font-semibold hover:opacity-95 cursor-pointer"
          >
            Cheguei! Encerrar
          </button>
        )}
      </footer>
    </div>
  );
}
