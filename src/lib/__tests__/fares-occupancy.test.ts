import { describe, expect, it } from 'vitest';
import {
  formatBRL,
  getFareById,
  getNextFareId,
  inferVehicleType,
} from '../fares';
import {
  OCCUPANCY_TTL_MS,
  getActiveOccupancy,
  makeOccupancyKey,
  pruneExpiredReports,
} from '../occupancy';

describe('fares & vehicle classification', () => {
  it('formats BRL values with comma separator', () => {
    expect(formatBRL(5.4)).toBe('R$ 5,40');
    expect(formatBRL(2.7)).toBe('R$ 2,70');
    expect(formatBRL(5.9)).toBe('R$ 5,90');
  });

  it('cycles through cartao -> estudante -> especie -> cartao', () => {
    expect(getNextFareId('cartao')).toBe('estudante');
    expect(getNextFareId('estudante')).toBe('especie');
    expect(getNextFareId('especie')).toBe('cartao');
    expect(getFareById('estudante').value).toBe(2.7);
  });

  it('classifies BRT, micro, and standard vehicles accurately', () => {
    expect(inferVehicleType('BRT2', 'NOIDE / TERMINAL')).toBe('brt');
    expect(inferVehicleType('104', 'PARQUE IPE')).toBe('micro');
    expect(inferVehicleType('002', 'TERMINAL NORTE / SHOPPING')).toBe('padrao');
    expect(inferVehicleType('003', 'UEFS / TERMINAL CENTRAL')).toBe('padrao');
  });
});

describe('local occupancy reporting', () => {
  it('normalizes line sigla keys cleanly', () => {
    expect(makeOccupancyKey('003', '1042')).toBe('veh:3:1042');
    expect(makeOccupancyKey('003')).toBe('line:3');
  });

  it('prunes expired reports past 20 minutes TTL', () => {
    const now = 1_000_000_000;
    const reports = {
      [makeOccupancyKey('003', '1042')]: { level: 'livre' as const, updatedAt: now - 5 * 60_000 },
      [makeOccupancyKey('002')]: {
        level: 'lotado' as const,
        updatedAt: now - OCCUPANCY_TTL_MS - 1000,
      },
    };
    const pruned = pruneExpiredReports(reports, now);
    expect(getActiveOccupancy(pruned, '003', '1042', now)?.level).toBe('livre');
    expect(getActiveOccupancy(pruned, '002', undefined, now)).toBeNull();
  });
});
