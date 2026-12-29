import { describe, expect, it } from 'vitest';
import {
  formatActiveBusCount,
  formatLivePrevBadge,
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
      'R. Papa Joao XXIII, 559 - BR-324'
    );
    expect(formatTransitName('AV. GETULIO VARGAS (SAIDA)')).toBe(
      'Av. Getulio Vargas (Saída)'
    );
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
