import { describe, expect, it } from 'vitest';
import {
  InMemoryVoiceConfirmationStore,
  VoiceCommandConfirmationManager,
} from '../confirmation.manager.js';
import { createRedisVoiceConfirmationStore } from '../confirmation-redis.store.js';

const command = {
  type: 'schedule_meeting',
  organizationId: 'org-1',
  userId: 'u1',
  parameters: {},
} as never;

describe('confirmações compartilhadas entre instâncias', () => {
  it('criada numa instância, consumida uma única vez em outra', async () => {
    const shared = new InMemoryVoiceConfirmationStore();
    const a = new VoiceCommandConfirmationManager({ store: shared });
    const b = new VoiceCommandConfirmationManager({ store: shared });
    const pending = await a.create(command);
    expect((await b.peek(pending.confirmationId))?.confirmationId).toBe(pending.confirmationId);
    expect((await b.consume(pending.confirmationId)).status).toBe('found');
    expect((await a.consume(pending.confirmationId)).status).toBe('not_found');
  });

  it('store Redis usa TTL nativo e GETDEL atômico', async () => {
    const data = new Map<string, string>();
    const calls: string[] = [];
    const redis = {
      async set(k: string, v: string, _m: 'PX', ttl: number) {
        calls.push(`set:${ttl}`);
        data.set(k, v);
      },
      async get(k: string) {
        return data.get(k) ?? null;
      },
      async getdel(k: string) {
        calls.push('getdel');
        const v = data.get(k) ?? null;
        data.delete(k);
        return v;
      },
      async del(k: string) {
        return data.delete(k) ? 1 : 0;
      },
      async dbsize() {
        return data.size;
      },
    };
    const manager = new VoiceCommandConfirmationManager({
      store: createRedisVoiceConfirmationStore(redis),
      ttlMs: 5_000,
    });
    const pending = await manager.create(command);
    expect(calls).toContain('set:5000');
    expect((await manager.consume(pending.confirmationId)).status).toBe('found');
    expect(calls).toContain('getdel');
    expect((await manager.consume(pending.confirmationId)).status).toBe('not_found');
  });
});
