import { describe, expect, it } from 'vitest';
// @ts-expect-error script .mjs do spike, sem tipos
import { consolidar } from './consolidarRegistro.mjs';

const base = (s1: object, s2: object) => ({
  registro: {
    S1: { resultado: 'pendente', aprovacao: 'pendente', latenciaMs: null, observacoes: '', ...s1 },
    S2: { resultado: 'pendente', aprovacao: 'pendente', latenciaMs: null, observacoes: '', ...s2 },
    S3: { resultado: 'nao-executado', aprovacao: 'pendente', latenciaMs: null, observacoes: '' },
    S4: { resultado: 'nao-executado', aprovacao: 'pendente', latenciaMs: null, observacoes: '' },
  },
  canaisPreservados: { inAppSse: true, emailWhatsapp: true },
});

describe('consolidarRegistro', () => {
  it('S1/S2 passadas = decidível; S3/S4 posteriores não bloqueiam', () => {
    const r = consolidar(base(
      { resultado: 'passou', aprovacao: 'aprovada', latenciaMs: 800 },
      { resultado: 'passou', aprovacao: 'pendente', latenciaMs: 1500 },
    ));
    expect(r.prontasParaDecisaoS1S2).toBe(true);
    expect(r.pendencias).toEqual([]);
  });

  it('pendente não é aprovado e aprovada sem passou é inconsistência', () => {
    const r = consolidar(base({ resultado: 'pendente', aprovacao: 'aprovada' }, {}));
    expect(r.prontasParaDecisaoS1S2).toBe(false);
    expect(r.pendencias).toEqual(['S1', 'S2']);
    expect(r.inconsistencias[0]).toContain('S1');
  });
});
