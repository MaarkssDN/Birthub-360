/**
 * Regressão 68 PACO 2027-01-01 — SSE dedup + replay (lock paco68-sse-dedup-replay).
 * 4 eixos: entrega, isolamento tenant, dedup, reconexão/replay.
 * Destino no repo: tests/unit/sse-dedup-replay.test.ts
 * Piloto push FCM/APNS fora de escopo (NO-GO).
 */
import type { Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/queue/redis.js', () => ({
  connection: { duplicate: vi.fn(), publish: vi.fn() },
  queuesEnabled: false,
}));

import { sseService } from '../../src/features/notifications/sse.service.js';

function mockClient(headers: Record<string, string> = {}) {
  const chunks: string[] = [];
  const closeHandlers: Array<() => void> = [];
  const req = {
    headers,
    on: vi.fn((event: string, cb: () => void) => {
      if (event === 'close') closeHandlers.push(cb);
    }),
  } as unknown as Request;
  const res = {
    writableLength: 0,
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    write: vi.fn((chunk: string) => {
      chunks.push(chunk);
      return true;
    }),
    end: vi.fn(),
    destroy: vi.fn(),
  } as unknown as Response;
  return { req, res, chunks, close: () => closeHandlers.forEach((cb) => cb()) };
}

const dataFrames = (chunks: string[]) =>
  chunks.filter((c) => c.startsWith('data:') || c.includes('\ndata:'));

describe('SSE dedup + replay (68 PACO)', () => {
  afterEach(async () => {
    await sseService.closeAll();
  });

  it('1 entrega: cliente da org recebe frame com id monotônico', () => {
    const a = mockClient();
    sseService.addClient(a.req, a.res, 'org-a');
    sseService.notifyVoiceQualified('org-a', 'lead-1', 'qualificado');
    sseService.notifyVoiceQualified('org-a', 'lead-2', 'qualificado');
    const frames = dataFrames(a.chunks);
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatch(/^id: 1\n/);
    expect(frames[1]).toMatch(/^id: 2\n/);
  });

  it('2 isolamento tenant: outra org não recebe nada, nem no replay', () => {
    const a = mockClient();
    const b = mockClient();
    sseService.addClient(a.req, a.res, 'org-a');
    sseService.addClient(b.req, b.res, 'org-b');
    sseService.notifyVoiceQualified('org-a', 'lead-1', 'qualificado');
    expect(dataFrames(a.chunks)).toHaveLength(1);
    expect(dataFrames(b.chunks)).toHaveLength(0);
    const bReconnect = mockClient({ 'last-event-id': '0' });
    sseService.addClient(bReconnect.req, bReconnect.res, 'org-b');
    expect(dataFrames(bReconnect.chunks)).toHaveLength(0);
  });

  it('3 dedup: mesmo evento emitido 2x entrega 1x', () => {
    const a = mockClient();
    sseService.addClient(a.req, a.res, 'org-a');
    sseService.notifyVoiceQualified('org-a', 'lead-1', 'qualificado');
    sseService.notifyVoiceQualified('org-a', 'lead-1', 'qualificado');
    expect(dataFrames(a.chunks)).toHaveLength(1);
  });

  it('4 reconexão: evento perdido na desconexão é replayado via Last-Event-ID', () => {
    const a = mockClient();
    sseService.addClient(a.req, a.res, 'org-a');
    sseService.notifyVoiceQualified('org-a', 'lead-1', 'primeiro');
    const idMatch = dataFrames(a.chunks).join('').match(/(?:^|\n)id:\s*(\S+)/);
    expect(idMatch).not.toBeNull();
    a.close();
    sseService.notifyVoiceQualified('org-a', 'lead-2', 'perdido-na-queda');
    const b = mockClient({ 'last-event-id': idMatch![1] });
    sseService.addClient(b.req, b.res, 'org-a');
    expect(b.chunks.join('')).toContain('perdido-na-queda');
    expect(b.chunks.join('')).not.toContain('primeiro');
  });

  it('5 verify: Last-Event-ID inválido/ausente não quebra nem replaya', () => {
    sseService.notifyVoiceQualified('org-a', 'lead-1', 'sem-cliente');
    const a = mockClient({ 'last-event-id': 'lixo' });
    sseService.addClient(a.req, a.res, 'org-a');
    expect(dataFrames(a.chunks)).toHaveLength(0);
    const b = mockClient();
    sseService.addClient(b.req, b.res, 'org-a');
    expect(dataFrames(b.chunks)).toHaveLength(0);
  });

  it('6 regressão: req sem headers (mock legado) não quebra addClient', () => {
    const a = mockClient();
    delete (a.req as { headers?: unknown }).headers;
    expect(() => sseService.addClient(a.req, a.res, 'org-a')).not.toThrow();
    sseService.notifyVoiceQualified('org-a', 'lead-1', 'sem-headers');
    expect(dataFrames(a.chunks)).toHaveLength(1);
  });
});
