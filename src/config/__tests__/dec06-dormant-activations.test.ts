import { describe, expect, it } from 'vitest';
import {
  DEC06_DORMANT_ITEMS,
  getDec06Item,
  isDec06ActivationAllowed,
} from '../dec06-dormant-activations.js';

describe('DEC-06 — ativações dormentes (verdade de estado)', () => {
  it('registra os 25 itens nominais: 4 aceites visuais, 10 ativações, 11 mobile', () => {
    expect(DEC06_DORMANT_ITEMS).toHaveLength(25);
    const byKind = (kind: string) => DEC06_DORMANT_ITEMS.filter((i) => i.kind === kind);
    expect(byKind('aceite-visual')).toHaveLength(4);
    expect(byKind('ativacao')).toHaveLength(10);
    expect(byKind('mobile')).toHaveLength(11);
  });

  it('IDs são únicos e cada item tem dono, estado dormente e pré-condições', () => {
    const ids = DEC06_DORMANT_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of DEC06_DORMANT_ITEMS) {
      expect(entry.owner.trim()).not.toBe('');
      expect(entry.preconditions.trim()).not.toBe('');
      expect(['dormente', 'bloqueado', 'aguardando-aceite']).toContain(entry.state);
    }
  });

  it('nenhum item pode ser ativado por código, nem ID desconhecido', () => {
    for (const entry of DEC06_DORMANT_ITEMS) {
      expect(isDec06ActivationAllowed(entry.id)).toBe(false);
    }
    expect(isDec06ActivationAllowed('DEC06-INEXISTENTE')).toBe(false);
    expect(getDec06Item('DEC06-INEXISTENTE')).toBeUndefined();
  });

  it('itens que tocam produção/credencial seguem bloqueados ou dormentes', () => {
    expect(getDec06Item('DEC06-AV-01')?.state).toBe('bloqueado'); // divulgação landing
    expect(getDec06Item('DEC06-AT-09')?.state).toBe('bloqueado'); // deploy produção
    expect(getDec06Item('DEC06-MOB-01')?.state).toBe('bloqueado'); // endpoint produção
    expect(getDec06Item('DEC06-AT-06')?.preconditions).toContain('sintética');
  });
});
