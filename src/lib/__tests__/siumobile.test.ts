import { describe, expect, it } from 'vitest';
import {
  normSigla,
  parsePredictionTime,
  parsePythonDictObject,
  stripJsonp,
} from '../siumobile';

describe('siumobile helpers', () => {
  it('strips JSONP wrapper correctly', () => {
    const raw = 'retornoJSON({"sucesso":true,"items":[1,2]})';
    expect(stripJsonp(raw)).toBe('{"sucesso":true,"items":[1,2]}');
    expect(stripJsonp('{"plain":true}')).toBe('{"plain":true}');
  });

  it('normalizes line codes stripping leading zeros', () => {
    expect(normSigla('003')).toBe('3');
    expect(normSigla('074a')).toBe('74A');
    expect(normSigla('000')).toBe('0');
    expect(normSigla('')).toBe('0');
  });

  it('parses TACOM single-quoted Python dict strings', () => {
    const parsed = parsePythonDictObject(
      "{'cod':'8','sgl':'003','nom':'UEFS DIRETA / TERMINAL CENTRAL'}"
    );
    expect(parsed).toEqual({
      cod: '8',
      sgl: '003',
      nom: 'UEFS DIRETA / TERMINAL CENTRAL',
    });
  });

  it('parses arrival prediction text variants', () => {
    expect(parsePredictionTime('6 Minutos')).toEqual({
      minutes: 6,
      departureTime: null,
    });
    expect(parsePredictionTime('SAÍDA: 17:40')).toEqual({
      minutes: null,
      departureTime: '17:40',
    });
    expect(parsePredictionTime('Chegando')).toEqual({
      minutes: 0,
      departureTime: null,
    });
  });
});
