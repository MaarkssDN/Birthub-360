import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock('../../lib/queue/redis.js', () => ({
  queuesEnabled: false,
  connection: { publish: vi.fn(), duplicate: vi.fn() },
}));
vi.mock('../../lib/sseKeepAlive.js', () => ({ attachSseKeepAlive: () => () => {} }));

import { sseService } from './sse.service.js';

function fakeClient(orgId: string) {
  const res: any = {
    writableLength: 0,
    write: vi.fn(),
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    destroy: vi.fn(),
    end: vi.fn(),
  };
  const req: any = { on: vi.fn() };
  sseService.addClient(req, res, orgId);
  return res;
}

describe('sseService — tenant, eventId e dedup', () => {
  it('entrega só ao tenant dono, com id: no frame, e suprime retry do mesmo eventId', async () => {
    const mine = fakeClient('org-1');
    const other = fakeClient('org-2');
    sseService.notifyVoiceQualified('org-1', 'lead-1', 'qualificado', { eventId: 'evt-1' });
    sseService.notifyVoiceQualified('org-1', 'lead-1', 'qualificado', { eventId: 'evt-1' });
    expect(mine.write).toHaveBeenCalledTimes(1);
    expect(other.write).not.toHaveBeenCalled();
    expect(mine.write.mock.calls[0][0]).toContain('id: evt-1\n');
    expect(mine.write.mock.calls[0][0]).toContain('"eventId":"evt-1"');
    await sseService.gracefulDrain(0);
  });

  it('mesmo eventId em outro tenant não é suprimido', async () => {
    const a = fakeClient('org-a');
    const b = fakeClient('org-b');
    sseService.notifyCompanyEnriched('org-a', 'c1', { eventId: 'evt-shared' });
    sseService.notifyCompanyEnriched('org-b', 'c2', { eventId: 'evt-shared' });
    expect(a.write).toHaveBeenCalledTimes(1);
    expect(b.write).toHaveBeenCalledTimes(1);
    await sseService.gracefulDrain(0);
  });
});

describe('sseService — replay pós-reconexão', () => {
  it('reentrega só eventos depois do Last-Event-ID, no mesmo tenant', async () => {
    const first = fakeClient('org-r');
    sseService.notifyVoiceQualified('org-r', 'l1', 'um', { eventId: 'r1' });
    sseService.notifyVoiceQualified('org-r', 'l2', 'dois', { eventId: 'r2' });
    expect(first.write).toHaveBeenCalledTimes(2);
    const res: any = {
      writableLength: 0,
      write: vi.fn(),
      setHeader: vi.fn(),
      flushHeaders: vi.fn(),
      destroy: vi.fn(),
      end: vi.fn(),
    };
    const req: any = { on: vi.fn(), headers: { 'last-event-id': 'r1' } };
    sseService.addClient(req, res, 'org-r');
    expect(res.write).toHaveBeenCalledTimes(1);
    expect(res.write.mock.calls[0][0]).toContain('id: r2\n');
    await sseService.gracefulDrain(0);
  });

  it('Last-Event-ID fora da janela pede resync em vez de replay cego', async () => {
    const res: any = {
      writableLength: 0,
      write: vi.fn(),
      setHeader: vi.fn(),
      flushHeaders: vi.fn(),
      destroy: vi.fn(),
      end: vi.fn(),
    };
    fakeClient('org-resync');
    sseService.notifyVoiceQualified('org-resync', 'l1', 'um', { eventId: 's1' });
    const req: any = { on: vi.fn(), headers: { 'last-event-id': 'desconhecido' } };
    sseService.addClient(req, res, 'org-resync');
    expect(res.write).toHaveBeenCalledTimes(1);
    expect(res.write.mock.calls[0][0]).toContain('event: resync');
    await sseService.gracefulDrain(0);
  });
});

describe('sseService — isolamento e teto por organização', () => {
  it('cliente com write que lança não impede entrega aos demais', async () => {
    const broken = fakeClient('org-x');
    broken.write.mockImplementation(() => {
      throw new Error('socket morto');
    });
    const good = fakeClient('org-x');
    sseService.notifyVoiceQualified('org-x', 'l1', 'oi', { eventId: 'x1' });
    expect(good.write).toHaveBeenCalledTimes(1);
    await sseService.gracefulDrain(0);
  });

  it('teto por organização descarta a conexão mais antiga', async () => {
    const { MAX_SSE_CLIENTS_PER_ORG } = await import('./sse.service.js');
    for (let i = 0; i < MAX_SSE_CLIENTS_PER_ORG + 5; i++) fakeClient('org-cap');
    expect(sseService.getActiveClientCount()).toBe(MAX_SSE_CLIENTS_PER_ORG);
    await sseService.gracefulDrain(0);
  });
});

describe('sseService — replay com socket morto', () => {
  it('write que lança no replay não derruba addClient', async () => {
    fakeClient('org-dead');
    sseService.notifyVoiceQualified('org-dead', 'l1', 'um', { eventId: 'd1' });
    sseService.notifyVoiceQualified('org-dead', 'l2', 'dois', { eventId: 'd2' });
    const res: any = {
      writableLength: 0,
      write: vi.fn(() => {
        throw new Error('socket morto');
      }),
      setHeader: vi.fn(),
      flushHeaders: vi.fn(),
      destroy: vi.fn(),
      end: vi.fn(),
    };
    const req: any = { on: vi.fn(), headers: { 'last-event-id': 'd1' } };
    expect(() => sseService.addClient(req, res, 'org-dead')).not.toThrow();
    await sseService.gracefulDrain(0);
  });
});

describe('sseService — guardas de entrada', () => {
  it('notify sem organização não entrega a ninguém', async () => {
    const someone = fakeClient('org-guard');
    sseService.notifyVoiceQualified('', 'l1', 'oi', { eventId: 'g1' });
    sseService.notifyCompanyEnriched('  ', 'c1', { eventId: 'g2' });
    expect(someone.write).not.toHaveBeenCalled();
    await sseService.gracefulDrain(-5);
  });
});
