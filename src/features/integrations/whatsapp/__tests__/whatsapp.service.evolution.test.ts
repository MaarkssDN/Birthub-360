import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Blueprint 45 Onda 1 — delegação Evolution atrás de `WHATSAPP_TRANSPORT=evolution`:
 * gates de domínio (opt-out/opt-in) bloqueiam ANTES de qualquer chamada ao transporte,
 * e o envio só é sucesso com confirmação do cliente. Fetch/HTTP real: nenhum (cliente mockado).
 */

const cacheGetMock = vi.fn(async () => null as string | null);
const cacheSetMock = vi.fn(async () => 'OK');
vi.mock('../../../../../src/lib/queue/redis.js', () => ({
  queuesEnabled: false,
  isDedicatedWorkerProcess: true,
  redisConfigured: false,
  connection: {},
  cacheConnection: {
    get: (...args: unknown[]) => cacheGetMock(...(args as [])),
    set: (...args: unknown[]) => cacheSetMock(...(args as [])),
    keys: vi.fn(async () => []),
    del: vi.fn(async () => 0),
  },
}));
vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('../../../../../src/lib/async-context.js', () => ({
  requestContext: { run: (_ctx: unknown, fn: () => unknown) => fn() },
}));
vi.mock('../../../../../src/features/integrations/whatsapp/whatsappMessage.service.js', () => ({
  extractMessageText: vi.fn(() => ''),
  persistWhatsAppMessage: vi.fn().mockResolvedValue(undefined),
}));
const isOptedOutMock = vi.fn().mockResolvedValue(false);
vi.mock('../../../../../src/features/cadence/application/optOutService.js', () => ({
  isOptedOut: (...args: unknown[]) => isOptedOutMock(...args),
}));
vi.mock('../../../../../src/features/cadence/infra/PrismaOptOutRepository.js', () => ({
  prismaOptOutRepository: {},
}));
const hasWhatsAppOptInMock = vi.fn().mockResolvedValue(true);
vi.mock('../../../../../src/features/integrations/whatsapp/whatsappConsent.service.js', () => ({
  hasWhatsAppOptIn: (...args: unknown[]) => hasWhatsAppOptInMock(...args),
}));
vi.mock('../../../../../src/lib/prisma.js', () => ({
  prisma: { lead: { findFirst: vi.fn() } },
}));
vi.mock('../../../../../src/shared/domain/businessWindow.js', () => ({
  isWithinCadenceBusinessWindow: vi.fn().mockReturnValue(true),
  resolveBusinessTimeZone: vi.fn().mockReturnValue('America/Sao_Paulo'),
}));
vi.mock('fs', () => ({
  default: { existsSync: vi.fn(() => true), mkdirSync: vi.fn(), rmSync: vi.fn() },
  existsSync: vi.fn(() => true),
  mkdirSync: vi.fn(),
  rmSync: vi.fn(),
}));
vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn(async (qr: string) => `data:image/png;base64,${qr}`) },
}));
vi.mock('../../../../../src/lib/queue/whatsappCommand.queue.js', () => ({
  enqueueWhatsAppCommand: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@whiskeysockets/baileys', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    default: vi.fn(() => {
      throw new Error('Baileys não deve ser usado com WHATSAPP_TRANSPORT=evolution');
    }),
    DisconnectReason: { loggedOut: 401 },
    Browsers: { macOS: () => ['Atlas', 'Desktop', '1.0'] },
    initAuthCreds: vi.fn(() => ({})),
  };
});

const evolutionClientMock = {
  createInstance: vi.fn().mockResolvedValue({ created: true }),
  setWebhook: vi.fn().mockResolvedValue(undefined),
  connect: vi.fn().mockResolvedValue({ qr: 'data:image/png;base64,AAA', pairingCode: null }),
  connectionState: vi.fn().mockResolvedValue('open'),
  whatsappNumbers: vi
    .fn()
    .mockResolvedValue([
      { number: '5511900000000', exists: true, jid: '5511900000000@s.whatsapp.net' },
    ]),
  sendPresence: vi.fn().mockResolvedValue(undefined),
  sendText: vi.fn().mockResolvedValue({ messageId: 'MSG-1' }),
  logout: vi.fn().mockResolvedValue(undefined),
  deleteInstance: vi.fn().mockResolvedValue(undefined),
};
const evolutionClientFromEnvMock = vi.fn(() => evolutionClientMock as unknown);
vi.mock(
  '../../../../../src/lib/integrations/whatsapp/evolution.client.js',
  async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();
    return {
      ...actual,
      isEvolutionTransportEnabled: () => true,
      evolutionClientFromEnv: () => evolutionClientFromEnvMock(),
    };
  },
);

const {
  initWhatsApp,
  sendWhatsAppMessage,
  getWhatsAppStatus,
  logoutWhatsApp,
  recordEvolutionWhatsAppStatus,
} = await import('../../../../../src/features/integrations/whatsapp/whatsapp.service');
const { EvolutionApiError } = await import(
  '../../../../../src/lib/integrations/whatsapp/evolution.client.js'
);
const { circuitGuard } = await import('../../../../../src/lib/circuitGuard.js');

const ORG = 'org-evolution-1';

const WEBHOOK_ENV = {
  EVOLUTION_WEBHOOK_URL: 'http://app:3005/api/whatsapp/evolution/webhook',
  EVOLUTION_WEBHOOK_SECRET: 'webhook-secret',
};

beforeEach(() => {
  vi.clearAllMocks();
  circuitGuard.reset();
  evolutionClientFromEnvMock.mockReturnValue(evolutionClientMock);
  cacheGetMock.mockResolvedValue(null);
  cacheSetMock.mockResolvedValue('OK');
  process.env.EVOLUTION_WEBHOOK_URL = WEBHOOK_ENV.EVOLUTION_WEBHOOK_URL;
  process.env.EVOLUTION_WEBHOOK_SECRET = WEBHOOK_ENV.EVOLUTION_WEBHOOK_SECRET;
  evolutionClientMock.setWebhook.mockResolvedValue(undefined);
  isOptedOutMock.mockResolvedValue(false);
  hasWhatsAppOptInMock.mockResolvedValue(true);
  evolutionClientMock.createInstance.mockResolvedValue({ created: true });
  evolutionClientMock.connect.mockResolvedValue({
    qr: 'data:image/png;base64,AAA',
    pairingCode: null,
  });
  evolutionClientMock.connectionState.mockResolvedValue('open');
  evolutionClientMock.whatsappNumbers.mockResolvedValue([
    { number: '5511900000000', exists: true, jid: '5511900000000@s.whatsapp.net' },
  ]);
  evolutionClientMock.sendPresence.mockResolvedValue(undefined);
  evolutionClientMock.sendText.mockResolvedValue({ messageId: 'MSG-1' });
  evolutionClientMock.logout.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllMocks();
  circuitGuard.reset();
  delete process.env.EVOLUTION_WEBHOOK_URL;
  delete process.env.EVOLUTION_WEBHOOK_SECRET;
});

describe('whatsapp.service — transporte Evolution', () => {
  it('opt-out bloqueia ANTES de qualquer chamada à Evolution', async () => {
    isOptedOutMock.mockResolvedValue(true);
    await expect(
      sendWhatsAppMessage(ORG, '11900000000', 'oi', undefined, { fromWorker: true }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(evolutionClientMock.connectionState).not.toHaveBeenCalled();
    expect(evolutionClientMock.whatsappNumbers).not.toHaveBeenCalled();
    expect(evolutionClientMock.sendText).not.toHaveBeenCalled();
  });

  it('sem opt-in (requireOptInConsent) bloqueia ANTES de qualquer chamada à Evolution', async () => {
    hasWhatsAppOptInMock.mockResolvedValue(false);
    await expect(
      sendWhatsAppMessage(ORG, '11900000000', 'oi', undefined, {
        fromWorker: true,
        leadId: 'lead-1',
        requireOptInConsent: true,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(evolutionClientMock.connectionState).not.toHaveBeenCalled();
    expect(evolutionClientMock.sendText).not.toHaveBeenCalled();
  });

  it('envia via Evolution com instância bh-<org> depois dos gates', async () => {
    const result = await sendWhatsAppMessage(ORG, '11900000000', 'Olá!', undefined, {
      fromWorker: true,
      leadId: 'lead-1',
      requireOptInConsent: true,
    });
    expect(result).toBe(true);
    expect(evolutionClientMock.connectionState).toHaveBeenCalledWith(`bh-${ORG}`);
    expect(evolutionClientMock.whatsappNumbers).toHaveBeenCalledWith(`bh-${ORG}`, ['11900000000']);
    expect(evolutionClientMock.sendText).toHaveBeenCalledWith(`bh-${ORG}`, '11900000000', 'Olá!');
  });

  it('instância não conectada (state != open) = 409 sem enviar', async () => {
    evolutionClientMock.connectionState.mockResolvedValue('close');
    await expect(
      sendWhatsAppMessage(ORG, '11900000000', 'oi', undefined, { fromWorker: true }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(evolutionClientMock.sendText).not.toHaveBeenCalled();
  });

  it('número sem WhatsApp = 422 sem enviar', async () => {
    evolutionClientMock.whatsappNumbers.mockResolvedValue([
      { number: '11900000000', exists: false, jid: null },
    ]);
    await expect(
      sendWhatsAppMessage(ORG, '11900000000', 'oi', undefined, { fromWorker: true }),
    ).rejects.toMatchObject({ statusCode: 422 });
    expect(evolutionClientMock.sendText).not.toHaveBeenCalled();
  });

  it('init cria instância, conecta e expõe QR no status; logout desconecta', async () => {
    evolutionClientMock.connectionState.mockResolvedValue('connecting');
    await initWhatsApp(ORG);
    expect(evolutionClientMock.createInstance).toHaveBeenCalledWith(`bh-${ORG}`, {
      url: WEBHOOK_ENV.EVOLUTION_WEBHOOK_URL,
      secret: WEBHOOK_ENV.EVOLUTION_WEBHOOK_SECRET,
    });
    expect(evolutionClientMock.setWebhook).toHaveBeenCalledWith(`bh-${ORG}`, {
      url: WEBHOOK_ENV.EVOLUTION_WEBHOOK_URL,
      secret: WEBHOOK_ENV.EVOLUTION_WEBHOOK_SECRET,
    });
    expect(evolutionClientMock.connect).toHaveBeenCalledWith(`bh-${ORG}`);

    evolutionClientMock.connectionState.mockResolvedValue('open');
    await expect(getWhatsAppStatus(ORG)).resolves.toEqual({ status: 'connected', qr: null });

    await logoutWhatsApp(ORG);
    expect(evolutionClientMock.logout).toHaveBeenCalledWith(`bh-${ORG}`);
  });

  // Eli R1: sem webhook o STOP nunca entra — init/envio fail-closed 503, zero chamada HTTP.
  it.each(['EVOLUTION_WEBHOOK_URL', 'EVOLUTION_WEBHOOK_SECRET'])(
    'sem %s: init e envio = 503 sem chamar a Evolution',
    async (missing) => {
      delete process.env[missing];
      await expect(initWhatsApp(ORG)).rejects.toMatchObject({ statusCode: 503 });
      await expect(
        sendWhatsAppMessage(ORG, '11900000000', 'oi', undefined, { fromWorker: true }),
      ).rejects.toMatchObject({ statusCode: 503 });
      expect(evolutionClientMock.createInstance).not.toHaveBeenCalled();
      expect(evolutionClientMock.setWebhook).not.toHaveBeenCalled();
      expect(evolutionClientMock.connectionState).not.toHaveBeenCalled();
      expect(evolutionClientMock.sendText).not.toHaveBeenCalled();
    },
  );

  it('instância já existente: webhook reaplicado via setWebhook (rotação)', async () => {
    evolutionClientMock.createInstance.mockResolvedValue({ created: false });
    process.env.EVOLUTION_WEBHOOK_SECRET = 'rotated-secret';
    await initWhatsApp(ORG);
    expect(evolutionClientMock.setWebhook).toHaveBeenCalledWith(`bh-${ORG}`, {
      url: WEBHOOK_ENV.EVOLUTION_WEBHOOK_URL,
      secret: 'rotated-secret',
    });
  });

  it('recordEvolutionWhatsAppStatus espelha connecting+QR e limpa o QR ao conectar', async () => {
    await recordEvolutionWhatsAppStatus(ORG, 'connecting', 'data:image/png;base64,QR1');
    expect(cacheSetMock).toHaveBeenCalledWith(
      `whatsapp:session-status:${ORG}`,
      JSON.stringify({ status: 'connecting', qr: 'data:image/png;base64,QR1' }),
      'EX',
      60 * 60 * 24,
    );
    await recordEvolutionWhatsAppStatus(ORG, 'connected', 'data:image/png;base64,QR1');
    expect(cacheSetMock).toHaveBeenLastCalledWith(
      `whatsapp:session-status:${ORG}`,
      JSON.stringify({ status: 'connected', qr: null }),
      'EX',
      60 * 60 * 24,
    );
  });

  it('status connecting lê o QR vigente do espelho no Redis; close = disconnected sem QR', async () => {
    cacheGetMock.mockResolvedValue(
      JSON.stringify({ status: 'connecting', qr: 'data:image/png;base64,ESPELHO' }),
    );
    evolutionClientMock.connectionState.mockResolvedValue('connecting');
    await expect(getWhatsAppStatus(ORG)).resolves.toEqual({
      status: 'connecting',
      qr: 'data:image/png;base64,ESPELHO',
    });

    evolutionClientMock.connectionState.mockResolvedValue('close');
    await expect(getWhatsAppStatus(ORG)).resolves.toEqual({ status: 'disconnected', qr: null });
  });

  it('status com Evolution inacessível devolve último estado conhecido, nunca connected inventado', async () => {
    await recordEvolutionWhatsAppStatus(ORG, 'connecting', 'data:image/png;base64,QR2');
    evolutionClientMock.connectionState.mockRejectedValue(
      new EvolutionApiError(502, 'EVOLUTION_TIMEOUT', 'timeout'),
    );
    await expect(getWhatsAppStatus(ORG)).resolves.toEqual({
      status: 'connecting',
      qr: 'data:image/png;base64,QR2',
    });
  });

  it('sem EVOLUTION_API_URL/API_KEY (cliente null): init 503 e status disconnected', async () => {
    evolutionClientFromEnvMock.mockReturnValue(null);
    await expect(initWhatsApp(ORG)).rejects.toMatchObject({ statusCode: 503 });
    await expect(getWhatsAppStatus(ORG)).resolves.toEqual({ status: 'disconnected', qr: null });
    expect(evolutionClientMock.createInstance).not.toHaveBeenCalled();
  });

  it('init com circuit breaker aberto = 503 fail-fast sem chamar a Evolution', async () => {
    circuitGuard.recordFailure('whatsapp', new Error('falha 1'));
    circuitGuard.recordFailure('whatsapp', new Error('falha 2'));
    circuitGuard.recordFailure('whatsapp', new Error('falha 3'));
    await expect(initWhatsApp(ORG)).rejects.toMatchObject({ statusCode: 503 });
    expect(evolutionClientMock.createInstance).not.toHaveBeenCalled();
  });

  it('init com erro 500 da Evolution = 502 mapeado e sessão disconnected', async () => {
    evolutionClientMock.createInstance.mockRejectedValue(
      new EvolutionApiError(500, 'EVOLUTION_HTTP_ERROR', 'Evolution API respondeu HTTP 500.'),
    );
    await expect(initWhatsApp(ORG)).rejects.toMatchObject({ statusCode: 502 });
    evolutionClientMock.connectionState.mockResolvedValue('close');
    await expect(getWhatsAppStatus(ORG)).resolves.toEqual({ status: 'disconnected', qr: null });
  });

  it.each([
    ['instância inexistente na verificação (404)', 'connectionState', 404, 409],
    ['número rejeitado na verificação (422)', 'whatsappNumbers', 422, 422],
    ['falha genérica na verificação (500)', 'whatsappNumbers', 500, 502],
    ['falha no envio (500)', 'sendText', 500, 502],
  ])('envio Evolution: %s vira HTTP %s do domínio', async (_label, method, upstream, expected) => {
    const org = `${ORG}-${method}-${upstream}`;
    evolutionClientMock[method as keyof typeof evolutionClientMock].mockRejectedValue(
      new EvolutionApiError(
        upstream,
        'EVOLUTION_HTTP_ERROR',
        `Evolution API respondeu HTTP ${upstream}.`,
      ),
    );
    await expect(
      sendWhatsAppMessage(org, '11900000000', 'oi', undefined, { fromWorker: true }),
    ).rejects.toMatchObject({ statusCode: expected });
  });

  it('envio Evolution: erro não-Evolution na verificação vira 502 sem vazar detalhe', async () => {
    evolutionClientMock.whatsappNumbers.mockRejectedValue(new Error('socket hang up 11900000000'));
    const err = await sendWhatsAppMessage(`${ORG}-erro-generico`, '11900000000', 'oi', undefined, {
      fromWorker: true,
    }).catch((e) => e);
    expect(err).toMatchObject({ statusCode: 502 });
    expect(err.message).not.toContain('11900000000');
    expect(evolutionClientMock.sendText).not.toHaveBeenCalled();
  });

  it('envio Evolution: circuit breaker aberto = 503 fail-fast sem chamar a Evolution', async () => {
    circuitGuard.recordFailure('whatsapp', new Error('falha 1'));
    circuitGuard.recordFailure('whatsapp', new Error('falha 2'));
    circuitGuard.recordFailure('whatsapp', new Error('falha 3'));
    await expect(
      sendWhatsAppMessage(`${ORG}-circuito`, '11900000000', 'oi', undefined, { fromWorker: true }),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(evolutionClientMock.connectionState).not.toHaveBeenCalled();
    expect(evolutionClientMock.sendText).not.toHaveBeenCalled();
  });

  it('envio Evolution: circuito abre entre verificação e envio = 503, sem retry de envio', async () => {
    // Presença é o último passo antes do envio: abrir o circuito nela prova o fail-fast
    // do sendText (o sucesso da verificação resetaria as falhas via recordSuccess).
    evolutionClientMock.sendPresence.mockImplementation(async () => {
      circuitGuard.recordFailure('whatsapp', new Error('falha 1'));
      circuitGuard.recordFailure('whatsapp', new Error('falha 2'));
      circuitGuard.recordFailure('whatsapp', new Error('falha 3'));
    });
    await expect(
      sendWhatsAppMessage(`${ORG}-circuito-envio`, '11900000000', 'oi', undefined, {
        fromWorker: true,
      }),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(evolutionClientMock.sendText).not.toHaveBeenCalled();
  });

  it('falha de presença (cosmética) não impede o envio Evolution', async () => {
    evolutionClientMock.sendPresence.mockRejectedValue(new Error('presença falhou'));
    await expect(
      sendWhatsAppMessage(`${ORG}-presenca`, '11900000000', 'oi', undefined, { fromWorker: true }),
    ).resolves.toBe(true);
    expect(evolutionClientMock.sendText).toHaveBeenCalledTimes(1);
  });

  it('logout Evolution: instância inexistente (404) já é desconectado; outro erro é visível (502)', async () => {
    evolutionClientMock.logout.mockRejectedValue(
      new EvolutionApiError(404, 'EVOLUTION_HTTP_ERROR', 'Evolution API respondeu HTTP 404.'),
    );
    await expect(logoutWhatsApp(ORG)).resolves.toBeUndefined();

    evolutionClientMock.logout.mockRejectedValue(
      new EvolutionApiError(500, 'EVOLUTION_HTTP_ERROR', 'Evolution API respondeu HTTP 500.'),
    );
    await expect(logoutWhatsApp(ORG)).rejects.toMatchObject({ statusCode: 502 });
  });

  it('R1b: primeiro envio reaplica webhook antes do sendText; segundo não repete', async () => {
    const org = 'org-r1b-1';
    await sendWhatsAppMessage(org, '11900000000', 'oi', undefined, { fromWorker: true });
    expect(evolutionClientMock.setWebhook).toHaveBeenCalledTimes(1);
    expect(evolutionClientMock.setWebhook).toHaveBeenCalledWith(`bh-${org}`, {
      url: WEBHOOK_ENV.EVOLUTION_WEBHOOK_URL,
      secret: WEBHOOK_ENV.EVOLUTION_WEBHOOK_SECRET,
    });
    expect(evolutionClientMock.setWebhook.mock.invocationCallOrder[0]).toBeLessThan(
      evolutionClientMock.sendText.mock.invocationCallOrder[0],
    );

    await sendWhatsAppMessage(org, '11900000000', 'oi de novo', undefined, {
      fromWorker: true,
    });
    expect(evolutionClientMock.setWebhook).toHaveBeenCalledTimes(1);
    expect(evolutionClientMock.sendText).toHaveBeenCalledTimes(2);
  });

  it('R1b: falha no setWebhook bloqueia o envio sem sendText e o próximo envio retenta', async () => {
    const org = 'org-r1b-2';
    evolutionClientMock.setWebhook.mockRejectedValueOnce(
      new EvolutionApiError(500, 'EVOLUTION_HTTP_ERROR', 'Evolution API respondeu HTTP 500.'),
    );

    await expect(
      sendWhatsAppMessage(org, '11900000000', 'oi', undefined, { fromWorker: true }),
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(evolutionClientMock.sendText).not.toHaveBeenCalled();

    await sendWhatsAppMessage(org, '11900000000', 'oi', undefined, { fromWorker: true });
    expect(evolutionClientMock.setWebhook).toHaveBeenCalledTimes(2);
    expect(evolutionClientMock.sendText).toHaveBeenCalledTimes(1);
  });
});
