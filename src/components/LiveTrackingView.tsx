'use client';

import {
  Accessibility,
  ArrowLeft,
  Bell,
  BellOff,
  Clock,
  MapPin,
  X,
} from 'lucide-react';
import {
  type FareId,
  getVehicleImageSrc,
  getVehicleLabel,
  inferVehicleType,
} from '@/lib/fares';
import { formatActiveBusCount, formatTransitName } from '@/lib/format-transit';
import { formatDistance, haversineMeters } from '@/lib/fsa-places';
import {
  OCCUPANCY_META,
  type OccupancyLevel,
  type OccupancyMap,
  formatOccupancyAge,
  getActiveOccupancy,
} from '@/lib/occupancy';
import type { BusLine, LineDetailsResponse } from '@/lib/types';
import FareBar from './ui/FareBar';
import { ListSkeleton } from './ui/Feedback';
import RoutePlate from './ui/RoutePlate';

export interface LiveTrackingViewProps {
  line: BusLine;
  lineDetails: LineDetailsResponse | null;
  loading: boolean;
  selectedVehicleNum: string | null;
  onSelectVehicle: (vehNum: string | null) => void;
  targetStopCod: number | null;
  onSelectTargetStop: (cod: number | null) => void;
  dropOffAlertEnabled: boolean;
  onToggleDropOffAlert: () => void;
  fareId: FareId;
  onFareChange: (id: FareId) => void;
  occupancyReports: OccupancyMap;
  onReportOccupancy: (sgl: string, level: OccupancyLevel, vehNum?: string) => void;
  onOpenSchedules: (line: BusLine) => void;
  onClose: () => void;
  onFocusVehicle: (lat: number, lon: number) => void;
  userLocation?: { lat: number; lon: number } | null;
}

const OCCUPANCY_LEVELS: OccupancyLevel[] = ['livre', 'em_pe', 'lotado'];

export function LiveTrackingView({
  line,
  lineDetails,
  loading,
  selectedVehicleNum,
  onSelectVehicle,
  targetStopCod,
  onSelectTargetStop,
  dropOffAlertEnabled,
  onToggleDropOffAlert,
  fareId,
  onFareChange,
  occupancyReports,
  onReportOccupancy,
  onOpenSchedules,
  onClose,
  onFocusVehicle,
  userLocation,
}: LiveTrackingViewProps) {
  const vehicles = lineDetails?.veiculos ?? [];
  const stops = lineDetails?.paradas ?? [];
  const vehicleKind = inferVehicleType(line.sgl, line.nom);
  const activeOccupancy = getActiveOccupancy(
    occupancyReports,
    line.sgl,
    selectedVehicleNum ?? undefined
  );
  const targetStop =
    targetStopCod !== null ? stops.find((s) => s.cod === targetStopCod) ?? null : null;
  const targetStopDistance =
    targetStop && userLocation
      ? haversineMeters(userLocation.lat, userLocation.lon, targetStop.lat, targetStop.lon)
      : null;

  return (
    <div className="flex h-full min-h-0 flex-col app-surface">
      {/* Header */}
      <header className="flex shrink-0 items-center gap-2 border-b app-border app-card px-3 py-2.5">
        <button
          type="button"
          onClick={onClose}
          aria-label="Voltar"
          className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-card app-text-primary shadow-xs transition-colors duration-150 app-hover cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
        </button>

        <RoutePlate sigla={line.sgl} variant="dark" />

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold leading-tight">
            {formatTransitName(line.nom)}
          </h2>
          <p className="font-signage truncate text-[11px] app-text-muted">
            {selectedVehicleNum
              ? `Carro nº ${selectedVehicleNum}`
              : getVehicleLabel(vehicleKind)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenSchedules(line)}
          aria-label="Ver horários"
          title="Horários"
          className="flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border app-border app-subtle app-text-secondary transition-colors duration-150 app-hover hover:text-[var(--text-primary)] cursor-pointer"
        >
          <Clock className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </header>

      {/* Scrollable Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3 custom-scroll">
        {/* Vehicle Status Strip */}
        <section className="flex flex-col gap-2.5 rounded-xl border app-border app-card p-3">
          <div className="flex items-center gap-3">
            <div className="bus-render-frame shrink-0 overflow-hidden rounded-lg p-1.5">
              <img
                src={getVehicleImageSrc(vehicleKind)}
                alt={getVehicleLabel(vehicleKind)}
                className="bus-render-img h-9 w-16"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    vehicles.length > 0 ? 'bg-emerald-500' : 'bg-[var(--text-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold">
                  {loading && !lineDetails
                    ? 'Localizando veículos…'
                    : vehicles.length > 0
                      ? formatActiveBusCount(vehicles.length)
                      : 'Nenhum veículo com GPS agora'}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] app-text-muted">
                {getVehicleLabel(vehicleKind)}
                {lineDetails?.horaConsulta ? ` · Atualizado ${lineDetails.horaConsulta}` : ''}
              </p>
            </div>
          </div>

          {lineDetails && vehicles.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg app-subtle px-2.5 py-2">
              <span className="text-[11px] app-text-muted">
                Sem ônibus transmitindo GPS no momento.
              </span>
              <button
                type="button"
                onClick={() => onOpenSchedules(line)}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border app-border app-card px-2.5 text-xs font-medium app-accent-text transition-colors duration-150 app-hover cursor-pointer"
              >
                <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                Ver horários da linha
              </button>
            </div>
          ) : vehicles.length > 0 ? (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
              {vehicles.map((veh) => {
                const isSelected = selectedVehicleNum === veh.numVeicGestor;
                return (
                  <button
                    key={veh.numVeicGestor}
                    type="button"
                    onClick={() => {
                      onSelectVehicle(veh.numVeicGestor);
                      onFocusVehicle(veh.lat, veh.lon);
                    }}
                    className={`font-signage inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                      isSelected
                        ? 'border-transparent app-accent-bg'
                        : 'app-border app-subtle app-text-secondary app-hover'
                    }`}
                  >
                    <span>Carro nº {veh.numVeicGestor}</span>
                    {veh.acessivel && (
                      <Accessibility
                        role="img"
                        className="h-3.5 w-3.5"
                        strokeWidth={1.75}
                        aria-label="Veículo acessível"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}
        </section>

        {/* 1-tap Occupancy Voter */}
        <section className="flex flex-col gap-2 rounded-xl border app-border app-card p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold">Marcar lotação (só neste aparelho)</h3>
            {activeOccupancy && (
              <span className="font-signage text-[11px] app-text-muted">
                Reportado {formatOccupancyAge(activeOccupancy.updatedAt)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {OCCUPANCY_LEVELS.map((level) => {
              const meta = OCCUPANCY_META[level];
              const isActive = activeOccupancy?.level === level;
              return (
                <button
                  key={level}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() =>
                    onReportOccupancy(line.sgl, level, selectedVehicleNum ?? undefined)
                  }
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? `${meta.badgeClass} border-current`
                      : 'app-border app-subtle app-text-secondary app-hover'
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${meta.dotClass}`}
                    aria-hidden="true"
                  />
                  <span>{meta.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] app-text-muted">
            Expira em 20 min · não é compartilhado online
          </p>
        </section>

        {/* Drop-off Alert Toggle */}
        <section
          className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors duration-150 ${
            dropOffAlertEnabled && targetStop
              ? 'border-[var(--amber)] app-amber-soft'
              : 'app-border app-card'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <span
              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                dropOffAlertEnabled ? 'bg-amber-700 text-white' : 'app-subtle app-text-secondary'
              }`}
              aria-hidden="true"
            >
              {dropOffAlertEnabled ? (
                <Bell className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <BellOff className="h-4 w-4" strokeWidth={1.75} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold leading-snug">Avisar antes de descer</p>
              {targetStop ? (
                <p className="mt-0.5 truncate text-[11px] opacity-85">
                  {formatTransitName(targetStop.nome)}{' '}
                  <span className="font-signage">#{targetStop.cod}</span>
                  {targetStopDistance !== null && (
                    <span className="font-signage">
                      {' '}
                      · ~{formatDistance(targetStopDistance)} em linha reta
                    </span>
                  )}
                </p>
              ) : (
                <p className="mt-0.5 text-[11px] app-text-muted">
                  Toque em uma parada abaixo para escolher onde descer
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={dropOffAlertEnabled}
            aria-label="Avisar antes de descer"
            onClick={onToggleDropOffAlert}
            className="inline-flex min-h-[40px] min-w-[48px] shrink-0 items-center justify-center rounded-full cursor-pointer"
          >
            <span
              className={`inline-flex h-7 w-12 items-center rounded-full p-[3px] transition-colors duration-150 ${
                dropOffAlertEnabled
                  ? 'bg-[var(--accent)]'
                  : 'bg-[var(--border-strong)]'
              }`}
            >
              <span
                className={`h-[22px] w-[22px] rounded-full bg-white shadow-sm transition-transform duration-150 ${
                  dropOffAlertEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </section>

        {/* Vertical Stop Timeline */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold">Paradas da linha</h3>
              {stops.length > 0 && (
                <span className="font-signage rounded-md app-subtle px-1.5 py-0.5 text-[11px] app-text-secondary">
                  {stops.length}
                </span>
              )}
            </div>
            {targetStopCod !== null && (
              <button
                type="button"
                onClick={() => onSelectTargetStop(null)}
                className="inline-flex items-center gap-1 text-[11px] font-medium app-accent-text hover:underline cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
                Limpar destino
              </button>
            )}
          </div>

          {loading && stops.length === 0 ? (
            <ListSkeleton rows={5} />
          ) : stops.length === 0 ? (
            <div className="rounded-xl border app-border app-card px-4 py-6 text-center">
              <MapPin className="mx-auto h-5 w-5 app-text-muted" strokeWidth={1.75} />
              <p className="mt-1.5 text-xs app-text-muted">
                Nenhuma parada carregada para esta linha.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border app-border app-card px-2 py-2">
              <ol className="flex flex-col">
                {stops.map((stop, idx) => {
                  const isFirst = idx === 0;
                  const isLast = idx === stops.length - 1;
                  const isTarget = targetStopCod === stop.cod;
                  const dist = userLocation
                    ? haversineMeters(userLocation.lat, userLocation.lon, stop.lat, stop.lon)
                    : null;

                  return (
                    <li key={`${stop.cod}-${idx}`}>
                      <button
                        type="button"
                        onClick={() => onSelectTargetStop(isTarget ? null : stop.cod)}
                        className={`flex w-full items-stretch gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 cursor-pointer ${
                          isTarget ? 'app-amber-soft' : 'app-hover'
                        }`}
                      >
                        <div className="flex w-5 shrink-0 flex-col items-center">
                          <span
                            className={`w-0.5 flex-1 ${
                              isFirst ? 'bg-transparent' : 'bg-[var(--border-strong)]'
                            }`}
                          />
                          <span
                            className={`my-0.5 shrink-0 rounded-full transition-all duration-150 ${
                              isTarget
                                ? 'h-3.5 w-3.5 bg-[var(--amber)] ring-4 ring-[var(--amber-soft)]'
                                : isFirst
                                  ? 'h-3 w-3 bg-[var(--accent)]'
                                  : isLast
                                    ? 'h-3 w-3 bg-[var(--plate-dark-bg)]'
                                    : 'h-2.5 w-2.5 border-2 border-[var(--accent)] bg-[var(--surface-card)]'
                            }`}
                          />
                          <span
                            className={`w-0.5 flex-1 ${
                              isLast ? 'bg-transparent' : 'bg-[var(--border-strong)]'
                            }`}
                          />
                        </div>

                        <div className="flex min-w-0 flex-1 items-center justify-between gap-2 py-1">
                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-xs leading-snug ${
                                isTarget || isFirst || isLast ? 'font-semibold' : 'font-medium'
                              }`}
                            >
                              {formatTransitName(stop.nome)}
                            </p>
                            <p className="font-signage text-[11px] app-text-muted">
                              #{stop.cod}
                              {dist !== null ? ` · ${formatDistance(dist)} de você` : ''}
                            </p>
                          </div>

                          {isTarget && (
                            <span className="shrink-0 rounded-md bg-amber-700 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              Descer
                            </span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </section>
      </div>

      {/* Footer */}
      <footer className="flex shrink-0 items-center justify-start gap-2 border-t app-border app-card px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <FareBar fareId={fareId} onFareChange={onFareChange} mode="cycle" />
      </footer>
    </div>
  );
}

export default LiveTrackingView;
