import { beforeEach, describe, expect, it, vi } from 'vitest';

// Gap real de auditoria (SSRF/upload security): `testBitrixConnection` lê `webhookUrl` JÁ
// persistida do banco e chama `testWebhook` (fetch real) SEM revalidar a URL contra SSRF antes —
// diferente de `connectBitrix`, que valida no momento do cadastro. Estes testes usam o guard REAL
// (`assertSafeExternalUrl`, não mockado) para provar de ponta a ponta que uma URL privada/loopback
// nunca chega a bater na rede por nenhum dos dois caminhos.
const bitrixConnectionMock = {
  findFirst: vi.fn(),
  create: vi.fn(),
  updateMany: vi.fn(),
  findMany: vi.fn(),
};
vi.mock('@/lib/prisma', () => ({
  prisma: { bitrixConnection: bitrixConnectionMock },
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/config/env', () => ({
  env: { PUBLIC_BASE_URL: 'https://app.exemplo.com.br' },
}));

const auditLogMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/audit/audit.service', () => ({
  AuditService: { log: (...args: unknown[]) => auditLogMock(...args) },
}));

// `testWebhook` (client.ts) chama `safeFetch` (urlGuard.ts), que usa o `fetch` importado do
// pacote `undici` — não o `fetch` global — então `vi.spyOn(globalThis, 'fetch')` não intercepta
// essa chamada. Mocka só o export `fetch` do módulo, preservando o resto (`Agent` real).
const fetchMock = vi.fn();
vi.mock('undici', async (importOriginal) => {
  const actual = await importOriginal<typeof import('undici')>();
  return { ...actual, fetch: (...args: Parameters<typeof actual.fetch>) => fetchMock(...args) };
});

function jsonResponse(body: unknown, init: { status?: number } = {}) {
  return new Response(JSON.stringify(body), { status: init.status ?? 200 });
}

beforeEach(() => {
  vi.clearAllMocks();
});

// Fixture sintética, sem credencial real: token é marcador FAKE-*-DE-TESTE.
describe('connectBitrix — SSRF real (guard não mockado)', () => {
  it('rejeita e nunca persiste um webhook apontando para IP privado/reservado', async () => {
    const { connectBitrix } = await import('../connections.js');

    await expect(
      connectBitrix('org-a', 'https://169.254.169.254/rest/1/FAKE-TOKEN-DE-TESTE/', 'Meu Bitrix'),
    ).rejects.toThrow(/não permitido/i);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(bitrixConnectionMock.create).not.toHaveBeenCalled();
  });

  it('rejeita e nunca persiste um webhook apontando para loopback', async () => {
    const { connectBitrix } = await import('../connections.js');

    await expect(
      connectBitrix('org-a', 'https://127.0.0.1/rest/1/FAKE-TOKEN-DE-TESTE/', 'Meu Bitrix'),
    ).rejects.toThrow(/não permitido/i);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(bitrixConnectionMock.create).not.toHaveBeenCalled();
  });

  // IP público literal (não hostname) de propósito: `assertSafeExternalUrl` não é mockado neste
  // arquivo (guard real, ponta a ponta), e um hostname exigiria DNS lookup real — instável em
  // ambiente de teste sandboxed (mesmo motivo documentado em client.test.ts/threecx tests). Um
  // IP público literal exercita o mesmo caminho de aceitação sem depender de rede.
  it('conecta e persiste normalmente uma URL pública válida', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ result: 'ok' }));
    bitrixConnectionMock.findMany.mockResolvedValue([]);
    bitrixConnectionMock.create.mockResolvedValue({ id: 'conn-1' });
    const { connectBitrix } = await import('../connections.js');

    const result = await connectBitrix('org-a', 'https://8.8.8.8/rest/1/FAKE-TOKEN-DE-TESTE/', 'Birth Hub 360');

    expect(result.id).toBe('conn-1');
    expect(bitrixConnectionMock.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationId: 'org-a' }),
      }),
    );
  });
});

describe('testBitrixConnection — gap de auditoria: revalida SSRF mesmo para conexão já persistida', () => {
  it('nunca bate na rede quando a URL persistida (após possível DNS rebinding) resolve para IP privado', async () => {
    // Simula uma conexão já persistida cuja URL literal aponta para um IP privado — o mesmo
    // efeito prático de um DNS rebinding acontecido depois do cadastro original (o cadastro
    // validou um IP público na época; agora o guard precisa recusar de novo).
    bitrixConnectionMock.findFirst.mockResolvedValue({
      webhookUrl: 'https://10.0.0.5/rest/1/FAKE-TOKEN-DE-TESTE/',
    });
    const { testBitrixConnection } = await import('../connections.js');

    await expect(testBitrixConnection('org-a', 'conn-1')).rejects.toThrow(/não permitido/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('testa a conexão de verdade quando a URL persistida é pública', async () => {
    bitrixConnectionMock.findFirst.mockResolvedValue({
      webhookUrl: 'https://8.8.8.8/rest/1/FAKE-TOKEN-DE-TESTE/',
    });
    fetchMock.mockResolvedValue(jsonResponse({ result: 'ok' }));
    const { testBitrixConnection } = await import('../connections.js');

    const result = await testBitrixConnection('org-a', 'conn-1');

    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalled();
  });
});


describe('escritas de credencial — escopo de tenant na escrita, não só na leitura', () => {
  it('regenerateWebhookSecret grava com id + organizationId e devolve o segredo uma vez', async () => {
    bitrixConnectionMock.findFirst.mockResolvedValue({ id: 'conn-1' });
    bitrixConnectionMock.updateMany.mockResolvedValue({ count: 1 });
    const { regenerateWebhookSecret } = await import('../connections.js');

    const result = await regenerateWebhookSecret('org-a', 'conn-1');

    expect(result.webhookSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(bitrixConnectionMock.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'conn-1', organizationId: 'org-a' } }),
    );
  });

  it('regenerateWebhookSecret falha fechado quando a escrita não atinge a conexão do tenant', async () => {
    bitrixConnectionMock.findFirst.mockResolvedValue({ id: 'conn-1' });
    bitrixConnectionMock.updateMany.mockResolvedValue({ count: 0 });
    const { regenerateWebhookSecret } = await import('../connections.js');

    await expect(regenerateWebhookSecret('org-a', 'conn-1')).rejects.toThrow(/não encontrada/i);
  });

  it('setInboundEventsEnabled grava com id + organizationId e falha fechado com count 0', async () => {
    bitrixConnectionMock.findFirst.mockResolvedValue({ id: 'conn-1', webhookSecret: 'x' });
    bitrixConnectionMock.updateMany.mockResolvedValue({ count: 1 });
    const { setInboundEventsEnabled } = await import('../connections.js');

    await setInboundEventsEnabled('org-a', 'conn-1', true);
    expect(bitrixConnectionMock.updateMany).toHaveBeenCalledWith({
      where: { id: 'conn-1', organizationId: 'org-a' },
      data: { inboundEventsEnabled: true },
    });

    bitrixConnectionMock.updateMany.mockResolvedValue({ count: 0 });
    await expect(setInboundEventsEnabled('org-b', 'conn-1', false)).rejects.toThrow(
      /não encontrada/i,
    );
  });
});


describe('connectBitrix — mesmo portal não duplica na organização', () => {
  it('recusa 409 quando o domínio do portal já tem conexão na organização', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ result: 'ok' }));
    bitrixConnectionMock.findMany.mockResolvedValue([
      { webhookUrl: 'https://8.8.8.8/rest/9/FAKE-OUTRO-TOKEN-DE-TESTE/' },
    ]);
    const { connectBitrix } = await import('../connections.js');

    await expect(connectBitrix('org-a', 'https://8.8.8.8/rest/1/FAKE-TOKEN-DE-TESTE/', 'Dup')).rejects.toThrow(
      /já está conectado/i,
    );
    expect(bitrixConnectionMock.create).not.toHaveBeenCalled();
  });
});


describe('connectBitrix — forma estrita da URL-credencial', () => {
  it.each([
    'https://8.8.8.8/rest/1/FAKE-TOKEN-DE-TESTE/?debug=1',
    'https://user:pass@8.8.8.8/rest/1/FAKE-TOKEN-DE-TESTE/',
    'https://8.8.8.8/rest/1/FAKE-TOKEN-DE-TESTE/profile.json',
    'http://8.8.8.8/rest/1/FAKE-TOKEN-DE-TESTE/',
    'https://8.8.8.8/outro/1/FAKE-TOKEN-DE-TESTE/',
  ])('recusa %s sem bater na rede nem persistir', async (url) => {
    const { connectBitrix } = await import('../connections.js');

    await expect(connectBitrix('org-a', url, 'X')).rejects.toThrow(/inválida/i);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(bitrixConnectionMock.create).not.toHaveBeenCalled();
  });
});
