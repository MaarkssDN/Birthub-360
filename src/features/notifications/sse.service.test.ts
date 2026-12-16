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
