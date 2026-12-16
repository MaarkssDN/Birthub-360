import { describe, expect, it } from 'vitest';
import { MetricasPush } from './pushMetricas.js';

describe('métricas Web Push sem PII', () => {
  it('conta por plataforma/severidade/desfecho, sem identificador', () => {
    const m = new MetricasPush();
    m.registrar({ plataforma: 'S1', severidade: 'P1', desfecho: 'aceito-push-service' });
    m.registrar({ plataforma: 'S1', severidade: 'P1', desfecho: 'aceito-push-service' });
    m.registrar({ plataforma: 'S2', severidade: 'P0', desfecho: 'revogada-morta' });
    m.registrar({ plataforma: 'S2', severidade: 'P2', desfecho: 'suprimido-elegibilidade' });
    expect(m.snapshot()).toEqual({
      'S1|P1|aceito-push-service': 2,
      'S2|P0|revogada-morta': 1,
      'S2|P2|suprimido-elegibilidade': 1,
    });
    expect(JSON.stringify(m.snapshot())).not.toMatch(/endpoint|usuario|organizacao/i);
  });

  it('taxa de aceite exclui suprimidos e é null sem tentativas', () => {
    const m = new MetricasPush();
    expect(m.taxaAceite()).toBeNull();
    m.registrar({ plataforma: 'S1', severidade: 'P1', desfecho: 'suprimido-elegibilidade' });
    expect(m.taxaAceite()).toBeNull();
    m.registrar({ plataforma: 'S1', severidade: 'P1', desfecho: 'aceito-push-service' });
    m.registrar({ plataforma: 'S1', severidade: 'P1', desfecho: 'falha-transitoria' });
    expect(m.taxaAceite()).toBe(0.5);
  });
});
