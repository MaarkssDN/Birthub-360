import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../service/client.js', () => ({ callBitrix: vi.fn() }));
vi.mock('@/shared/middlewares/errorHandler', () => ({
  AppError: class extends Error {
    constructor(message: string, public statusCode: number) { super(message); }
  },
}));
vi.mock('../service/metrics.js', () => ({
  bitrixSyncFailuresTotal: { inc: vi.fn() },
}));

import {
  acquireBitrixSyncLock,
  releaseBitrixSyncLock,
} from '../service/idempotentSync.js';

describe('trava de idempotência Bitrix — token de posse', () => {
  it('segunda aquisição concorrente é recusada; dono libera e readquire', () => {
    const token = acquireBitrixSyncLock('org-1', 'lead', 'lead-a');
    expect(token).toBeTruthy();
    expect(acquireBitrixSyncLock('org-1', 'lead', 'lead-a')).toBeNull();
    releaseBitrixSyncLock('org-1', 'lead', 'lead-a', token!);
    const token2 = acquireBitrixSyncLock('org-1', 'lead', 'lead-a');
    expect(token2).toBeTruthy();
    releaseBitrixSyncLock('org-1', 'lead', 'lead-a', token2!);
  });

  it('release com token alheio NÃO libera a trava do dono atual (TTL estourado)', () => {
    const dono = acquireBitrixSyncLock('org-1', 'lead', 'lead-b');
    // Execução antiga (token diferente) tentando liberar no finally:
    releaseBitrixSyncLock('org-1', 'lead', 'lead-b', 'token-de-outra-execucao');
    expect(acquireBitrixSyncLock('org-1', 'lead', 'lead-b')).toBeNull();
    releaseBitrixSyncLock('org-1', 'lead', 'lead-b', dono!);
  });

  it('trava é por tenant: mesmo lead em outra organização não colide', () => {
    const a = acquireBitrixSyncLock('org-1', 'lead', 'lead-c');
    const b = acquireBitrixSyncLock('org-2', 'lead', 'lead-c');
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    releaseBitrixSyncLock('org-1', 'lead', 'lead-c', a!);
    releaseBitrixSyncLock('org-2', 'lead', 'lead-c', b!);
  });
});
