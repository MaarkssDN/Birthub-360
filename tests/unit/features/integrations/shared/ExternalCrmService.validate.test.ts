import { describe, expect, it, vi, beforeEach } from 'vitest';

// Contrato tipado de validateConnection (handoff Zara 21 → Rita 54):
// not_found / invalid / invalid_config / valid, sem colapsar tudo em
// boolean — era isso que fazia a rota responder 400 falso para conexão
// inexistente e 500 para provider desconhecido/config corrompida.

const mockFindFirst = vi.fn();
vi.mock('@/lib/prisma.js', () => ({
  prisma: {
    externalCrmConnection: {
      findFirst: (...args: unknown[]) => mockFindFirst(...args),
    },
  },
}));

const mockProviderValidate = vi.fn();
const mockGetCrmProvider = vi.fn();
vi.mock('@/features/integrations/shared/CrmProvider.js', () => ({
  getCrmProvider: (...args: unknown[]) => mockGetCrmProvider(...args),
  registerCrmProvider: vi.fn(),
  listCrmProviders: vi.fn(() => []),
}));

vi.mock('@/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { ExternalCrmService } = await import(
  '@/features/integrations/shared/ExternalCrmService.js'
);

describe('ExternalCrmService.validateConnection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCrmProvider.mockReturnValue({ validateConnection: mockProviderValidate });
  });

  it('not_found quando a conexão não existe no tenant (filtro por organizationId)', async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await ExternalCrmService.validateConnection('conn-x', 'org-1');

    expect(result).toBe('not_found');
    expect(mockFindFirst).toHaveBeenCalledWith({
      where: { id: 'conn-x', organizationId: 'org-1' },
    });
    expect(mockGetCrmProvider).not.toHaveBeenCalled();
  });

  it('valid quando o provider confirma as credenciais', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'conn-1',
      provider: 'hubspot',
      config: JSON.stringify({ accessToken: 'token-de-teste' }),
    });
    mockProviderValidate.mockResolvedValueOnce(true);

    const result = await ExternalCrmService.validateConnection('conn-1', 'org-1');

    expect(result).toBe('valid');
    expect(mockProviderValidate).toHaveBeenCalledWith({ accessToken: 'token-de-teste' });
  });

  it('invalid quando o provider recusa as credenciais', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'conn-1',
      provider: 'hubspot',
      config: JSON.stringify({ accessToken: 'token-de-teste' }),
    });
    mockProviderValidate.mockResolvedValueOnce(false);

    const result = await ExternalCrmService.validateConnection('conn-1', 'org-1');

    expect(result).toBe('invalid');
  });

  it('invalid_config quando o provider não está registrado', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'conn-1',
      provider: 'provider-removido',
      config: JSON.stringify({ accessToken: 'token-de-teste' }),
    });
    mockGetCrmProvider.mockImplementationOnce(() => {
      throw new Error('[CrmProvider] Provider "provider-removido" not registered.');
    });

    const result = await ExternalCrmService.validateConnection('conn-1', 'org-1');

    expect(result).toBe('invalid_config');
    expect(mockProviderValidate).not.toHaveBeenCalled();
  });

  it('invalid_config quando a config persistida está corrompida', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'conn-1',
      provider: 'hubspot',
      config: '{json-quebrado',
    });

    const result = await ExternalCrmService.validateConnection('conn-1', 'org-1');

    expect(result).toBe('invalid_config');
    expect(mockProviderValidate).not.toHaveBeenCalled();
  });

  it('invalid_config quando a config tem forma inválida (sem chamar o provider)', async () => {
    // Credencial ausente/de tipo errado era chamada sem credencial → 401 → 400 falso.
    for (const config of ['{}', '{"accessToken":123}', '[]', '"texto"', 'null']) {
      mockFindFirst.mockResolvedValueOnce({ id: 'conn-1', provider: 'hubspot', config });
      await expect(ExternalCrmService.validateConnection('conn-1', 'org-1')).resolves.toBe(
        'invalid_config',
      );
    }
    expect(mockProviderValidate).not.toHaveBeenCalled();
  });

  it('propaga indisponibilidade do provider (rota responde 502, não 422/400)', async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: 'conn-1',
      provider: 'hubspot',
      config: JSON.stringify({ accessToken: 'token-de-teste' }),
    });
    const unavailable = new Error('CRM provider unavailable (hubspot)');
    unavailable.name = 'CrmProviderUnavailableError';
    mockProviderValidate.mockRejectedValueOnce(unavailable);

    await expect(ExternalCrmService.validateConnection('conn-1', 'org-1')).rejects.toBe(
      unavailable,
    );
  });

  it('propaga falha de infraestrutura do banco (rota responde 500)', async () => {
    mockFindFirst.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(ExternalCrmService.validateConnection('conn-1', 'org-1')).rejects.toThrow(
      'database unavailable',
    );
  });
});