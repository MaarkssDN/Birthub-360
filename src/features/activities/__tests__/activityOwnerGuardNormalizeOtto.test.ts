import { describe, expect, it } from 'vitest';
import { assertRealOwner } from '../domain/ownerGuard.js';

/**
 * FIX-AGENDA-31: o guard de owner fabricado comparava só trim+caixa —
 * "vendedor padrao" (sem acento), "Vendedor  1" (espaço duplo) e
 * "Enxame  de IA do Hub" passavam e gravavam o dono placeholder que a
 * lista existe para bloquear.
 */
describe('assertRealOwner — normalização de acento/espaçamento', () => {
  it('rejeita placeholder com variação cosmética', () => {
    for (const owner of [
      'vendedor padrao',
      'Vendedor  1',
      ' vendedor   generico ',
      'Enxame  de IA do Hub',
      'ENXAME DE IA BIRTH HUB 360',
    ]) {
      expect(() => assertRealOwner(owner), owner).toThrow(/não é um responsável real/);
    }
  });

  it('aceita responsável real, inclusive com acento e sobrenome parecido', () => {
    for (const owner of ['Maria Padrão', 'Vendedor Silva', 'Ana Generico Souza']) {
      expect(() => assertRealOwner(owner), owner).not.toThrow();
    }
  });
});
