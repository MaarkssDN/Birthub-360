import { describe, expect, it, vi } from 'vitest';
import { createGracefulShutdown } from '../shutdown.js';

function makeDeps(overrides: Record<string, unknown> = {}) {
  const conn = () => ({ quit: vi.fn(async () => 'OK'), disconnect: vi.fn() });
  return {
    httpServer: { close: (cb: (err?: Error) => void) => cb() },
    workers: {},
    sseService: { closeAll: vi.fn(async () => {}) },
    prisma: { $disconnect: vi.fn(async () => {}) },
    shutdownLangfuse: vi.fn(async () => {}),
    connection: conn(),
    rateLimiterConnection: conn(),
    cacheConnection: conn(),
    logger: { info: vi.fn(), error: vi.fn() },
    exit: vi.fn(),
    httpCloseTimeoutMs: 50,
    stepTimeoutMs: 50,
    ...overrides,
  } as never;
}

describe('createGracefulShutdown (FIX-SERVICOS-8)', () => {
  it('segundo sinal durante o shutdown é ignorado (sem fechar duas vezes)', async () => {
    const deps = makeDeps();
    const shutdown = createGracefulShutdown(deps);
    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
    expect((deps as never as { exit: ReturnType<typeof vi.fn> }).exit).toHaveBeenCalledTimes(1);
    expect(
      (deps as never as { prisma: { $disconnect: ReturnType<typeof vi.fn> } }).prisma.$disconnect,
    ).toHaveBeenCalledTimes(1);
  });

  it('etapa pendurada (Prisma) não trava o shutdown: teto por etapa e exit(0)', async () => {
    const deps = makeDeps({
      prisma: { $disconnect: () => new Promise(() => {}) },
    });
    const shutdown = createGracefulShutdown(deps);
    await shutdown('SIGTERM');
    expect((deps as never as { exit: ReturnType<typeof vi.fn> }).exit).toHaveBeenCalledWith(0);
  });
});
