vi.mock('../../../../../src/lib/prisma.js', () => ({ prisma: {} }));
vi.mock('../../../../../src/shared/domain/businessWindow.js', () => ({
  isWithinCadenceBusinessWindow: vi.fn(() => true),
  resolveBusinessTimeZone: vi.fn(() => 'America/Sao_Paulo'),
}));
vi.mock('../../../../../src/shared/middlewares/errorHandler.js', () => ({
  AppError: class extends Error {
    constructor(message: string, public statusCode = 500) {
      super(message);
    }
  },
}));

import { beforeEach, describe, expect, it, vi } from 'vitest';

const redisStore = vi.hoisted(() => new Map<string, string>());
const cacheConnectionMock = vi.hoisted(() => ({
  get: vi.fn(async (key: string) => redisStore.get(key) ?? null),
  set: vi.fn(async (key: string, value: string) => {
    redisStore.set(key, value);
    return 'OK';
  }),
  scan: vi.fn(async (_cursor: string, _match: string, pattern: string) => {
    const prefix = pattern.replace(/\*$/, '');
    return ['0', [...redisStore.keys()].filter((k) => k.startsWith(prefix))];
  }),
  del: vi.fn(async (...keys: string[]) => keys.filter((k) => redisStore.delete(k)).length),
}));

vi.mock('../../../../../src/lib/queue/redis.js', () => ({
  queuesEnabled: false,
  isDedicatedWorkerProcess: false,
  redisConfigured: false,
  connection: {},
  cacheConnection: cacheConnectionMock,
}));
vi.mock('../../../../../src/lib/queue/distributedLock.js', () => ({
  acquireDistributedLock: vi.fn(async () => ({
    acquired: true,
    runId: 'test',
    reason: 'acquired',
    renew: vi.fn(async () => true),
    release: vi.fn(async () => undefined),
  })),
}));
vi.mock('@whiskeysockets/baileys', () => ({
  default: vi.fn(() => ({ ev: { on: vi.fn() }, end: vi.fn() })),
  Browsers: { macOS: vi.fn(() => ['test']) },
  DisconnectReason: { loggedOut: 401 },
  fetchLatestBaileysVersion: vi.fn(async () => ({ version: [2, 3000, 0] })),
}));
vi.mock('pino', () => ({ default: vi.fn(() => ({})) }));
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:,') } }));
vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('../../../../../src/lib/async-context.js', () => ({
  requestContext: { run: (_ctx: unknown, fn: () => unknown) => fn() },
}));
vi.mock('../../../../../src/lib/circuitGuard.js', () => ({
  CircuitOpenError: class extends Error {},
  circuitGuard: { recordFailure: vi.fn(), recordSuccess: vi.fn() },
}));
vi.mock('../../../../../src/lib/http.js', () => ({
  withTimeout: (p: Promise<unknown>) => p,
}));
vi.mock('../../../../../src/lib/integrations/whatsapp/baileys.client.js', () => ({
  whatsAppAntiBanThrottler: { throttle: vi.fn(async () => undefined) },
}));
vi.mock('../../../../../src/lib/phone.js', () => ({ toE164BR: (v: string) => v }));
vi.mock('../../../../../src/lib/queue/deadLetter.js', () => ({
  recordDeadLetter: vi.fn(async () => undefined),
}));
vi.mock('../../../../../src/lib/queue/whatsappCommand.queue.js', () => ({
  enqueueWhatsAppCommand: vi.fn(async () => true),
}));
vi.mock('../../../../../src/features/cadence/application/optOutService.js', () => ({
  isOptedOut: vi.fn(async () => false),
}));
vi.mock('../../../../../src/features/cadence/infra/PrismaOptOutRepository.js', () => ({
  prismaOptOutRepository: {},
}));
vi.mock('../../../../../src/features/integrations/whatsapp/useRedisAuthState.js', () => ({
  useRedisAuthState: vi.fn(async () => ({ state: {}, saveCreds: vi.fn(async () => undefined) })),
}));
vi.mock('../../../../../src/features/integrations/whatsapp/whatsappConsent.service.js', () => ({
  hasWhatsAppOptIn: vi.fn(async () => true),
}));
vi.mock('../../../../../src/features/integrations/whatsapp/whatsappMessage.service.js', () => ({
  extractMessageText: vi.fn(() => ''),
  persistWhatsAppMessage: vi.fn(async () => undefined),
}));

import {
  getWhatsAppStatus,
  initWhatsApp,
  invalidateWhatsAppAuthState,
} from '../../../../../src/features/integrations/whatsapp/whatsapp.service.js';

beforeEach(() => {
  redisStore.clear();
  vi.clearAllMocks();
});

describe('WhatsApp namespace por tenant (cache/Redis)', () => {
  it('organizationId com separador/glob é rejeitado antes de lock/status/auth', async () => {
    await expect(initWhatsApp('a:b')).rejects.toThrow(/organizationId inválido/);
    await expect(initWhatsApp('*')).rejects.toThrow(/organizationId inválido/);
    await expect(getWhatsAppStatus('org:*')).rejects.toThrow(/organizationId inválido/);
    await expect(invalidateWhatsAppAuthState('*')).rejects.toThrow(/organizationId inválido/);
    expect(cacheConnectionMock.scan).not.toHaveBeenCalled();
  });

  it('invalidateWhatsAppAuthState apaga só as chaves wa-auth do próprio tenant (SCAN)', async () => {
    redisStore.set('wa-auth:org-a:creds', 'x');
    redisStore.set('wa-auth:org-a:pre-key-1', 'x');
    redisStore.set('wa-auth:org-b:creds', 'x');
    await expect(invalidateWhatsAppAuthState('org-a')).resolves.toBe(2);
    expect(redisStore.has('wa-auth:org-a:creds')).toBe(false);
    expect(redisStore.has('wa-auth:org-b:creds')).toBe(true);
  });
});
