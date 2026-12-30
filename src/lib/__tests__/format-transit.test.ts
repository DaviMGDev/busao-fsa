import { describe, expect, it } from 'vitest';
import {
  computeRouteTiming,
  findNextScheduleDeparture,
  formatActiveBusCount,
  formatLivePrevBadge,
  formatMinutesHHMM,
  formatTransitName,
} from '../format-transit';

describe('formatTransitName', () => {
  it('converts ALL-CAPS transit names to readable PT-BR Title Case while keeping acronyms', () => {
    expect(formatTransitName('UEFS DIRETA VIA TERMINAL NORTE / TERMINAL CENTRAL')).toBe(
      'UEFS Direta via Terminal Norte / Terminal Central'
    );
    expect(formatTransitName('ESTAÇÃO C. ALVES SENTIDO NOIDE')).toBe(
      'Estação C. Alves Sentido Noide'
    );
    expect(formatTransitName('PONTO DA OI')).toBe('Ponto da OI');
    expect(formatTransitName('JARDIM BRASIL VIA TERMINAL NOIDE/TERMINAL CENTRAL')).toBe(
      'Jardim Brasil via Terminal Noide/Terminal Central'
    );
  });

  it('preserves highways, Roman numerals and prepositions', () => {
    expect(formatTransitName('R. PAPA JOAO XXIII, 559 - BR-324')).toBe(
      'R. Papa João XXIII, 559 - BR-324'
    );
    expect(formatTransitName('AV. GETULIO VARGAS (SAIDA)')).toBe(
      'Av. Getúlio Vargas (Saída)'
    );
    expect(formatTransitName('ESTAÇÃO SHOPPING SENTIDO a. SENNA')).toBe(
      'Estação Shopping Sentido A. Senna'
    );
    expect(formatTransitName('CASEB,')).toBe('Caseb');
    expect(formatTransitName('Av. Transnordestina, 2660 - Parque Ipe, Feira de Santana')).toBe(
      'Av. Transnordestina, 2660 - Parque Ipê'
    );
    expect(formatTransitName('OLHOS DAGUA')).toBe("Olhos d'Água");
    expect(formatTransitName('   ')).toBe('');
  });
});

describe('formatLivePrevBadge', () => {
  it('cleans scheduled departures and minute labels', () => {
    expect(formatLivePrevBadge('SAÍDA: 11:00')).toBe('Saída 11:00');
    expect(formatLivePrevBadge('SAIDA:09:30')).toBe('Saída 09:30');
    expect(formatLivePrevBadge('2 Minutos')).toBe('2 min');
    expect(formatLivePrevBadge('1 Minuto')).toBe('1 min');
    expect(formatLivePrevBadge('Agora')).toBe('Agora');
  });
});

describe('formatActiveBusCount', () => {
  it('formats zero, singular and plural counts cleanly', () => {
    expect(formatActiveBusCount(0)).toBe('Sem GPS agora');
    expect(formatActiveBusCount(1)).toBe('1 ônibus ativo');
    expect(formatActiveBusCount(4)).toBe('4 ônibus ativos');
  });
});

describe('formatMinutesHHMM & findNextScheduleDeparture', () => {
  it('wraps minutes cleanly across midnight', () => {
    expect(formatMinutesHHMM(0)).toBe('00:00');
    expect(formatMinutesHHMM(19 * 60 + 25)).toBe('19:25');
    expect(formatMinutesHHMM(24 * 60 + 15)).toBe('00:15');
    expect(formatMinutesHHMM(-10)).toBe('23:50');
  });

  it('picks the next upcoming departure for the matching day type and wraps to earliest if past last bus', () => {
    const qros = [
      { tipoDia: 'DIAS ÚTEIS', horario: '05:30' },
      { tipoDia: 'DIAS ÚTEIS', horario: '18:55' },
      { tipoDia: 'DIAS ÚTEIS', horario: '19:40' },
      { tipoDia: 'DOMINGO', horario: '07:00' },
      { tipoDia: 'DOMINGO', horario: '20:00' },
    ];
    expect(findNextScheduleDeparture(qros, 19 * 60, 2)).toBe('19:40');
    expect(findNextScheduleDeparture(qros, 23 * 60, 2)).toBe('05:30');
    expect(findNextScheduleDeparture(qros, 8 * 60, 0)).toBe('20:00');
    expect(findNextScheduleDeparture([], 10 * 60, 1)).toBeNull();
  });
});

describe('computeRouteTiming', () => {
  it('recommends leaving just in time for scheduled departure >15 min away (SAÍDA 19:00 at 18:20)', () => {
    const res = computeRouteTiming({
      baseStartMin: 18 * 60 + 20,
      initialWalkMin: 3,
      restOfTripMinutes: 19,
      transferWaitMinutes: 0,
      hasBus: true,
      scheduledDepartureHHMM: '19:00',
    });
    expect(res.isNextDay).toBe(false);
    expect(res.estimatedDepartureTime).toBe('18:57'); // leave just in time to walk 3 min
    expect(res.estimatedArrivalTime).toBe('19:19'); // 19:00 + 19
    expect(res.totalMinutes).toBe(22); // 3 + 19 (no pointless 37-min curb wait)
  });

  it('shifts departure and arrival cleanly for next-day QRO fallback (05:50 at 18:20)', () => {
    const res = computeRouteTiming({
      baseStartMin: 18 * 60 + 20,
      initialWalkMin: 3,
      restOfTripMinutes: 19,
      transferWaitMinutes: 0,
      hasBus: true,
      scheduledDepartureHHMM: '05:50',
    });
    expect(res.isNextDay).toBe(true);
    expect(res.estimatedDepartureTime).toBe('05:47');
    expect(res.estimatedArrivalTime).toBe('06:09');
    expect(res.totalMinutes).toBe(22);
  });

  it('returns direct walk time without bus wait for walk-only routes', () => {
    const res = computeRouteTiming({
      baseStartMin: 18 * 60,
      initialWalkMin: 12,
      restOfTripMinutes: 0,
      transferWaitMinutes: 0,
      hasBus: false,
    });
    expect(res.totalMinutes).toBe(12);
    expect(res.estimatedDepartureTime).toBe('18:00');
    expect(res.estimatedArrivalTime).toBe('18:12');
  });
});
