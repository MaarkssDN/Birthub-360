import { describe, expect, it } from 'vitest';
import { DomainEventOutboxConfigError, resolveDomainEventOutboxMode } from '../../../src/lib/queue/outbox/outboxMode.js';
// R-05 / U-02 (2026-12-08): imports ESTÁTICOS, não dinâmicos dentro dos testes.
// Motivo (causa raiz medida, não mascaramento): `src/shared/di/setup.ts` é o
// composition root — importa estaticamente o grafo inteiro da aplicação
// (todos os UseCases + repositórios Prisma + Controllers). Quando esse módulo
// era importado com `await import()` DENTRO do teste `setupDI`, o custo de
// transformar+importar o grafo (~10 s de transform; teste medido em
// 13.894 ms, 15.021 ms e 15.897 ms em VM ociosa, load 0,77–1,49) caía dentro
// do testTimeout de 15 s — margem zero mesmo sem contenção. O comportamento
// assertado (registro síncrono da UoW) leva <1 ms com os módulos carregados;
// o que estourava o timeout era carga de módulo, não o comportamento sob
// teste. O import estático move esse custo para a fase de import do arquivo
// (fora do timeout do teste, como em todos os demais arquivos da suíte),
// sem alterar nenhum timeout, nenhum assert e nenhuma asserção. `setup.ts`
// não tem efeito colateral em top-level (setupDI() não é invocado no import;
// verificado em 2026-12-08), então o import antecipado não muda semântica.
import { configureDomainEventOutboxFromEnv } from '../../../src/lib/queue/outbox/prismaRuntime.js';
import { domainEventMesh } from '../../../src/lib/queue/domainEventMesh.service.js';
import { PrismaOutboxRepository } from '../../../src/lib/queue/outbox/prismaOutbox.repository.js';
import { InMemoryOutboxRepository, InMemoryConsumptionStore } from '../../../src/lib/queue/outbox/inMemory.js';
import { registerDomainEventOutbox } from '../../../src/shared/di/setup.js';
import { container } from '../../../src/shared/di/container.js';

describe('REMED-05 fail-closed do modo da outbox', () => {
  it('production sem DOMAIN_EVENT_OUTBOX=prisma falha com erro claro', () => {
    expect(() => resolveDomainEventOutboxMode({ NODE_ENV: 'production' })).toThrow(DomainEventOutboxConfigError);
    expect(() => resolveDomainEventOutboxMode({ NODE_ENV: 'production', DOMAIN_EVENT_OUTBOX: 'memory' })).toThrow(
      /NODE_ENV=production exige DOMAIN_EVENT_OUTBOX=prisma/,
    );
  });
  it('production com prisma passa', () => {
    expect(resolveDomainEventOutboxMode({ NODE_ENV: 'production', DOMAIN_EVENT_OUTBOX: 'prisma' })).toBe('prisma');
  });
  it('dev/test continuam em memória por padrão', () => {
    expect(resolveDomainEventOutboxMode({ NODE_ENV: 'test' })).toBe('memory');
    expect(resolveDomainEventOutboxMode({ NODE_ENV: 'development' })).toBe('memory');
    expect(resolveDomainEventOutboxMode({})).toBe('memory');
  });
  it('valor inválido é rejeitado', () => {
    expect(() => resolveDomainEventOutboxMode({ NODE_ENV: 'test', DOMAIN_EVENT_OUTBOX: 'redis' })).toThrow(/inválido/);
  });
});

describe('REMED-05 registro síncrono no boot', () => {
  it('configure é síncrono e registra a UoW antes de retornar', () => {
    expect(configureDomainEventOutboxFromEnv({ NODE_ENV: 'test' })).toBeNull();
    const result = configureDomainEventOutboxFromEnv({ NODE_ENV: 'production', DOMAIN_EVENT_OUTBOX: 'prisma' });
    expect(result).not.toBeInstanceOf(Promise);
    expect(result?.unitOfWork).toBeDefined();
    expect((domainEventMesh as unknown as { outbox: unknown }).outbox).toBeInstanceOf(PrismaOutboxRepository);
    expect(() => configureDomainEventOutboxFromEnv({ NODE_ENV: 'production' })).toThrow(/fail-closed/);
    domainEventMesh.configure({ outbox: new InMemoryOutboxRepository(), consumptions: new InMemoryConsumptionStore() });
    // Timeout explícito: import dinâmico pesado do grafo de DI estoura o global de 15s sob contenção (etapa 4).
  }, 60_000);

  it('setupDI registra DomainEventOutboxUnitOfWork de forma síncrona', () => {
    expect(registerDomainEventOutbox({ NODE_ENV: 'test' })).toBe(false);
    const ok = registerDomainEventOutbox({ NODE_ENV: 'production', DOMAIN_EVENT_OUTBOX: 'prisma' });
    expect(ok).toBe(true);
    expect(container.resolve('DomainEventOutboxUnitOfWork')).toBeDefined();
    expect(() => registerDomainEventOutbox({ NODE_ENV: 'production' })).toThrow(/fail-closed/);
    domainEventMesh.configure({ outbox: new InMemoryOutboxRepository(), consumptions: new InMemoryConsumptionStore() });
    // Timeout explícito: 15.609ms failed na medição etapa 3 sob contenção (etapa 4).
  }, 60_000);
});

describe('REMED-05 opções da transação curta (follow-up #40)', () => {
  it('padrões 5000/10000, env válida sobrescreve, inválida cai no padrão', async () => {
    const { outboxTransactionOptions } = await import('../../../src/lib/queue/outbox/outboxMode.js');
    expect(outboxTransactionOptions({})).toEqual({ maxWaitMs: 5000, timeoutMs: 10000 });
    expect(outboxTransactionOptions({ DOMAIN_EVENT_OUTBOX_TX_MAX_WAIT_MS: '2000', DOMAIN_EVENT_OUTBOX_TX_TIMEOUT_MS: '8000' })).toEqual({ maxWaitMs: 2000, timeoutMs: 8000 });
    expect(outboxTransactionOptions({ DOMAIN_EVENT_OUTBOX_TX_MAX_WAIT_MS: 'x', DOMAIN_EVENT_OUTBOX_TX_TIMEOUT_MS: '-1' })).toEqual({ maxWaitMs: 5000, timeoutMs: 10000 });
  });
});
