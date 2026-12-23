import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * POS4 — prova de que `sendWhatsAppMessage` (src/features/integrations/whatsapp/whatsapp.service.ts)
 * realmente aplica o anti-ban do Agente 56 (`whatsAppAntiBanThrottler` + `sendPresenceUpdate
 * ('composing')`) no caminho de envio via socket Baileys. Antes da correção, o throttler existia
 * mas era dead code: nenhuma chamada o alcançava.
 *
 * O throttler NÃO é mockado de propósito — os testes medem o comportamento real (delay
 * humanizado serializado por organização). Cada teste usa uma organização própria para não
 * herdar `lastDispatchedAt` de execuções anteriores (o throttler é singleton de módulo).
 */

const redisStore = new Map<string, string>();
vi.mock('../../../../../src/lib/queue/redis.js', () => ({
  queuesEnabled: false,
  isDedicatedWorkerProcess: false,
  redisConfigured: false,
  connection: {},
  cacheConnection: {
    get: vi.fn(async (key: string) => redisStore.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      redisStore.set(key, value);
      return 'OK';
    }),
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

// PEND-135: a trava de consentimento opt-in é mockada — a lógica de grant/revogação/resolução
// de contato é coberta em whatsappConsent.service.test.ts; aqui provamos a FIAÇÃO
// (flag requireOptInConsent → consulta → bloqueio antes do Baileys).
const hasWhatsAppOptInMock = vi.fn().mockResolvedValue(true);
vi.mock('../../../../../src/features/integrations/whatsapp/whatsappConsent.service.js', () => ({
  hasWhatsAppOptIn: (...args: unknown[]) => hasWhatsAppOptInMock(...args),
}));

// ONDA-022/P1-01b: a trava de janela comercial (enforceBusinessWindow) resolve o fuso do
// destinatário via prisma.lead → company.state e decide por isWithinCadenceBusinessWindow.
// Aqui o prisma e o avaliador de janela são mockados — a matemática de fuso já é coberta por
// cadence/__tests__/businessWindow.test.ts; este teste prova a FIAÇÃO (flag → consulta → bloqueio).
const leadFindFirstMock = vi.fn();
vi.mock('../../../../../src/lib/prisma.js', () => ({
  prisma: { lead: { findFirst: (...args: unknown[]) => leadFindFirstMock(...args) } },
}));
const isWithinCadenceBusinessWindowMock = vi.fn().mockReturnValue(true);
const resolveBusinessTimeZoneMock = vi.fn().mockReturnValue('America/Sao_Paulo');
vi.mock('../../../../../src/shared/domain/businessWindow.js', () => ({
  isWithinCadenceBusinessWindow: (...args: unknown[]) => isWithinCadenceBusinessWindowMock(...args),
  resolveBusinessTimeZone: (...args: unknown[]) => resolveBusinessTimeZoneMock(...args),
}));

vi.mock('fs', () => ({
  default: {
    existsSync: vi.fn(() => true),
    mkdirSync: vi.fn(),
    rmSync: vi.fn(),
  },
  existsSync: vi.fn(() => true),
  mkdirSync: vi.fn(),
  rmSync: vi.fn(),
}));

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn(async (qr: string) => `data:image/png;base64,${qr}`) },
}));

const enqueueWhatsAppCommandMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../../../../src/lib/queue/whatsappCommand.queue.js', () => ({
  enqueueWhatsAppCommand: (...args: unknown[]) => enqueueWhatsAppCommandMock(...args),
}));

type EventHandler = (...args: unknown[]) => unknown;
const socketHandlers = new Map<string, EventHandler>();
const mockSocket = {
  ev: {
    on: vi.fn((event: string, handler: EventHandler) => {
      socketHandlers.set(event, handler);
    }),
  },
  logout: vi.fn(),
  onWhatsApp: vi.fn(async () => [{ exists: true, jid: 'fake-jid@s.whatsapp.net' }]),
  sendPresenceUpdate: vi.fn().mockResolvedValue(undefined),
  sendMessage: vi.fn().mockResolvedValue({ key: { id: 'wa-msg-1' } }),
};

vi.mock('@whiskeysockets/baileys', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    default: vi.fn(() => mockSocket),
    useMultiFileAuthState: vi.fn(async () => ({ state: {}, saveCreds: vi.fn() })),
    fetchLatestBaileysVersion: vi
      .fn()
      .mockResolvedValue({ version: [2, 3000, 1015901307], isLatest: true }),
    DisconnectReason: { loggedOut: 401 },
    Browsers: { macOS: () => ['Atlas', 'Desktop', '1.0'] },
    initAuthCreds: vi.fn(() => ({})),
  };
});

const { initWhatsApp, sendWhatsAppMessage, sendWhatsAppMessageWithReceipt } = await import(
  '../../../../../src/features/integrations/whatsapp/whatsapp.service'
);
const { whatsAppAntiBanThrottler } = await import(
  '../../../../../src/lib/integrations/whatsapp/baileys.client'
);

let orgCounter = 0;
async function connectFreshOrg(): Promise<string> {
  const orgId = `org-throttle-${Date.now()}-${orgCounter++}`;
  await initWhatsApp(orgId);
  const connectionUpdate = socketHandlers.get('connection.update')!;
  await connectionUpdate({ connection: 'open' });
  return orgId;
}

afterEach(() => {
  vi.clearAllMocks();
  isOptedOutMock.mockResolvedValue(false);
  hasWhatsAppOptInMock.mockResolvedValue(true);
  isWithinCadenceBusinessWindowMock.mockReturnValue(true);
  leadFindFirstMock.mockReset();
  redisStore.clear();
  socketHandlers.clear();
});

describe('sendWhatsAppMessage — anti-ban throttler + presença (POS4)', () => {
  it('aplica sendPresenceUpdate(composing) antes do sendMessage e registra disparo no throttler', async () => {
    const orgId = await connectFreshOrg();

    const result = await sendWhatsAppMessage(orgId, '11999998888', 'Olá!');

    expect(result).toBe(true);
    expect(mockSocket.sendPresenceUpdate).toHaveBeenCalledWith(
      'composing',
      'fake-jid@s.whatsapp.net',
    );
    expect(mockSocket.sendMessage).toHaveBeenCalledWith(
      'fake-jid@s.whatsapp.net',
      { text: 'Olá!' },
      undefined,
    );
    // Ordem: presença ANTES da mensagem.
    const presenceOrder = mockSocket.sendPresenceUpdate.mock.invocationCallOrder[0];
    const sendOrder = mockSocket.sendMessage.mock.invocationCallOrder[0];
    expect(presenceOrder).toBeLessThan(sendOrder);
    // O throttler registrou o disparo desta organização.
    expect(whatsAppAntiBanThrottler.getRecord(orgId)?.totalDispatched).toBe(1);
  });

  it('disparos concorrentes da MESMA organização são serializados pelo throttler (delay humanizado real)', async () => {
    const orgId = await connectFreshOrg();

    const startedAt = Date.now();
    // Duas chamadas "ao mesmo tempo", como o worker BullMQ (concurrency > 1) faria.
    const [first, second] = await Promise.all([
      sendWhatsAppMessage(orgId, '11999997777', 'msg 1'),
      sendWhatsAppMessage(orgId, '11999997777', 'msg 2'),
    ]);
    const elapsed = Date.now() - startedAt;

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(mockSocket.sendMessage).toHaveBeenCalledTimes(2);
    expect(whatsAppAntiBanThrottler.getRecord(orgId)?.totalDispatched).toBe(2);
    // Sem serialização as duas leriam "sem registro anterior" e nenhuma dormiria (~0ms).
    // Com a cadeia por org, a segunda espera o delay humanizado (3–8s) — piso conservador
    // de 2,5s cobre jitter de timer sem tornar o teste flaky.
    expect(elapsed).toBeGreaterThanOrEqual(2_500);
  }, 60_000); // delay humanizado real + contenção: 6.299ms na medição etapa 3 (etapa 4)

  it('organizações diferentes não bloqueiam uma à outra no throttler', async () => {
    const orgA = await connectFreshOrg();
    const orgB = await connectFreshOrg();

    // Org A já disparou → próximo disparo dela dorme; org B nunca disparou → imediato.
    await sendWhatsAppMessage(orgA, '11999996666', 'primeiro A');

    const startedAt = Date.now();
    let bResolvedInMs = -1;
    const bPromise = sendWhatsAppMessage(orgB, '11999995555', 'primeiro B').then((r) => {
      bResolvedInMs = Date.now() - startedAt;
      return r;
    });
    const [resA, resB] = await Promise.all([
      sendWhatsAppMessage(orgA, '11999996666', 'segundo A'),
      bPromise,
    ]);

    expect(resA).toBe(true);
    expect(resB).toBe(true);
    expect(whatsAppAntiBanThrottler.getRecord(orgA)?.totalDispatched).toBe(2);
    expect(whatsAppAntiBanThrottler.getRecord(orgB)?.totalDispatched).toBe(1);
    // B resolveu sem esperar o sleep humanizado (3–8s) do 2º disparo de A — a fila do
    // throttler é por organização, não global.
    expect(bResolvedInMs).toBeGreaterThanOrEqual(0);
    expect(bResolvedInMs).toBeLessThan(2_500);
  }, 60_000); // delay humanizado real + contenção: 5.670ms na medição etapa 3 (etapa 4)
});

describe('sendWhatsAppMessage — janela comercial do destinatário (ONDA-022/P1-01b)', () => {
  it('bloqueia o envio quando enforceBusinessWindow está ativo e o destinatário está fora da janela', async () => {
    const orgId = await connectFreshOrg();
    leadFindFirstMock.mockResolvedValue({
      customFields: {},
      company: { state: 'SP' },
    });
    isWithinCadenceBusinessWindowMock.mockReturnValue(false);

    await expect(
      sendWhatsAppMessage(orgId, '11999994444', 'Olá!', undefined, {
        leadId: 'lead-1',
        enforceBusinessWindow: true,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Nada chegou ao Baileys — o bloqueio acontece antes de onWhatsApp/throttler/presença.
    expect(mockSocket.onWhatsApp).not.toHaveBeenCalled();
    expect(mockSocket.sendMessage).not.toHaveBeenCalled();
    expect(whatsAppAntiBanThrottler.getRecord(orgId)).toBeUndefined();
    // O fuso foi resolvido com a UF da empresa do lead (SP → America/Sao_Paulo).
    expect(resolveBusinessTimeZoneMock).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'SP' }),
    );
  });

  it('não consulta janela quando enforceBusinessWindow está ausente (envio manual/reply humano)', async () => {
    const orgId = await connectFreshOrg();

    const result = await sendWhatsAppMessage(orgId, '11999993333', 'Olá!', undefined, {
      leadId: 'lead-1',
    });

    expect(result).toBe(true);
    expect(leadFindFirstMock).not.toHaveBeenCalled();
    expect(mockSocket.sendMessage).toHaveBeenCalled();
  });

  it('envia normalmente quando enforceBusinessWindow está ativo e o destinatário está dentro da janela', async () => {
    const orgId = await connectFreshOrg();
    leadFindFirstMock.mockResolvedValue({
      customFields: { timezone: 'America/Manaus' },
      company: { state: 'AM' },
    });
    isWithinCadenceBusinessWindowMock.mockReturnValue(true);

    const result = await sendWhatsAppMessage(orgId, '11999992222', 'Olá!', undefined, {
      leadId: 'lead-1',
      enforceBusinessWindow: true,
    });

    expect(result).toBe(true);
    // customFields.timezone (IANA explícito) tem precedência sobre a UF — resolveBusinessTimeZone
    // recebe os dois sinais e a regra de precedência é a do domínio.
    expect(resolveBusinessTimeZoneMock).toHaveBeenCalledWith(
      expect.objectContaining({ explicitTimeZone: 'America/Manaus', state: 'AM' }),
    );
    expect(mockSocket.sendMessage).toHaveBeenCalled();
  });
});

describe('sendWhatsAppMessage — consentimento opt-in do titular (PEND-135)', () => {
  it('bloqueia o envio quando requireOptInConsent está ativo e o titular não tem consentimento', async () => {
    const orgId = await connectFreshOrg();
    hasWhatsAppOptInMock.mockResolvedValue(false);

    await expect(
      sendWhatsAppMessage(orgId, '11999991111', 'Olá!', undefined, {
        leadId: 'lead-1',
        requireOptInConsent: true,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Nada chegou ao Baileys — o bloqueio acontece antes de onWhatsApp/throttler/presença.
    expect(mockSocket.onWhatsApp).not.toHaveBeenCalled();
    expect(mockSocket.sendMessage).not.toHaveBeenCalled();
    expect(whatsAppAntiBanThrottler.getRecord(orgId)).toBeUndefined();
    // A consulta de consentimento recebeu a organização e o sujeito (leadId + telefone).
    expect(hasWhatsAppOptInMock).toHaveBeenCalledWith(
      orgId,
      expect.objectContaining({ leadId: 'lead-1' }),
    );
  });

  it('envia normalmente quando requireOptInConsent está ativo e o consentimento está registrado', async () => {
    const orgId = await connectFreshOrg();
    hasWhatsAppOptInMock.mockResolvedValue(true);

    const result = await sendWhatsAppMessage(orgId, '11999990000', 'Olá!', undefined, {
      leadId: 'lead-1',
      requireOptInConsent: true,
    });

    expect(result).toBe(true);
    expect(hasWhatsAppOptInMock).toHaveBeenCalledWith(
      orgId,
      expect.objectContaining({ leadId: 'lead-1', phoneE164: expect.any(String) }),
    );
    expect(mockSocket.sendMessage).toHaveBeenCalled();
  });

  it('envio manual sem flag também exige consentimento (política centralizada R626-2)', async () => {
    const orgId = await connectFreshOrg();
    hasWhatsAppOptInMock.mockResolvedValue(false);

    await expect(
      sendWhatsAppMessage(orgId, '11999989999', 'Olá!', undefined, { leadId: 'lead-1' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(hasWhatsAppOptInMock).toHaveBeenCalled();
    expect(mockSocket.sendMessage).not.toHaveBeenCalled();
  });

  it('indisponibilidade do serviço de consentimento é fail-closed (503)', async () => {
    const orgId = await connectFreshOrg();
    hasWhatsAppOptInMock.mockRejectedValueOnce(new Error('consent down'));

    await expect(
      sendWhatsAppMessage(orgId, '11999989998', 'Olá!', undefined, { leadId: 'lead-1' }),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(mockSocket.sendMessage).not.toHaveBeenCalled();
  });
});

describe('FIX-CADENCIAS-40 — envio central copiado não contorna consentimento', () => {
  it('tenant/número/lead copiados consultam opt-out e consentimento na forma limpa', async () => {
    const orgId = await connectFreshOrg();
    isOptedOutMock.mockResolvedValue(true);

    await expect(
      sendWhatsAppMessage(
        `${orgId.replace(/-/g, '－')}\u200b`,
        '（１１） ９９９９９-８８８８',
        'Olá!',
        undefined,
        {
          leadId: 'ｌｅａｄ-１\ufeff',
          email: 'Ａ＠ＥＸＡＭＰＬＥ．ＣＯＭ',
          requireOptInConsent: true,
        },
      ),
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(isOptedOutMock).toHaveBeenCalledWith(
      expect.anything(),
      orgId,
      expect.objectContaining({
        leadId: 'lead-1',
        email: 'a@example.com',
        phoneE164: '+5511999998888',
      }),
      'whatsapp',
    );
    expect(mockSocket.sendMessage).not.toHaveBeenCalled();
  });

  it('tenant/texto só-invisível é erro visível sem enfileirar nem enviar', async () => {
    const orgId = await connectFreshOrg();

    await expect(sendWhatsAppMessage('\u200b\ufeff', '11999998888', 'Olá!')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(sendWhatsAppMessage(orgId, '11999998888', '\u200b\ufeff')).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(enqueueWhatsAppCommandMock).not.toHaveBeenCalled();
    expect(mockSocket.sendMessage).not.toHaveBeenCalled();
describe('sendWhatsAppMessageWithReceipt — verdade de envio', () => {
  it('envio direto confirmado retorna sent com providerMessageId', async () => {
    const receipt = await sendWhatsAppMessageWithReceipt(orgId, '11999998888', 'Olá!');
    expect(receipt.status).toBe('sent');
    if (receipt.status === 'sent') expect(receipt.providerMessageId).toBeTruthy();
  });
});
