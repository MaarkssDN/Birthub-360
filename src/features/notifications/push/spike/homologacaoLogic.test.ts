import { describe, expect, it } from 'vitest';
import { aprovar, podeAprovar, registroVazio, resumo } from './homologacaoLogic.js';

describe('homologação progressiva Web Push', () => {
  it('S1/S2 imediatas, S3/S4 posteriores; tudo nasce pendente', () => {
    const r = registroVazio();
    expect(resumo(r).S1).toContain('imediata');
    expect(resumo(r).S4).toContain('posterior');
    expect(Object.values(r).every((p) => p.aprovacao === 'pendente')).toBe(true);
  });

  it('aprovação é independente: S1 aprovada não aprova S2/S4', () => {
    let r = registroVazio();
    r = { ...r, S1: { ...r.S1, resultado: 'passou' } };
    r = aprovar(r, 'S1', 'aprovada');
    expect(r.S1.aprovacao).toBe('aprovada');
    expect(r.S2.aprovacao).toBe('pendente');
    expect(podeAprovar(r, 'S4')).toBe(false);
    expect(() => aprovar(r, 'S4', 'aprovada')).toThrow('própria plataforma');
  });
});
