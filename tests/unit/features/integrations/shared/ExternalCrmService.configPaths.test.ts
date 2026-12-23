import { beforeEach, describe, expect, it, vi } from 'vitest';

// Schema mínimo (Rita 54) além do /test: createConnection não persiste
// forma inválida; importLeads/pushLead não chamam o provider sem
// credencial utilizável. Erro tipado genérico, sem ecoar segredo.

const mockCreate = vi.fn();
const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockRuleFindFirst = vi.fn();
const mockSyncLogCreate = vi.fn();
vi.mock('@/lib/prisma.js', () => ({
  prisma: {
    externalCrmConnection: {
      create: (...args: unknown[]) => mockCreate(...args),
      findFirst: (...args: unknown[]) => mockFindFirst(...args),
      findMany: (...args: unknown[]) => mockFindMany(...args),
      update: vi.fn(),
    },
    externalCrmSyncRule: {
      findFirst: (...args: unknown[]) => mockRuleFindFirst(...args),
    },
    externalEntityLink: { findUnique: vi.fn(), upsert: vi.fn() },
    externalCrmSyncLog: {
      create: (...args: unknown[]) => mockSyncLogCreate(...args),
    },
  },
}));

const mockListLeads = vi.fn();
const mockPushLead = vi.fn();
vi.mock('@/features/integrations/shared/CrmProvider.js', () => ({
  getCrmProvider: () => ({ listLeads: mockListLeads, pushLead: mockPushLead }),
  registerCrmProvider: vi.fn(),
  listCrmProviders: vi.fn(() => []),
}));

vi.mock('@/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { ExternalCrmInvalidConfigError, ExternalCrmService } = await import(
  '@/features/integrations/shared/ExternalCrmService.js'
);

describe('ExternalCrmService — schema de config nos demais caminhos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('createConnection rejeita forma inválida sem persistir nem ecoar segredo', async () => {
    const promise = ExternalCrmService.createConnection({
      organizationId: 'org-1',
      provider: 'hubspot',
      label: 'CRM',
      config: { apiKey: 'segredo-sintetico' },
    });

    await expect(promise).rejects.toBeInstanceOf(ExternalCrmInvalidConfigError);
    await expect(promise).rejects.toMatchObject({ code: 'INVALID_CONFIG' });
    await expect(promise).rejects.not.toThrow(/segredo-sintetico/);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('createConnection válido persiste a config original no tenant', async () => {
    mockCreate.mockResolvedValueOnce({ id: 'conn-1', provider: 'hubspot', label: 'CRM' });
    const config = { accessToken: 'token-sintetico', campoFuturo: 'x' };

    await ExternalCrmService.createConnection({
      organizationId: 'org-1',
      provider: 'hubspot',
      label: 'CRM',
      config: config as never,
    });

    expect(mockCreate).toHaveBeenCalledWith({
      data: {
        organizationId: 'org-1',
        provider: 'hubspot',
        label: 'CRM',
        config: JSON.stringify(config),
        inboundEventsEnabled: false,
      },
    });
  });

  it('importLeads rejeita config corrompida/inválida sem chamar o provider', async () => {
    for (const config of ['{json-quebrado', '{}', '{"accessToken":123}']) {
      mockFindFirst.mockResolvedValueOnce({ id: 'conn-1', provider: 'hubspot', config });
      await expect(ExternalCrmService.importLeads('conn-1', 'org-1')).rejects.toBeInstanceOf(
        ExternalCrmInvalidConfigError,
      );
    }
    expect(mockFindFirst).toHaveBeenCalledWith({
      where: { id: 'conn-1', organizationId: 'org-1' },
    });
    expect(mockListLeads).not.toHaveBeenCalled();
  });

  it('importLeads válido chama o provider com a config tipada', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'conn-1',
      provider: 'hubspot',
      config: JSON.stringify({ accessToken: 'token-sintetico' }),
    });
    mockRuleFindFirst.mockResolvedValueOnce(null);
    mockListLeads.mockResolvedValueOnce({ leads: [], nextCursor: null });

    await expect(ExternalCrmService.importLeads('conn-1', 'org-1')).resolves.toEqual({
      leads: [],
      nextCursor: null,
    });
    expect(mockListLeads).toHaveBeenCalledWith({ accessToken: 'token-sintetico' }, null, undefined);
  });

  it('pushLead com config inválida falha por conexão sem chamar o provider nem ecoar segredo', async () => {
    mockFindMany.mockResolvedValueOnce([
      {
        id: 'conn-1',
        organizationId: 'org-1',
        provider: 'hubspot',
        status: 'active',
        outboundEnabled: true,
        config: JSON.stringify({ accessToken: 123, refreshToken: 'segredo-sintetico' }),
      },
    ]);
    mockSyncLogCreate.mockResolvedValueOnce({});

    const results = await ExternalCrmService.pushLeadToAllConnections('org-1', 'lead-1', {
      name: 'Lead sintético',
    });

    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('rejected');
    if (results[0].status === 'rejected') {
      expect(String(results[0].reason)).not.toContain('segredo-sintetico');
    }
    expect(mockPushLead).not.toHaveBeenCalled();
    expect(mockSyncLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        connectionId: 'conn-1',
        status: 'failed',
        errorDetails: expect.not.stringContaining('segredo-sintetico'),
      }),
    });
  });
});
