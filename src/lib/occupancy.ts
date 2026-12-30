export type OccupancyLevel = 'livre' | 'em_pe' | 'lotado';

export interface OccupancyReport {
  level: OccupancyLevel;
  updatedAt: number; // epoch ms
}

export type OccupancyMap = Record<string, OccupancyReport>;

export const OCCUPANCY_STORAGE_KEY = 'busao_fsa_occupancy_v1';
export const OCCUPANCY_TTL_MS = 20 * 60 * 1000; // 20 min

export const OCCUPANCY_META: Record<
  OccupancyLevel,
  { label: string; shortLabel: string; dotClass: string; badgeClass: string }
> = {
  livre: {
    label: 'Assentos livres',
    shortLabel: 'Livre',
    dotClass: 'bg-emerald-500',
    badgeClass: 'app-badge-direct',
  },
  em_pe: {
    label: 'Em pé',
    shortLabel: 'Em pé',
    dotClass: 'bg-amber-500',
    badgeClass: 'app-badge-warn',
  },
  lotado: {
    label: 'Lotado',
    shortLabel: 'Lotado',
    dotClass: 'bg-red-500',
    badgeClass: 'app-badge-error',
  },
};

export function makeOccupancyKey(sgl: string, vehicleNum?: string): string {
  const cleanSgl = sgl.trim().toUpperCase().replace(/^0+/, '') || '0';
  const cleanVeh = (vehicleNum ?? '').trim();
  return cleanVeh ? `veh:${cleanSgl}:${cleanVeh}` : `line:${cleanSgl}`;
}

export function pruneExpiredReports(
  map: OccupancyMap,
  now = Date.now()
): OccupancyMap {
  const next: OccupancyMap = {};
  for (const [k, v] of Object.entries(map)) {
    if (
      v &&
      (v.level === 'livre' || v.level === 'em_pe' || v.level === 'lotado') &&
      typeof v.updatedAt === 'number' &&
      now - v.updatedAt >= 0 &&
      now - v.updatedAt < OCCUPANCY_TTL_MS
    ) {
      next[k] = v;
    }
  }
  return next;
}

export function getActiveOccupancy(
  map: OccupancyMap,
  sgl: string,
  vehicleNum?: string,
  now = Date.now()
): OccupancyReport | null {
  const pruned = pruneExpiredReports(map, now);
  if (vehicleNum) {
    const exact = pruned[makeOccupancyKey(sgl, vehicleNum)];
    if (exact) return exact;
  }
  return pruned[makeOccupancyKey(sgl)] ?? null;
}

export function loadOccupancyFromStorage(now = Date.now()): OccupancyMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(OCCUPANCY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as OccupancyMap;
    if (!parsed || typeof parsed !== 'object') return {};
    return pruneExpiredReports(parsed, now);
  } catch {
    return {};
  }
}

export function saveOccupancyReport(
  current: OccupancyMap,
  sgl: string,
  level: OccupancyLevel,
  vehicleNum?: string,
  now = Date.now()
): OccupancyMap {
  const pruned = pruneExpiredReports(current, now);
  const report: OccupancyReport = { level, updatedAt: now };
  const next: OccupancyMap = {
    ...pruned,
    [makeOccupancyKey(sgl)]: report,
  };
  if (vehicleNum) {
    next[makeOccupancyKey(sgl, vehicleNum)] = report;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(OCCUPANCY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  return next;
}

export function formatOccupancyAge(updatedAt: number, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - updatedAt) / 60000));
  if (mins < 1) return 'agora';
  return `há ${mins} min`;
}
