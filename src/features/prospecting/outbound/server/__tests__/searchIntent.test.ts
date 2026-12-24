import { describe, expect, it } from 'vitest';
import { parseSearchIntent, validateSearchIntent } from '../searchIntent.js';

/**
 * FIX-PROSPECCAO-25 (Squad H40) — só Base A sintética: radiusKm/limit em
 * branco (''/'  ') ou não-numéricos (true/[]) viravam Number(...) 0/1.
 * Raio '' bloqueava a busca como "raio zero" e limit '' virava 1 em vez do
 * padrão 3. Branco/não-numérico é ausência; negativo segue preservado para o
 * validator rejeitar.
 */
describe('parseSearchIntent — radiusKm/limit em branco não fingem valor', () => {
  it.each(['', '  ', true, [], {}])('radiusKm %j é ausente e não bloqueia', (radiusKm) => {
    const intent = parseSearchIntent({ query: 'clinicas', radiusKm });
    expect(intent.location.radiusKm).toBeUndefined();
    expect(intent.requestedFields).not.toContain('radiusKm');
    expect(validateSearchIntent(intent).valid).toBe(true);
  });

  it.each(['', '  ', true, []])('limit %j usa o padrão 3', (limit) => {
    expect(parseSearchIntent({ query: 'clinicas', limit }).targetCount).toBe(3);
  });

  it('valores reais seguem: raio string numérica, limit fracionário vira inteiro', () => {
    const intent = parseSearchIntent({ query: 'clinicas', radiusKm: ' 25 ', limit: 2.9 });
    expect(intent.location.radiusKm).toBe(25);
    expect(intent.requestedFields).toContain('radiusKm');
    expect(intent.targetCount).toBe(2);
  });

  it('raio negativo continua preservado para o validator rejeitar', () => {
    const intent = parseSearchIntent({ query: 'clinicas', radiusKm: -5 });
    expect(intent.location.radiusKm).toBe(-5);
    expect(validateSearchIntent(intent).valid).toBe(false);
  });
});
