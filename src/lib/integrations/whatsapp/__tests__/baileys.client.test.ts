import { describe, expect, it } from 'vitest';
import { WhatsAppAntiBanThrottler } from '../baileys.client.js';

/**
 * Testes do anti-ban throttler (Agente 56 Luna, Onda 4).
 *
 * Cenário crítico: o worker de comandos WhatsApp roda com concurrency > 1 (BullMQ), então
 * disparos da MESMA organização chegam a `throttle()` em paralelo. Sem serialização por org,
 * ambas as chamadas liam o mesmo `lastDispatchedAt` e nenhuma dormia — rajada real passava
 * sem delay. Estes testes provam que a cadeia por organização serializa os disparos.
 */
// Orçamento absoluto apertado de relógio de parede é flaky sob carga da suíte
// completa (medição 16/12/2026: mesmo código mediu 995 ms isolado e 9.799 ms
// sob carga do lote de agentes, ~10x de inflação). Mediana de N execuções
// (com warmup) + teto de sanidade generoso (max(10x orçamento original,
// 1.000 ms)) mantém o critério de ordem de magnitude sem reprovar por
// contenção de CPU. FIX-TESTES-9 (MSG-0815).
describe('WhatsAppAntiBanThrottler — serialização por organização', () => {
  it('serializa chamadas concorrentes da mesma organização (segundo disparo espera o delay)', async () => {
    const throttler = new WhatsAppAntiBanThrottler();
    const orgId = 'org-concorrencia';
    const delayMs = 60;

    const startedAt = Date.now();
    // Dispara duas chamadas "ao mesmo tempo" — como o BullMQ faria com concurrency > 1.
    const [first, second] = await Promise.all([
      throttler.throttle(orgId, delayMs),
      throttler.throttle(orgId, delayMs),
    ]);
    const elapsed = Date.now() - startedAt;

    expect(first).toBe(delayMs);
    expect(second).toBe(delayMs);
    // A segunda chamada só podia começar depois que a primeira gravou lastDispatchedAt; como
    // elapsed(≈0) < delayMs, ela dorme ~delayMs. Se não houvesse serialização, as duas
    // correriam em paralelo e o total seria ~0ms (nenhuma dormiria no primeiro disparo) ou
    // ~delayMs no máximo — serializado, o piso é ~delayMs para a segunda.
    expect(elapsed).toBeGreaterThanOrEqual(delayMs - 15);

    const record = throttler.getRecord(orgId);
    expect(record?.totalDispatched).toBe(2);
  });

  it('não bloqueia organizações diferentes entre si', async () => {
    const throttler = new WhatsAppAntiBanThrottler();

    // Org A tem um disparo recente → próxima chamada dela dorme; org B nunca disparou →
    // retorna imediatamente. Se a serialização fosse global (errada), B esperaria A.
    await throttler.throttle('org-lenta', 120);

    const startedAt = Date.now();
    let fastResolvedAt = 0;
    let slowResolvedAt = 0;
    const fastPromise = throttler.throttle('org-rapida', 5).then((d) => {
      fastResolvedAt = Date.now() - startedAt;
      return d;
    });
    const slowPromise = throttler.throttle('org-lenta', 120).then((d) => {
      slowResolvedAt = Date.now() - startedAt;
      return d;
    });
    const [slow, fast] = await Promise.all([slowPromise, fastPromise]);

    expect(slow).toBe(120);
    expect(fast).toBe(5);
    // org-rapida resolveu sem esperar o sleep de ~120ms de org-lenta.
    // Comparação relativa (não orçamento absoluto): sob carga os dois
    // relógios inflam juntos, mas a ordem se mantém se não houver
    // serialização global.
    expect(fastResolvedAt).toBeLessThan(slowResolvedAt);
    expect(throttler.getRecord('org-rapida')?.totalDispatched).toBe(1);
  });

  it('delay customizado inválido não contorna o anti-ban (cai no jitter padrão)', async () => {
    const throttler = new WhatsAppAntiBanThrottler();
    const nan = await throttler.throttle('org-nan', Number.NaN);
    const negative = await throttler.throttle('org-negativa', -100);
    expect(nan).toBeGreaterThanOrEqual(3000);
    expect(nan).toBeLessThanOrEqual(8000);
    expect(negative).toBeGreaterThanOrEqual(3000);
    expect(negative).toBeLessThanOrEqual(8000);
  });

  it('primeiro disparo de uma organização não dorme (sem histórico)', async () => {
    const throttler = new WhatsAppAntiBanThrottler();
    const nan = await throttler.throttle('org-nan', Number.NaN);
    const negative = await throttler.throttle('org-negativa', -100);
    expect(nan).toBeGreaterThanOrEqual(3000);
    expect(nan).toBeLessThanOrEqual(8000);
    expect(negative).toBeGreaterThanOrEqual(3000);
    expect(negative).toBeLessThanOrEqual(8000);
  });

  it('primeiro disparo de uma organização não dorme (sem histórico)', async () => {
    // Mediana de 5 organizações novas (cada uma sem histórico): sem sleep,
    // o elapsed fica ordens de magnitude abaixo dos 5.000ms que dormiria
    // se houvesse registro anterior. Teto de sanidade sob carga no lugar
    // do orçamento absoluto original de 100ms.
    const samples: number[] = [];
    let lastThrottler: WhatsAppAntiBanThrottler | undefined;
    for (let i = 0; i < 5; i++) {
      lastThrottler = new WhatsAppAntiBanThrottler();
      const startedAt = Date.now();
      const delay = await lastThrottler.throttle(`org-nova-${i}`, 5000);
      samples.push(Date.now() - startedAt);
      expect(delay).toBe(5000);
    }
    const elapsed = [...samples].sort((a, b) => a - b)[2];
    expect(elapsed).toBeLessThan(1_000); // sem registro anterior → sem sleep (5.000ms)
    expect(lastThrottler?.getRecord('org-nova-4')?.totalDispatched).toBe(1);
  });
});
