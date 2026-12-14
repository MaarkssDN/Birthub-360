import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({
  list: vi.fn(),
  activationStatus: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
  auditEvents: vi.fn(),
}));

vi.mock('../../apiKeys.api.js', () => ({ apiKeysApi: apiMock }));
vi.mock('../../../../lib/toast.js', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { buildApiKeySummaryText } from '../../summaryText.js';
import { ApiKeysPanel } from '../ApiKeysPanel.js';

const statusOff = {
  globalKillSwitchEnabled: false,
  organizationFlagEnabled: false,
  effectiveEnabled: false,
  organizationFlagKey: 'API_KEY_ACCESS_ENABLED',
  scopes: {
    grantable: ['leads:read', 'leads:write', 'contacts:read'],
    reserved: ['webhooks:manage'],
  },
  legacySummary: { total: 2, legacyInert: 1 },
  expirationSummary: { windowDays: 30, expiringSoon: 0, expired: 0 },
  usageSummary: { windowDays: 90, neverUsed: 0, stale: 0 },
  deniedSummary: {
    windowDays: 7,
    total: 0,
    byReason: {
      revoked: 0,
      expired: 0,
      organization_not_enabled: 0,
      insufficient_scope: 0,
      invalid: 0,
      other: 0,
    },
  },
  writeSummary: {
    windowDays: 7,
    total: 0,
    byScope: { 'leads:write': 0, 'deals:write': 0, other: 0 },
  },
  lifecycleSummary: { windowDays: 7, created: 0, revoked: 0 },
  scopeSummary: {
    usableKeys: 0,
    oldestUsableCreatedAt: null,
    byScope: {
      'leads:read': 0,
      'leads:write': 0,
      'contacts:read': 0,
      'deals:read': 0,
      'deals:write': 0,
      'reports:read': 0,
    },
  },
};

const legacyKey = {
  id: 'k-legacy',
  name: 'chave antiga',
  scopes: [],
  legacyInert: true,
  legacyReason: 'empty' as const,
  invalidScopes: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  expiresAt: null,
  lastUsedAt: null,
  revokedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.list.mockResolvedValue({
    keys: [legacyKey],
    legacySummary: { total: 1, legacyInert: 1 },
  });
  apiMock.activationStatus.mockResolvedValue({ activation: statusOff });
  apiMock.auditEvents.mockResolvedValue({
    events: [],
    pagination: { limit: 20, offset: 0, total: 0, hasMore: false },
  });
});

describe('ApiKeysPanel', () => {
  it('mostra travas desligadas, aviso de legadas e reservado não selecionável', async () => {
    render(<ApiKeysPanel />);

    expect(await screen.findByText('Kill switch global')).toBeTruthy();
    expect(screen.getAllByText('Desligada')).toHaveLength(3);
    expect(screen.getByText(/Esta tela não ativa nada/)).toBeTruthy();
    expect(screen.getByText(/1 chave\(s\) legada\(s\)/)).toBeTruthy();
    expect(screen.getByText('Legada inerte')).toBeTruthy();

    const reserved = screen.getByLabelText('webhooks:manage reservado') as HTMLInputElement;
    expect(reserved.disabled).toBe(true);
    expect(screen.getByText(/webhooks:manage \(reservado\)/)).toBeTruthy();
    // Sem expiração próxima/expirada, o aviso de rotação não aparece.
    expect(screen.queryByText(/Faça a rotação/)).toBeNull();
    // Sem contagem de sem uso, o aviso de chaves esquecidas não aparece.
    expect(screen.queryByText(/revogação não é automática/)).toBeNull();
    // Sem generatedAt no payload, nenhum carimbo é inventado.
    expect(screen.queryByText(/Resumos atualizados em/)).toBeNull();
  });

  it('aviso de expiração com rotação e badge por chave; some sem contagens', async () => {
    const inTenDays = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        expirationSummary: { windowDays: 30, expiringSoon: 1, expired: 1 },
      },
    });
    apiMock.list.mockResolvedValue({
      keys: [
        {
          ...legacyKey,
          id: 'k-soon',
          name: 'parceiro',
          scopes: ['leads:read'],
          legacyInert: false,
          legacyReason: null,
          expiresAt: inTenDays,
        },
        {
          ...legacyKey,
          id: 'k-old',
          name: 'antiga expirada',
          scopes: ['leads:read'],
          legacyInert: false,
          legacyReason: null,
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        },
      ],
      legacySummary: { total: 2, legacyInert: 0 },
    });
    render(<ApiKeysPanel />);

    expect(await screen.findByText(/1 chave\(s\) expiram nos próximos 30 dias/)).toBeTruthy();
    expect(screen.getByText(/1 chave\(s\) já expiraram/)).toBeTruthy();
    expect(screen.getByText(/Faça a rotação: crie uma chave nova/)).toBeTruthy();
    expect(screen.getByText(/não há notificação automática/)).toBeTruthy();
    expect(screen.getByText('Expira em 10 dias')).toBeTruthy();
    expect(screen.getByText('Expirada')).toBeTruthy();
  });

  it('aviso de sem uso recente e filtro Sem uso recente; chave nova fora', async () => {
    const day = 24 * 60 * 60 * 1000;
    const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.activationStatus.mockResolvedValue({
      activation: { ...statusOff, usageSummary: { windowDays: 90, neverUsed: 1, stale: 1 } },
    });
    apiMock.list.mockResolvedValue({
      keys: [
        { ...usable, id: 'k-forgotten', name: 'esquecida', createdAt: ago(100) },
        { ...usable, id: 'k-stale', name: 'parada', createdAt: ago(200), lastUsedAt: ago(100) },
        { ...usable, id: 'k-fresh', name: 'nova', createdAt: ago(1) },
      ],
      legacySummary: { total: 3, legacyInert: 0 },
    });
    render(<ApiKeysPanel />);

    expect(
      await screen.findByText(/1 chave\(s\) nunca foram usadas e foram criadas há mais de 90 dias/),
    ).toBeTruthy();
    expect(screen.getByText(/1 chave\(s\) estão sem uso há mais de 90 dias/)).toBeTruthy();
    expect(screen.getByText(/revogação não é automática/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'stale' } });
    expect(screen.getByText('2 de 3 chaves')).toBeTruthy();
    expect(screen.getByText('esquecida')).toBeTruthy();
    expect(screen.getByText('parada')).toBeTruthy();
    expect(screen.queryByText('nova')).toBeNull();
  });

  it('aviso de negações recentes com quebra por motivo; some sem negações', async () => {
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        deniedSummary: {
          windowDays: 7,
          total: 3,
          byReason: {
            revoked: 2,
            expired: 0,
            organization_not_enabled: 0,
            insufficient_scope: 1,
            invalid: 0,
            other: 0,
          },
        },
      },
    });
    render(<ApiKeysPanel />);

    expect(
      await screen.findByText(/3 acesso\(s\) por chave foram negados nos últimos 7 dias/),
    ).toBeTruthy();
    expect(screen.getByText(/2 por chave revogada, 1 por escopo insuficiente/)).toBeTruthy();
    expect(screen.getByText(/não há alerta automático/)).toBeTruthy();
  });

  it('linha de escritas recentes por escopo; some sem escritas', async () => {
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        writeSummary: {
          windowDays: 7,
          total: 4,
          byScope: { 'leads:write': 3, 'deals:write': 1, other: 0 },
        },
      },
    });
    const { unmount } = render(<ApiKeysPanel />);

    expect(
      await screen.findByText(
        /4 escrita\(s\) via chave nos últimos 7 dias \(3 leads:write, 1 deals:write\)/,
      ),
    ).toBeTruthy();
    unmount();

    // Zero não polui a tela: sem linha informativa.
    apiMock.activationStatus.mockResolvedValue({ activation: statusOff });
    render(<ApiKeysPanel />);
    expect(await screen.findByText(/O acesso por chave está desligado/)).toBeTruthy();
    expect(screen.queryByText(/escrita\(s\) via chave/)).toBeNull();
  });

  it('linha de criações/revogações recentes; some com zero', async () => {
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        lifecycleSummary: { windowDays: 7, created: 3, revoked: 1 },
      },
    });
    const { unmount } = render(<ApiKeysPanel />);

    expect(
      await screen.findByText(/3 chave\(s\) criada\(s\) e 1 revogada\(s\) nos últimos 7 dias\./),
    ).toBeTruthy();
    unmount();

    // Zero não polui a tela: sem linha informativa.
    apiMock.activationStatus.mockResolvedValue({ activation: statusOff });
    render(<ApiKeysPanel />);
    expect(await screen.findByText(/O acesso por chave está desligado/)).toBeTruthy();
    expect(screen.queryByText(/criada\(s\) e/)).toBeNull();
  });

  it('linha de chaves utilizáveis por escopo; zero declara estado', async () => {
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        scopes: {
          grantable: ['leads:read', 'leads:write', 'contacts:read', 'deals:read'],
          reserved: ['webhooks:manage'],
        },
        legacySummary: { total: 5, legacyInert: 1 },
        scopeSummary: {
          usableKeys: 3,
          byScope: {
            'leads:read': 2,
            'leads:write': 0,
            'contacts:read': 1,
            'deals:read': 2,
            'deals:write': 0,
            'reports:read': 0,
          },
        },
      },
    });
    const { unmount } = render(<ApiKeysPanel />);

    // Só escopos com contagem, na ordem do catálogo.
    expect(
      await screen.findByText(
        /3 chave\(s\) utilizável\(is\) de 5 chave\(s\) · leads:read 2, contacts:read 1, deals:read 2\./,
      ),
    ).toBeTruthy();
    unmount();

    apiMock.activationStatus.mockResolvedValue({ activation: statusOff });
    const second = render(<ApiKeysPanel />);
    expect(
      await screen.findByText('Nenhuma chave utilizável nesta organização (2 chave(s) no total).'),
    ).toBeTruthy();
    second.unmount();

    // Zero no total também é declarado, sem inventar chave.
    apiMock.activationStatus.mockResolvedValue({
      activation: { ...statusOff, legacySummary: { total: 0, legacyInert: 0 } },
    });
    render(<ApiKeysPanel />);
    expect(
      await screen.findByText('Nenhuma chave utilizável nesta organização (0 chave(s) no total).'),
    ).toBeTruthy();
  });

  it('linha de revogadas só quando há revogada; payload antigo sem o campo não quebra', async () => {
    apiMock.activationStatus.mockResolvedValue({
      activation: { ...statusOff, legacySummary: { total: 5, legacyInert: 1, revoked: 2 } },
    });
    const { unmount } = render(<ApiKeysPanel />);
    expect(
      await screen.findByText(
        '2 chave(s) revogada(s) de 5 chave(s) nesta organização — não concedem acesso.',
      ),
    ).toBeTruthy();
    unmount();

    // Zero e campo ausente (payload antigo): nenhuma linha, sem inventar.
    apiMock.activationStatus.mockResolvedValue({ activation: statusOff });
    render(<ApiKeysPanel />);
    expect(await screen.findByText(/O acesso por chave está desligado/)).toBeTruthy();
    expect(screen.queryByText(/chave\(s\) revogada\(s\) de/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ver revogadas' })).toBeNull();
  });

  it('atalho Ver revogadas filtra a lista preservando busca/escopo/ordenação', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    try {
      const usable = {
        ...legacyKey,
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      };
      apiMock.activationStatus.mockResolvedValue({
        activation: { ...statusOff, legacySummary: { total: 3, legacyInert: 0, revoked: 2 } },
      });
      apiMock.list.mockResolvedValue({
        keys: [
          {
            ...usable,
            id: 'k-rev',
            name: 'parceiro revogada',
            revokedAt: '2026-12-10T00:00:00.000Z',
          },
          { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
          {
            ...usable,
            id: 'k-outra',
            name: 'outra revogada',
            scopes: ['contacts:read'],
            revokedAt: '2026-12-11T00:00:00.000Z',
          },
        ],
        legacySummary: { total: 3, legacyInert: 0, revoked: 2 },
      });
      render(<ApiKeysPanel />);

      const shortcut = await screen.findByRole('button', { name: 'Ver revogadas' });
      fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
      fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
      fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
      fireEvent.click(shortcut);

      // Só o Estado muda: busca, escopo e ordenação vigentes são preservados.
      expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('revoked');
      expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
      expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('leads:read');
      expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
      expect(screen.getByText('1 de 3 chaves')).toBeTruthy();
      expect(screen.queryByText('outra revogada')).toBeNull();
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe('Chaves existentes');

      // Já filtrado: botão some e a linha declara o estado.
      expect(screen.queryByRole('button', { name: 'Ver revogadas' })).toBeNull();
      expect(screen.getByText('Revogadas já filtradas na lista abaixo.')).toBeTruthy();

      // Trocar o Estado restaura o botão.
      fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'all' } });
      expect(screen.getByRole('button', { name: 'Ver revogadas' })).toBeTruthy();
      expect(screen.queryByText('Revogadas já filtradas na lista abaixo.')).toBeNull();
    } finally {
      // @ts-expect-error restaura o jsdom sem scrollIntoView
      HTMLElement.prototype.scrollIntoView = undefined;
    }
  });

  it('atalho Ver ativas filtra a lista preservando busca/escopo/ordenação; zero sem botão', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    try {
      const usable = {
        ...legacyKey,
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      };
      apiMock.activationStatus.mockResolvedValue({
        activation: {
          ...statusOff,
          legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
          scopeSummary: { ...statusOff.scopeSummary, usableKeys: 2 },
        },
      });
      apiMock.list.mockResolvedValue({
        keys: [
          { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
          {
            ...usable,
            id: 'k-rev',
            name: 'parceiro revogada',
            revokedAt: '2026-12-10T00:00:00.000Z',
          },
          { ...usable, id: 'k-outra', name: 'outra ativa', scopes: ['contacts:read'] },
        ],
        legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
      });
      const { unmount } = render(<ApiKeysPanel />);

      const shortcut = await screen.findByRole('button', { name: 'Ver ativas' });
      fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
      fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
      fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
      fireEvent.click(shortcut);

      // Só o Estado muda: busca, escopo e ordenação vigentes são preservados.
      expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('active');
      expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
      expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('leads:read');
      expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
      expect(screen.getByText('1 de 3 chaves')).toBeTruthy();
      expect(screen.queryByText('outra ativa')).toBeNull();
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe('Chaves existentes');

      // Já filtrado: botão some e a linha declara o estado.
      expect(screen.queryByRole('button', { name: 'Ver ativas' })).toBeNull();
      expect(screen.getByText('Ativas já filtradas na lista abaixo.')).toBeTruthy();

      // Trocar o Estado restaura o botão.
      fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'all' } });
      expect(screen.getByRole('button', { name: 'Ver ativas' })).toBeTruthy();
      expect(screen.queryByText('Ativas já filtradas na lista abaixo.')).toBeNull();
      unmount();

      // Zero utilizável: nenhum botão.
      apiMock.activationStatus.mockResolvedValue({ activation: statusOff });
      apiMock.list.mockResolvedValue({
        keys: [legacyKey],
        legacySummary: { total: 1, legacyInert: 1 },
      });
      render(<ApiKeysPanel />);
      expect(await screen.findByText(/Nenhuma chave utilizável/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Ver ativas' })).toBeNull();
    } finally {
      // @ts-expect-error restaura o jsdom sem scrollIntoView
      HTMLElement.prototype.scrollIntoView = undefined;
    }
  });

  it('Limpar estado volta a Todas preservando busca/escopo/ordenação; ausente em Todas', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
        scopeSummary: { ...statusOff.scopeSummary, usableKeys: 2 },
      },
    });
    apiMock.list.mockResolvedValue({
      keys: [
        { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
        {
          ...usable,
          id: 'k-rev',
          name: 'parceiro revogada',
          revokedAt: '2026-12-10T00:00:00.000Z',
        },
        { ...usable, id: 'k-outra', name: 'outra ativa', scopes: ['contacts:read'] },
      ],
      legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
    });
    render(<ApiKeysPanel />);

    await screen.findByRole('button', { name: 'Ver ativas' });
    // Em Todas o botão não existe.
    expect(screen.queryByRole('button', { name: 'Limpar estado' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    expect(screen.getByText('1 de 3 chaves')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar estado' }));

    // Só o Estado volta a Todas; busca, escopo e ordenação são preservados.
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('all');
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
    expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('leads:read');
    expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
    expect(screen.getByText('2 de 3 chaves')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limpar estado' })).toBeNull();
    // Atalho volta a aparecer naturalmente.
    expect(screen.getByRole('button', { name: 'Ver ativas' })).toBeTruthy();
  });

  it('Limpar escopo volta a Todos os escopos preservando busca/estado/ordenação; ausente no padrão', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
        scopeSummary: { ...statusOff.scopeSummary, usableKeys: 2 },
      },
    });
    apiMock.list.mockResolvedValue({
      keys: [
        { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
        {
          ...usable,
          id: 'k-rev',
          name: 'parceiro revogada',
          revokedAt: '2026-12-10T00:00:00.000Z',
        },
        { ...usable, id: 'k-outra', name: 'parceiro outra', scopes: ['contacts:read'] },
      ],
      legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
    });
    render(<ApiKeysPanel />);

    await screen.findByText('3 de 3 chaves');
    // No padrão (Todos os escopos) o botão não existe.
    expect(screen.queryByRole('button', { name: 'Limpar escopo' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
    expect(screen.getByText('1 de 3 chaves')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar escopo' }));

    // Só o Escopo volta ao padrão; busca, estado e ordenação são preservados.
    expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('active');
    expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
    expect(screen.getByText('2 de 3 chaves')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limpar escopo' })).toBeNull();
  });

  it('Limpar ordenação volta ao padrão do servidor preservando busca/estado/escopo; ausente no padrão', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
        scopeSummary: { ...statusOff.scopeSummary, usableKeys: 2 },
      },
    });
    apiMock.list.mockResolvedValue({
      keys: [
        { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
        {
          ...usable,
          id: 'k-rev',
          name: 'parceiro revogada',
          revokedAt: '2026-12-10T00:00:00.000Z',
        },
        { ...usable, id: 'k-outra', name: 'parceiro outra', scopes: ['contacts:read'] },
      ],
      legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
    });
    render(<ApiKeysPanel />);

    await screen.findByText('3 de 3 chaves');
    // No padrão do servidor o botão não existe.
    expect(screen.queryByRole('button', { name: 'Limpar ordenação' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    expect(screen.getByText('1 de 3 chaves')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar ordenação' }));

    // Só a Ordenação volta ao padrão; busca, estado e escopo são preservados.
    expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('server');
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('active');
    expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('leads:read');
    expect(screen.getByText('1 de 3 chaves')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limpar ordenação' })).toBeNull();
  });

  it('Limpar todos os filtros reseta busca/estado/escopo/ordenação; ausente no padrão', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
        scopeSummary: { ...statusOff.scopeSummary, usableKeys: 2 },
      },
    });
    apiMock.list.mockResolvedValue({
      keys: [
        { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
        {
          ...usable,
          id: 'k-rev',
          name: 'parceiro revogada',
          revokedAt: '2026-12-10T00:00:00.000Z',
        },
        { ...usable, id: 'k-outra', name: 'parceiro outra', scopes: ['contacts:read'] },
      ],
      legacySummary: { total: 3, legacyInert: 0, revoked: 1 },
    });
    render(<ApiKeysPanel />);

    await screen.findByText('3 de 3 chaves');
    // Tudo no padrão: o botão não existe.
    expect(screen.queryByRole('button', { name: 'Limpar todos os filtros' })).toBeNull();

    // Só a ordenação fora do padrão já habilita o reset geral.
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    expect(screen.getByRole('button', { name: 'Limpar todos os filtros' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar todos os filtros' }));
    expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('server');
    expect(screen.queryByRole('button', { name: 'Limpar todos os filtros' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    expect(screen.getByText('1 de 3 chaves')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar todos os filtros' }));

    // Os quatro voltam ao padrão e a lista inteira reaparece.
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('all');
    expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('server');
    expect(screen.getByText('3 de 3 chaves')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Limpar todos os filtros' })).toBeNull();
    // Botões parciais também somem no padrão.
    expect(screen.queryByRole('button', { name: 'Limpar busca' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Limpar estado' })).toBeNull();
  });

  it('contagem de filtros ativos soma busca/estado/escopo/ordenação e some no padrão', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [
        { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
        { ...usable, id: 'k-outra', name: 'parceiro outra', scopes: ['contacts:read'] },
      ],
      legacySummary: { total: 2, legacyInert: 0, revoked: 0 },
    });
    render(<ApiKeysPanel />);

    await screen.findByText('2 de 2 chaves');
    expect(screen.queryByText(/filtro.*ativo/)).toBeNull();

    // Busca só com espaços não conta; um filtro fora do padrão é singular.
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: '   ' } });
    expect(screen.queryByText(/filtro.*ativo/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    expect(screen.getByText('1 filtro ativo')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    expect(screen.getByText('4 filtros ativos')).toBeTruthy();
    expect(screen.getByText('1 de 2 chaves')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar todos os filtros' }));
    expect(screen.queryByText(/filtro.*ativo/)).toBeNull();
  });

  it('chips removíveis: um por filtro ativo, remover preserva os demais e some no padrão', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [
        { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
        { ...usable, id: 'k-outra', name: 'parceiro outra', scopes: ['contacts:read'] },
      ],
      legacySummary: { total: 2, legacyInert: 0, revoked: 0 },
    });
    render(<ApiKeysPanel />);

    await screen.findByText('2 de 2 chaves');
    // Tudo no padrão: nenhum chip.
    expect(screen.queryByLabelText('Filtros ativos')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remover filtro/ })).toBeNull();

    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });

    // Quatro chips com o valor vigente de cada campo.
    expect(screen.getByText('Busca: parceiro')).toBeTruthy();
    expect(screen.getByText('Estado: Ativas')).toBeTruthy();
    expect(screen.getByText('Escopo: leads:read')).toBeTruthy();
    expect(screen.getByText('Ordenação: Nome A–Z')).toBeTruthy();
    expect(screen.getByText('4 filtros ativos')).toBeTruthy();

    // Remover o chip de escopo volta só o Escopo ao padrão.
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro de escopo leads:read' }));
    expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('active');
    expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
    expect(screen.queryByText('Escopo: leads:read')).toBeNull();
    expect(screen.getByText('3 filtros ativos')).toBeTruthy();
    // Limpar todos continua disponível (não duplicado pelos chips).
    expect(screen.getByRole('button', { name: 'Limpar todos os filtros' })).toBeTruthy();

    // Remover os chips restantes um a um esvazia a lista de chips.
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro de busca "parceiro"' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro de estado Ativas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro de ordenação Nome A–Z' }));
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('all');
    expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('server');
    expect(screen.queryByLabelText('Filtros ativos')).toBeNull();
    expect(screen.queryByText(/filtro.*ativo/)).toBeNull();
    expect(screen.getByText('2 de 2 chaves')).toBeTruthy();
  });

  it('foco após remover chip: próximo chip, Limpar todos e busca, nunca body', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [{ ...usable, id: 'k-ativa', name: 'parceiro ativa' }],
      legacySummary: { total: 1, legacyInert: 0, revoked: 0 },
    });
    render(<ApiKeysPanel />);

    await screen.findByText('1 de 1 chaves');
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });

    // Remover o primeiro chip (mouse/teclado, mesmo clique) foca o próximo.
    const searchChip = screen.getByRole('button', { name: 'Remover filtro de busca "parceiro"' });
    searchChip.focus();
    fireEvent.click(searchChip);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Remover filtro de estado Ativas' }),
    );

    // Remover o último chip da lista, restando outro, foca Limpar todos.
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro de ordenação Nome A–Z' }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Limpar todos os filtros' }),
    );

    // Remover o único chip restante foca a busca (Limpar todos some junto).
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro de estado Ativas' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Buscar chave'));
    expect(document.activeElement).not.toBe(document.body);
  });

  it('anúncio acessível ao remover chip: aria-live sr-only, sem duplicar role=status, foco preservado', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [{ ...usable, id: 'k-ativa', name: 'parceiro ativa' }],
      legacySummary: { total: 1, legacyInert: 0, revoked: 0 },
    });
    const { container } = render(<ApiKeysPanel />);

    await screen.findByText('1 de 1 chaves');
    // Região viva já existe (vazia) antes de qualquer remoção.
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion).toBeTruthy();
    expect(liveRegion?.className).toContain('sr-only');
    expect(liveRegion?.getAttribute('role')).toBeNull();
    expect(liveRegion?.textContent).toBe('');

    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });

    // Remover anuncia o filtro removido e quantos restam; foco preservado
    // (último chip da lista, restando outros: Limpar todos).
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro de escopo leads:read' }));
    expect(liveRegion?.textContent).toBe(
      'Filtro removido: Escopo: leads:read. Filtros restantes: 2.',
    );
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Limpar todos os filtros' }),
    );
    // Contagens visíveis sem role=status: a região sr-only é o canal único.
    const statusTexts = screen.getAllByRole('status').map((element) => element.textContent);
    expect(statusTexts).not.toContain('2 filtros ativos');
    expect(statusTexts).not.toContain('1 de 1 chaves');
    expect(statusTexts.some((text) => text?.includes('Filtro removido'))).toBe(false);

    // Remover até o último anuncia nenhum restante e a região persiste.
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro de busca "parceiro"' }));
    expect(liveRegion?.textContent).toBe('Filtro removido: Busca: parceiro. Filtros restantes: 1.');
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro de estado Ativas' }));
    expect(liveRegion?.textContent).toBe(
      'Filtro removido: Estado: Ativas. Filtros restantes: nenhum.',
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Buscar chave'));
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
  });

  it('anúncio acessível ao limpar todos: mesma região viva, foco na busca, sem duplicar', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [{ ...usable, id: 'k-ativa', name: 'parceiro ativa' }],
      legacySummary: { total: 1, legacyInert: 0, revoked: 0 },
    });
    const { container } = render(<ApiKeysPanel />);

    await screen.findByText('1 de 1 chaves');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion?.textContent).toBe('');

    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });

    // Limpar todos anuncia na mesma região dos chips; o botão some e o
    // foco vai à busca, nunca ao body.
    const clearAll = screen.getByRole('button', { name: 'Limpar todos os filtros' });
    clearAll.focus();
    fireEvent.click(clearAll);
    expect(liveRegion?.textContent).toBe(
      'Todos os filtros foram removidos. Filtros restantes: nenhum.',
    );
    expect(screen.queryByRole('button', { name: 'Limpar todos os filtros' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText('Buscar chave'));
    expect(document.activeElement).not.toBe(document.body);
    // Sem duplicar: nenhum role=status carrega o anúncio e a região é uma só.
    const statusTexts = screen.getAllByRole('status').map((element) => element.textContent);
    expect(statusTexts.some((text) => text?.includes('Todos os filtros'))).toBe(false);
    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);

    // Repetir o reset reanuncia (novo nó pela sequência) na mesma região.
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.click(screen.getByRole('button', { name: 'Limpar todos os filtros' }));
    expect(liveRegion?.textContent).toBe(
      'Todos os filtros foram removidos. Filtros restantes: nenhum.',
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Buscar chave'));
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
  });

  it('anúncio acessível nos botões parciais: mesma região viva, foco no controle limpo', async () => {
    const usable = {
      ...legacyKey,
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [{ ...usable, id: 'k-ativa', name: 'parceiro ativa' }],
      legacySummary: { total: 1, legacyInert: 0, revoked: 0 },
    });
    const { container } = render(<ApiKeysPanel />);

    await screen.findByText('1 de 1 chaves');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion?.textContent).toBe('');

    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });

    // Limpar estado anuncia na mesma região e foca o select Estado.
    const clearState = screen.getByRole('button', { name: 'Limpar estado' });
    clearState.focus();
    fireEvent.click(clearState);
    expect(liveRegion?.textContent).toBe('Filtro removido: Estado: Ativas. Filtros restantes: 3.');
    expect(screen.queryByRole('button', { name: 'Limpar estado' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText('Estado'));
    expect(document.activeElement).not.toBe(document.body);

    // Limpar escopo e Limpar ordenação seguem o mesmo padrão.
    fireEvent.click(screen.getByRole('button', { name: 'Limpar escopo' }));
    expect(liveRegion?.textContent).toBe(
      'Filtro removido: Escopo: leads:read. Filtros restantes: 2.',
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Escopo'));
    fireEvent.click(screen.getByRole('button', { name: 'Limpar ordenação' }));
    expect(liveRegion?.textContent).toBe(
      'Filtro removido: Ordenação: Nome A–Z. Filtros restantes: 1.',
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Ordenar por'));

    // Limpar busca reseta busca/estado/escopo, anuncia e foca a busca.
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }));
    expect(liveRegion?.textContent).toBe(
      'Busca, estado e escopo voltaram ao padrão. Filtros restantes: 1.',
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Buscar chave'));
    // Ordenação preservada pelo Limpar busca.
    expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
    // Sem duplicar: região única e nenhum role=status com o anúncio.
    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    const statusTexts = screen.getAllByRole('status').map((element) => element.textContent);
    expect(statusTexts.some((text) => text?.includes('voltaram ao padrão'))).toBe(false);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
  });

  it('anúncio acessível nos atalhos que aplicam filtro: lista e auditoria, região única', async () => {
    const usable = {
      ...legacyKey,
      id: 'k-ativa',
      name: 'parceiro ativa',
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [legacyKey, usable],
      legacySummary: { total: 2, legacyInert: 1, revoked: 0 },
    });
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        deniedSummary: {
          windowDays: 7,
          total: 2,
          byReason: {
            revoked: 2,
            expired: 0,
            organization_not_enabled: 0,
            insufficient_scope: 0,
            invalid: 0,
            other: 0,
          },
        },
      },
    });
    const { container } = render(<ApiKeysPanel />);

    await screen.findByText('2 de 2 chaves');
    // Região viva já existe (vazia) antes de qualquer atalho.
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion?.className).toContain('sr-only');
    expect(liveRegion?.getAttribute('role')).toBeNull();
    expect(liveRegion?.textContent).toBe('');

    // Atalho da lista anuncia filtro aplicado e o resultado visível.
    fireEvent.click(screen.getByRole('button', { name: 'Ver legadas inertes' }));
    expect(liveRegion?.textContent).toBe(
      'Filtro aplicado na lista: Estado: Legadas inertes. 1 de 2 chaves.',
    );
    expect(screen.getByText('1 de 2 chaves')).toBeTruthy();
    expect(document.activeElement).not.toBe(document.body);
    const firstAnnouncementNode = liveRegion?.firstElementChild;

    // Limpar e reaplicar o mesmo atalho reanuncia (novo nó pela sequência).
    fireEvent.click(screen.getByRole('button', { name: 'Limpar estado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver legadas inertes' }));
    expect(liveRegion?.textContent).toBe(
      'Filtro aplicado na lista: Estado: Legadas inertes. 1 de 2 chaves.',
    );
    expect(liveRegion?.firstElementChild).not.toBe(firstAnnouncementNode);

    // Atalho da auditoria anuncia na mesma região, com a contagem
    // carregada, e filtra pela ação.
    fireEvent.click(screen.getByRole('button', { name: 'Ver negações na auditoria' }));
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Filtro aplicado na auditoria: Ação: Acesso negado. 0 evento(s) carregado(s).',
      ),
    );
    expect(apiMock.auditEvents).toHaveBeenCalledWith(0, 20, {
      action: 'API_KEY_ACCESS_DENIED',
    });
    expect(document.activeElement).not.toBe(document.body);
    // Sem duplicar: região única e nenhum role=status com o anúncio.
    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
    const statusTexts = screen.getAllByRole('status').map((element) => element.textContent);
    expect(statusTexts.some((text) => text?.includes('Filtro aplicado'))).toBe(false);
  });

  it('atalho Ver legadas inertes filtra a lista preservando busca/ordenação; zero sem botão', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    try {
      const usable = {
        ...legacyKey,
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      };
      apiMock.activationStatus.mockResolvedValue({
        activation: { ...statusOff, legacySummary: { total: 3, legacyInert: 2, revoked: 0 } },
      });
      apiMock.list.mockResolvedValue({
        keys: [
          { ...legacyKey, id: 'k-leg', name: 'parceiro legada' },
          { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
          { ...legacyKey, id: 'k-outra', name: 'outra legada' },
        ],
        legacySummary: { total: 3, legacyInert: 2, revoked: 0 },
      });
      const { unmount } = render(<ApiKeysPanel />);

      const shortcut = await screen.findByRole('button', { name: 'Ver legadas inertes' });
      fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
      fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
      fireEvent.click(shortcut);

      // Só o Estado muda (mesmo helper do atalho de revogadas, que cobre
      // também a preservação do escopo): busca e ordenação são mantidas.
      expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('legacy');
      expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
      expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
      expect(screen.getByText('1 de 3 chaves')).toBeTruthy();
      expect(screen.queryByText('outra legada')).toBeNull();
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe('Chaves existentes');

      // Já filtrado: botão some e o aviso declara o estado.
      expect(screen.queryByRole('button', { name: 'Ver legadas inertes' })).toBeNull();
      expect(screen.getByText('Legadas inertes já filtradas na lista abaixo.')).toBeTruthy();

      // Trocar o Estado restaura o botão.
      fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'all' } });
      expect(screen.getByRole('button', { name: 'Ver legadas inertes' })).toBeTruthy();
      expect(screen.queryByText('Legadas inertes já filtradas na lista abaixo.')).toBeNull();
      unmount();

      // Zero legadas: sem aviso nem botão.
      apiMock.activationStatus.mockResolvedValue({
        activation: { ...statusOff, legacySummary: { total: 1, legacyInert: 0, revoked: 0 } },
      });
      apiMock.list.mockResolvedValue({
        keys: [{ ...usable, id: 'k-ativa', name: 'parceiro ativa' }],
        legacySummary: { total: 1, legacyInert: 0, revoked: 0 },
      });
      render(<ApiKeysPanel />);
      expect(await screen.findByText(/O acesso por chave está desligado/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Ver legadas inertes' })).toBeNull();
    } finally {
      // @ts-expect-error restaura o jsdom sem scrollIntoView
      HTMLElement.prototype.scrollIntoView = undefined;
    }
  });

  it('atalho Ver expirando filtra a lista preservando busca/escopo/ordenação; zero sem botão', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    try {
      const inTenDays = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
      const usable = {
        ...legacyKey,
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      };
      apiMock.activationStatus.mockResolvedValue({
        activation: {
          ...statusOff,
          expirationSummary: { windowDays: 30, expiringSoon: 2, expired: 0 },
        },
      });
      apiMock.list.mockResolvedValue({
        keys: [
          { ...usable, id: 'k-exp', name: 'parceiro expirando', expiresAt: inTenDays },
          { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
          { ...usable, id: 'k-outra', name: 'outra expirando', expiresAt: inTenDays },
        ],
        legacySummary: { total: 3, legacyInert: 0, revoked: 0 },
      });
      const { unmount } = render(<ApiKeysPanel />);

      const shortcut = await screen.findByRole('button', { name: 'Ver expirando' });
      fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
      fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
      fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
      fireEvent.click(shortcut);

      // Só o Estado muda: busca, escopo e ordenação são mantidos.
      expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('expiring');
      expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
      expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('leads:read');
      expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
      expect(screen.getByText('1 de 3 chaves')).toBeTruthy();
      expect(screen.queryByText('outra expirando')).toBeNull();
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe('Chaves existentes');

      // Já filtrado: botão some e o aviso declara o estado.
      expect(screen.queryByRole('button', { name: 'Ver expirando' })).toBeNull();
      expect(screen.getByText('Expirando já filtradas na lista abaixo.')).toBeTruthy();

      // Trocar o Estado restaura o botão.
      fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'all' } });
      expect(screen.getByRole('button', { name: 'Ver expirando' })).toBeTruthy();
      expect(screen.queryByText('Expirando já filtradas na lista abaixo.')).toBeNull();
      unmount();

      // Zero expirando (só expirada): aviso aparece, sem botão do atalho.
      apiMock.activationStatus.mockResolvedValue({
        activation: {
          ...statusOff,
          expirationSummary: { windowDays: 30, expiringSoon: 0, expired: 1 },
        },
      });
      apiMock.list.mockResolvedValue({
        keys: [{ ...usable, id: 'k-ativa', name: 'parceiro ativa' }],
        legacySummary: { total: 1, legacyInert: 0, revoked: 0 },
      });
      render(<ApiKeysPanel />);
      expect(await screen.findByText(/Faça a rotação/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Ver expirando' })).toBeNull();
    } finally {
      // @ts-expect-error restaura o jsdom sem scrollIntoView
      HTMLElement.prototype.scrollIntoView = undefined;
    }
  });

  it('atalho Ver expiradas filtra a lista preservando busca/escopo/ordenação e coexiste com Ver expirando; zero sem botão', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    try {
      const day = 24 * 60 * 60 * 1000;
      const usable = {
        ...legacyKey,
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      };
      apiMock.activationStatus.mockResolvedValue({
        activation: {
          ...statusOff,
          expirationSummary: { windowDays: 30, expiringSoon: 1, expired: 2 },
        },
      });
      apiMock.list.mockResolvedValue({
        keys: [
          {
            ...usable,
            id: 'k-expd',
            name: 'parceiro expirada',
            expiresAt: new Date(Date.now() - day).toISOString(),
          },
          {
            ...usable,
            id: 'k-expg',
            name: 'parceiro expirando',
            expiresAt: new Date(Date.now() + 10 * day).toISOString(),
          },
          { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
          {
            ...usable,
            id: 'k-outra',
            name: 'outra expirada',
            expiresAt: new Date(Date.now() - 2 * day).toISOString(),
          },
        ],
        legacySummary: { total: 4, legacyInert: 0, revoked: 0 },
      });
      const { unmount } = render(<ApiKeysPanel />);

      // Coexistência: os dois atalhos do aviso aparecem juntos.
      const shortcut = await screen.findByRole('button', { name: 'Ver expiradas' });
      expect(screen.getByRole('button', { name: 'Ver expirando' })).toBeTruthy();
      // Busca pelo escopo para o destaque <mark> não quebrar os nomes assertados.
      fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'leads' } });
      fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
      fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
      fireEvent.click(shortcut);

      // Só o Estado muda: busca, escopo e ordenação são mantidos.
      expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('expired');
      expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('leads');
      expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('leads:read');
      expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
      expect(screen.getByText('2 de 4 chaves')).toBeTruthy();
      expect(screen.getByText('parceiro expirada')).toBeTruthy();
      expect(screen.getByText('outra expirada')).toBeTruthy();
      expect(screen.queryByText('parceiro ativa')).toBeNull();
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe('Chaves existentes');

      // Já filtrado: botão some, aviso declara o estado e o outro atalho segue.
      expect(screen.queryByRole('button', { name: 'Ver expiradas' })).toBeNull();
      expect(screen.getByText('Expiradas já filtradas na lista abaixo.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Ver expirando' })).toBeTruthy();

      // Trocar o Estado restaura o botão.
      fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'all' } });
      expect(screen.getByRole('button', { name: 'Ver expiradas' })).toBeTruthy();
      expect(screen.queryByText('Expiradas já filtradas na lista abaixo.')).toBeNull();
      unmount();

      // Zero expiradas (só expirando): aviso aparece, sem botão de expiradas.
      apiMock.activationStatus.mockResolvedValue({
        activation: {
          ...statusOff,
          expirationSummary: { windowDays: 30, expiringSoon: 1, expired: 0 },
        },
      });
      apiMock.list.mockResolvedValue({
        keys: [{ ...usable, id: 'k-ativa', name: 'parceiro ativa' }],
        legacySummary: { total: 1, legacyInert: 0, revoked: 0 },
      });
      render(<ApiKeysPanel />);
      expect(await screen.findByRole('button', { name: 'Ver expirando' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Ver expiradas' })).toBeNull();
    } finally {
      // @ts-expect-error restaura o jsdom sem scrollIntoView
      HTMLElement.prototype.scrollIntoView = undefined;
    }
  });

  it('atalho Ver sem uso recente filtra a lista preservando busca/escopo/ordenação; zero sem botão', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    try {
      const day = 24 * 60 * 60 * 1000;
      const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
      const usable = {
        ...legacyKey,
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      };
      apiMock.activationStatus.mockResolvedValue({
        activation: { ...statusOff, usageSummary: { windowDays: 90, neverUsed: 1, stale: 1 } },
      });
      apiMock.list.mockResolvedValue({
        keys: [
          { ...usable, id: 'k-esq', name: 'parceiro esquecida', createdAt: ago(100) },
          {
            ...usable,
            id: 'k-parada',
            name: 'parceiro parada',
            createdAt: ago(200),
            lastUsedAt: ago(100),
          },
          { ...usable, id: 'k-nova', name: 'outra nova', createdAt: ago(1) },
        ],
        legacySummary: { total: 3, legacyInert: 0, revoked: 0 },
      });
      const { unmount } = render(<ApiKeysPanel />);

      const shortcut = await screen.findByRole('button', { name: 'Ver sem uso recente' });
      // Busca pelo escopo para o destaque <mark> não quebrar os nomes assertados.
      fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'leads' } });
      fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
      fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
      fireEvent.click(shortcut);

      // Só o Estado muda: busca, escopo e ordenação são mantidos.
      expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('stale');
      expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('leads');
      expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('leads:read');
      expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
      expect(screen.getByText('2 de 3 chaves')).toBeTruthy();
      expect(screen.getByText('parceiro esquecida')).toBeTruthy();
      expect(screen.getByText('parceiro parada')).toBeTruthy();
      expect(screen.queryByText('outra nova')).toBeNull();
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe('Chaves existentes');

      // Já filtrado: botão some e o aviso declara o estado.
      expect(screen.queryByRole('button', { name: 'Ver sem uso recente' })).toBeNull();
      expect(screen.getByText('Sem uso recente já filtradas na lista abaixo.')).toBeTruthy();

      // Trocar o Estado restaura o botão.
      fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'all' } });
      expect(screen.getByRole('button', { name: 'Ver sem uso recente' })).toBeTruthy();
      expect(screen.queryByText('Sem uso recente já filtradas na lista abaixo.')).toBeNull();
      unmount();

      // Zero sem uso: sem aviso nem botão do atalho.
      apiMock.activationStatus.mockResolvedValue({ activation: statusOff });
      apiMock.list.mockResolvedValue({
        keys: [{ ...usable, id: 'k-nova', name: 'outra nova', createdAt: ago(1) }],
        legacySummary: { total: 1, legacyInert: 0, revoked: 0 },
      });
      render(<ApiKeysPanel />);
      expect(await screen.findByText('Chaves existentes')).toBeTruthy();
      expect(screen.queryByText(/revogação não é automática/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Ver sem uso recente' })).toBeNull();
    } finally {
      // @ts-expect-error restaura o jsdom sem scrollIntoView
      HTMLElement.prototype.scrollIntoView = undefined;
    }
  });

  it('chave utilizável mais antiga: idade do generatedAt, só data sem carimbo, some ausente', async () => {
    const oldest = '2026-12-03T12:00:00.000Z';
    const oldestDate = new Date(oldest).toLocaleDateString('pt-BR');
    const withOldest = {
      ...statusOff,
      generatedAt: '2026-12-13T12:00:00.000Z',
      scopeSummary: { ...statusOff.scopeSummary, usableKeys: 1, oldestUsableCreatedAt: oldest },
    };
    apiMock.activationStatus.mockResolvedValue({ activation: withOldest });
    const { unmount } = render(<ApiKeysPanel />);
    expect(
      await screen.findByText(`Chave utilizável mais antiga criada em ${oldestDate} (10 dias).`),
    ).toBeTruthy();
    unmount();

    // Sem generatedAt válido, só a data — nenhuma idade inventada.
    apiMock.activationStatus.mockResolvedValue({
      activation: { ...withOldest, generatedAt: 'não-é-data' },
    });
    const second = render(<ApiKeysPanel />);
    expect(
      await screen.findByText(`Chave utilizável mais antiga criada em ${oldestDate}.`),
    ).toBeTruthy();
    second.unmount();

    // Ausente (null) e inválida: a linha some.
    apiMock.activationStatus.mockResolvedValue({ activation: statusOff });
    const third = render(<ApiKeysPanel />);
    expect(
      await screen.findByText('Nenhuma chave utilizável nesta organização (2 chave(s) no total).'),
    ).toBeTruthy();
    expect(screen.queryByText(/mais antiga criada em/)).toBeNull();
    third.unmount();

    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...withOldest,
        scopeSummary: { ...withOldest.scopeSummary, oldestUsableCreatedAt: 'não-é-data' },
      },
    });
    render(<ApiKeysPanel />);
    expect(await screen.findByText(/1 chave\(s\) utilizável\(is\)/)).toBeTruthy();
    expect(screen.queryByText(/mais antiga criada em/)).toBeNull();
  });

  it('atalho do aviso de negações filtra a auditoria, limpa a chave e foca a seção', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    try {
      apiMock.activationStatus.mockResolvedValue({
        activation: {
          ...statusOff,
          deniedSummary: {
            windowDays: 7,
            total: 2,
            byReason: {
              revoked: 2,
              expired: 0,
              organization_not_enabled: 0,
              insufficient_scope: 0,
              invalid: 0,
              other: 0,
            },
          },
        },
      });
      const deniedEvent = {
        id: 'e1',
        action: 'API_KEY_ACCESS_DENIED',
        entity: 'APIKey',
        entityId: 'k-legacy',
        actorId: 'apikey:k-legacy',
        apiKeyId: 'k-legacy',
        reason: 'revoked',
        scope: 'leads:read',
        route: 'GET /api/v1/leads',
        status: 401,
        keyName: null,
        keyScopes: null,
        timestamp: '2026-12-13T00:00:00.000Z',
      };
      apiMock.auditEvents.mockResolvedValue({
        events: [deniedEvent],
        pagination: { limit: 20, offset: 0, total: 2, hasMore: true },
      });
      render(<ApiKeysPanel />);
      const shortcut = await screen.findByRole('button', { name: 'Ver negações na auditoria' });

      // Avança a paginação e filtra por uma chave: o atalho deve reiniciar
      // em offset 0 e limpar o filtro de chave.
      fireEvent.click(await screen.findByText('Carregar mais'));
      await waitFor(() => expect(apiMock.auditEvents).toHaveBeenLastCalledWith(1, 20, {}));
      fireEvent.change(screen.getByLabelText('Chave'), { target: { value: 'k-legacy' } });
      await waitFor(() =>
        expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, { apiKeyId: 'k-legacy' }),
      );

      const callsBefore = apiMock.auditEvents.mock.calls.length;
      fireEvent.click(shortcut);
      await waitFor(() =>
        expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, {
          action: 'API_KEY_ACCESS_DENIED',
        }),
      );
      // Uma única requisição nova: a da troca de filtro.
      expect(apiMock.auditEvents.mock.calls.length).toBe(callsBefore + 1);
      expect((screen.getByLabelText('Ação') as HTMLSelectElement).value).toBe(
        'API_KEY_ACCESS_DENIED',
      );
      expect((screen.getByLabelText('Chave') as HTMLSelectElement).value).toBe('');
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe('Auditoria recente');

      // Filtro já aplicado: botão some e o estado é declarado, sem nova busca.
      expect(screen.queryByRole('button', { name: 'Ver negações na auditoria' })).toBeNull();
      expect(screen.getByText('Negações já filtradas na auditoria abaixo.')).toBeTruthy();
    } finally {
      // @ts-expect-error restaura o jsdom sem scrollIntoView
      HTMLElement.prototype.scrollIntoView = undefined;
    }
  });

  it('atalho das escritas recentes filtra a auditoria, limpa a chave e foca a seção', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    try {
      apiMock.activationStatus.mockResolvedValue({
        activation: {
          ...statusOff,
          writeSummary: {
            windowDays: 7,
            total: 2,
            byScope: { 'leads:write': 2, 'deals:write': 0, other: 0 },
          },
        },
      });
      apiMock.auditEvents.mockResolvedValue({
        events: [],
        pagination: { limit: 20, offset: 0, total: 0, hasMore: false },
      });
      render(<ApiKeysPanel />);
      const shortcut = await screen.findByRole('button', { name: 'Ver escritas na auditoria' });

      fireEvent.change(screen.getByLabelText('Chave'), { target: { value: 'k-legacy' } });
      await waitFor(() =>
        expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, { apiKeyId: 'k-legacy' }),
      );

      const callsBefore = apiMock.auditEvents.mock.calls.length;
      fireEvent.click(shortcut);
      await waitFor(() =>
        expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, {
          action: 'API_KEY_WRITE',
        }),
      );
      expect(apiMock.auditEvents.mock.calls.length).toBe(callsBefore + 1);
      expect((screen.getByLabelText('Ação') as HTMLSelectElement).value).toBe('API_KEY_WRITE');
      expect((screen.getByLabelText('Chave') as HTMLSelectElement).value).toBe('');
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe('Auditoria recente');

      expect(screen.queryByRole('button', { name: 'Ver escritas na auditoria' })).toBeNull();
      expect(screen.getByText('Escritas já filtradas na auditoria abaixo.')).toBeTruthy();
    } finally {
      // @ts-expect-error restaura o jsdom sem scrollIntoView
      HTMLElement.prototype.scrollIntoView = undefined;
    }
  });

  it('atalhos do ciclo filtram criações/revogações, limpam a chave e declaram já-filtrado', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    try {
      apiMock.activationStatus.mockResolvedValue({
        activation: {
          ...statusOff,
          lifecycleSummary: { windowDays: 7, created: 3, revoked: 1 },
        },
      });
      apiMock.auditEvents.mockResolvedValue({
        events: [],
        pagination: { limit: 20, offset: 0, total: 0, hasMore: false },
      });
      render(<ApiKeysPanel />);
      const createdShortcut = await screen.findByRole('button', { name: 'Ver criações' });
      const revokedShortcut = screen.getByRole('button', { name: 'Ver revogações' });

      fireEvent.change(screen.getByLabelText('Chave'), { target: { value: 'k-legacy' } });
      await waitFor(() =>
        expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, { apiKeyId: 'k-legacy' }),
      );

      let callsBefore = apiMock.auditEvents.mock.calls.length;
      fireEvent.click(createdShortcut);
      await waitFor(() =>
        expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, {
          action: 'API_KEY_CREATED',
        }),
      );
      expect(apiMock.auditEvents.mock.calls.length).toBe(callsBefore + 1);
      expect((screen.getByLabelText('Ação') as HTMLSelectElement).value).toBe('API_KEY_CREATED');
      expect((screen.getByLabelText('Chave') as HTMLSelectElement).value).toBe('');
      expect(scrollIntoView).toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe('Auditoria recente');
      expect(screen.queryByRole('button', { name: 'Ver criações' })).toBeNull();
      expect(screen.getByText('Criações já filtradas na auditoria abaixo.')).toBeTruthy();

      callsBefore = apiMock.auditEvents.mock.calls.length;
      fireEvent.click(revokedShortcut);
      await waitFor(() =>
        expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, {
          action: 'API_KEY_REVOKED',
        }),
      );
      expect(apiMock.auditEvents.mock.calls.length).toBe(callsBefore + 1);
      expect((screen.getByLabelText('Ação') as HTMLSelectElement).value).toBe('API_KEY_REVOKED');
      expect(screen.queryByRole('button', { name: 'Ver revogações' })).toBeNull();
      expect(screen.getByText('Revogações já filtradas na auditoria abaixo.')).toBeTruthy();
      // Trocar de atalho restaura o botão do outro tipo.
      expect(screen.getByRole('button', { name: 'Ver criações' })).toBeTruthy();
    } finally {
      // @ts-expect-error restaura o jsdom sem scrollIntoView
      HTMLElement.prototype.scrollIntoView = undefined;
    }
  });

  it('atalho do ciclo ausente quando o seu tipo está zerado', async () => {
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        lifecycleSummary: { windowDays: 7, created: 2, revoked: 0 },
      },
    });
    const { unmount } = render(<ApiKeysPanel />);
    expect(await screen.findByRole('button', { name: 'Ver criações' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver revogações' })).toBeNull();
    unmount();

    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        lifecycleSummary: { windowDays: 7, created: 0, revoked: 2 },
      },
    });
    render(<ApiKeysPanel />);
    expect(await screen.findByRole('button', { name: 'Ver revogações' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver criações' })).toBeNull();
  });

  it('chave bruta só aparece após criar, uma única vez', async () => {
    apiMock.create.mockResolvedValue({
      key: {
        ...legacyKey,
        id: 'k-new',
        name: 'parceiro',
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      },
      rawKey: 'bhk_segredo-de-teste',
    });
    render(<ApiKeysPanel />);
    await screen.findByText('Kill switch global');
    expect(screen.queryByText('bhk_segredo-de-teste')).toBeNull();

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'parceiro' } });
    fireEvent.click(screen.getByLabelText('leads:read'));
    fireEvent.click(screen.getByRole('button', { name: /Criar chave/ }));

    expect(await screen.findByText('bhk_segredo-de-teste')).toBeTruthy();
    expect(screen.getByText(/não será mostrada novamente/)).toBeTruthy();
    expect(apiMock.create).toHaveBeenCalledWith({
      name: 'parceiro',
      scopes: ['leads:read'],
      expiresInDays: null,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso da chave recém-criada' }));
    await waitFor(() => expect(screen.queryByText('bhk_segredo-de-teste')).toBeNull());
  });

  it('erro do backend aparece sem sucesso simulado', async () => {
    apiMock.list.mockRejectedValue(new Error('Sem permissão.'));
    render(<ApiKeysPanel />);

    expect(await screen.findByText('Sem permissão.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });

  it('carimbo dos resumos: formata generatedAt local e recarregar atualiza', async () => {
    const first = '2026-12-13T11:42:00.000Z';
    const second = '2026-12-13T12:05:00.000Z';
    const label = (iso: string) => {
      const date = new Date(iso);
      const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      return `Resumos atualizados em ${date.toLocaleDateString('pt-BR')} às ${time}.`;
    };
    apiMock.activationStatus
      .mockResolvedValueOnce({ activation: { ...statusOff, generatedAt: first } })
      .mockResolvedValue({ activation: { ...statusOff, generatedAt: second } });
    apiMock.revoke.mockResolvedValue({ success: true });
    render(<ApiKeysPanel />);

    expect(await screen.findByText(label(first))).toBeTruthy();

    // Recarregar o painel (aqui via revogação) troca pelo novo carimbo.
    fireEvent.click(screen.getByRole('button', { name: 'Revogar chave chave antiga' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar revogação da chave chave antiga' }),
    );
    expect(await screen.findByText(label(second))).toBeTruthy();
    expect(screen.queryByText(label(first))).toBeNull();
  });

  it('carimbo dos resumos: generatedAt inválido não quebra nem inventa hora', async () => {
    apiMock.activationStatus.mockResolvedValue({
      activation: { ...statusOff, generatedAt: 'não-é-data' },
    });
    render(<ApiKeysPanel />);

    expect(await screen.findByText('Kill switch global')).toBeTruthy();
    expect(screen.queryByText(/Resumos atualizados em/)).toBeNull();
    expect(screen.queryByText(/Invalid Date/)).toBeNull();
  });

  it('revogar exige confirmação', async () => {
    apiMock.revoke.mockResolvedValue({ success: true });
    render(<ApiKeysPanel />);
    await screen.findByText('chave antiga');

    fireEvent.click(screen.getByRole('button', { name: 'Revogar chave chave antiga' }));
    expect(apiMock.revoke).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar revogação da chave chave antiga' }),
    );
    await waitFor(() => expect(apiMock.revoke).toHaveBeenCalledWith('k-legacy'));
  });

  it('auditoria recente: motivo da negação visível e carregar mais anexa', async () => {
    const denied = {
      id: 'e1',
      action: 'API_KEY_ACCESS_DENIED',
      entity: 'APIKey',
      entityId: 'k1',
      actorId: 'apikey:k1',
      apiKeyId: 'k1',
      reason: 'revoked',
      scope: 'leads:read',
      route: 'GET /api/v1/leads',
      status: 401,
      keyName: null,
      keyScopes: null,
      timestamp: '2026-12-13T00:00:00.000Z',
    };
    apiMock.auditEvents
      .mockResolvedValueOnce({
        events: [denied],
        pagination: { limit: 20, offset: 0, total: 2, hasMore: true },
      })
      .mockResolvedValueOnce({
        events: [{ ...denied, id: 'e2', action: 'API_KEY_CREATED', reason: null }],
        pagination: { limit: 20, offset: 1, total: 2, hasMore: false },
      });
    render(<ApiKeysPanel />);

    expect(await screen.findByText('Auditoria recente')).toBeTruthy();
    expect(await screen.findAllByText('Acesso negado')).toHaveLength(2);
    expect(screen.getByText(/motivo revoked/)).toBeTruthy();

    fireEvent.click(screen.getByText('Carregar mais'));
    expect(await screen.findByText('Chave criada')).toBeTruthy();
    expect(apiMock.auditEvents).toHaveBeenLastCalledWith(1, 20, {});
  });

  it('busca sem acento por nome/escopo e filtro de estado na lista de chaves', async () => {
    const day = 24 * 60 * 60 * 1000;
    const base = { ...legacyKey, legacyInert: false, legacyReason: null };
    apiMock.list.mockResolvedValue({
      keys: [
        { ...base, id: 'k-active', name: 'Integração Parceiro', scopes: ['deals:write'] },
        {
          ...base,
          id: 'k-revoked',
          name: 'revogada um',
          scopes: ['leads:read'],
          revokedAt: '2026-12-10T00:00:00.000Z',
        },
        {
          ...base,
          id: 'k-expired',
          name: 'expirada um',
          scopes: ['leads:read'],
          expiresAt: new Date(Date.now() - day).toISOString(),
        },
        { ...legacyKey, id: 'k-legacy2', name: 'legada um' },
        {
          ...base,
          id: 'k-soon',
          name: 'vencendo um',
          scopes: ['contacts:read'],
          expiresAt: new Date(Date.now() + 5 * day).toISOString(),
        },
      ],
      legacySummary: { total: 5, legacyInert: 1 },
    });
    render(<ApiKeysPanel />);
    expect(await screen.findByText('Integração Parceiro')).toBeTruthy();
    expect(screen.getByText('5 de 5 chaves')).toBeTruthy();

    // Busca por nome sem acento/caixa.
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'INTEGRACAO' } });
    expect(screen.getByText('1 de 5 chaves')).toBeTruthy();
    expect(screen.queryByText('revogada um')).toBeNull();

    // Busca por escopo.
    fireEvent.change(screen.getByLabelText('Buscar chave'), {
      target: { value: 'contacts:read' },
    });
    expect(screen.getByText('vencendo um')).toBeTruthy();
    expect(screen.queryByText('Integração Parceiro')).toBeNull();

    // Vazio filtrado distinto de sem chaves.
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'nada-aqui' } });
    expect(screen.getByText('Nenhuma chave para esta busca/filtro.')).toBeTruthy();
    expect(screen.getByText('0 de 5 chaves')).toBeTruthy();

    // Limpar volta à lista completa.
    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }));
    expect(screen.getByText('5 de 5 chaves')).toBeTruthy();
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('');

    // Cada estado filtra pela classificação existente. Ativas = utilizáveis
    // (integração + vencendo); legada inerte não conta como ativa.
    const stateCases: [string, string, string][] = [
      ['active', '2 de 5 chaves', 'Integração Parceiro'],
      ['revoked', '1 de 5 chaves', 'revogada um'],
      ['expired', '1 de 5 chaves', 'expirada um'],
      ['legacy', '1 de 5 chaves', 'legada um'],
      ['expiring', '1 de 5 chaves', 'vencendo um'],
    ];
    for (const [value, count, visible] of stateCases) {
      fireEvent.change(screen.getByLabelText('Estado'), { target: { value } });
      expect(screen.getByText(count)).toBeTruthy();
      expect(screen.getByText(visible)).toBeTruthy();
    }
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'all' } });
    expect(screen.getByText('5 de 5 chaves')).toBeTruthy();
  });

  it('destaque da busca: <mark> sem acento/caixa em nome e escopos, texto original intacto', async () => {
    const base = { ...legacyKey, legacyInert: false, legacyReason: null };
    apiMock.list.mockResolvedValue({
      keys: [
        {
          ...base,
          id: 'k-integracao',
          name: 'Integração Integração',
          scopes: ['leads:read', 'deals:read'],
          invalidScopes: ['foo:read'],
        },
        { ...base, id: 'k-outra', name: 'outra chave', scopes: ['contacts:read'] },
      ],
      legacySummary: { total: 2, legacyInert: 0 },
    });
    const { container } = render(<ApiKeysPanel />);
    expect(await screen.findByText('Integração Integração')).toBeTruthy();
    // Sem termo, nenhum destaque.
    expect(container.querySelectorAll('mark')).toHaveLength(0);

    // Nome com acento: duas ocorrências destacadas, original preservado.
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'integracao' } });
    expect(screen.getByText('1 de 2 chaves')).toBeTruthy();
    let marks = [...container.querySelectorAll('mark')];
    expect(marks.map((mark) => mark.textContent)).toEqual(['Integração', 'Integração']);
    expect(marks[0].closest('p')?.textContent).toBe('Integração Integração');

    // Escopos (incl. inválido exibido): caixa do termo não importa.
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'READ' } });
    expect(screen.getByText('2 de 2 chaves')).toBeTruthy();
    marks = [...container.querySelectorAll('mark')];
    expect(marks.map((mark) => mark.textContent)).toEqual(['read', 'read', 'read', 'read']);
    expect(marks[0].closest('p')?.textContent).toBe('leads:read, deals:read');

    // Só espaços: sem destaque e lista completa, como termo vazio.
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: '   ' } });
    expect(screen.getByText('2 de 2 chaves')).toBeTruthy();
    expect(container.querySelectorAll('mark')).toHaveLength(0);
    expect(screen.getByText('Integração Integração')).toBeTruthy();
  });

  it('filtro por escopo: exato, combina com estado/busca, limpar restaura', async () => {
    const base = { ...legacyKey, legacyInert: false, legacyReason: null };
    // Catálogo completo do status: 6 concedíveis + reservado.
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        scopes: {
          grantable: [
            'leads:read',
            'leads:write',
            'contacts:read',
            'deals:read',
            'deals:write',
            'reports:read',
          ],
          reserved: ['webhooks:manage'],
        },
      },
    });
    apiMock.list.mockResolvedValue({
      keys: [
        { ...base, id: 'k-multi', name: 'multi um', scopes: ['leads:read', 'deals:write'] },
        {
          ...base,
          id: 'k-revoked-scope',
          name: 'revogada escopo',
          scopes: ['leads:read'],
          revokedAt: '2026-12-10T00:00:00.000Z',
        },
        {
          ...base,
          id: 'k-mixed',
          name: 'mista um',
          scopes: ['leads:read', 'foo:bar'],
          invalidScopes: ['foo:bar'],
        },
        { ...base, id: 'k-contacts', name: 'contatos um', scopes: ['contacts:read'] },
        { ...legacyKey, id: 'k-legacy-scope', name: 'legada escopo' },
        {
          ...legacyKey,
          id: 'k-reserved-only',
          name: 'reservada um',
          scopes: ['webhooks:manage'],
          legacyReason: 'no_grantable_scope' as const,
        },
      ],
      legacySummary: { total: 6, legacyInert: 2 },
    });
    render(<ApiKeysPanel />);
    expect(await screen.findByText('multi um')).toBeTruthy();
    expect(screen.getByText('6 de 6 chaves')).toBeTruthy();

    // Opções: Todos + 6 concedíveis do catálogo; reservado desabilitado,
    // como na criação.
    const scopeSelect = screen.getByLabelText('Escopo') as HTMLSelectElement;
    expect([...scopeSelect.options].map((option) => option.value)).toEqual([
      '',
      'leads:read',
      'leads:write',
      'contacts:read',
      'deals:read',
      'deals:write',
      'reports:read',
      'webhooks:manage',
    ]);
    expect(scopeSelect.options[7].disabled).toBe(true);
    expect(scopeSelect.options[7].textContent).toContain('— reservado');

    // Escopo exato: multi, revogada e mista carregam leads:read; legada sem
    // escopo, só-reservada e contatos ficam fora.
    fireEvent.change(scopeSelect, { target: { value: 'leads:read' } });
    expect(screen.getByText('3 de 6 chaves')).toBeTruthy();
    expect(screen.getByText('multi um')).toBeTruthy();
    expect(screen.getByText('revogada escopo')).toBeTruthy();
    expect(screen.getByText('mista um')).toBeTruthy();
    expect(screen.queryByText('contatos um')).toBeNull();
    expect(screen.queryByText('legada escopo')).toBeNull();
    expect(screen.queryByText('reservada um')).toBeNull();

    // Combina com estado: ativas com o escopo são multi + mista.
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    expect(screen.getByText('2 de 6 chaves')).toBeTruthy();
    expect(screen.queryByText('revogada escopo')).toBeNull();

    // Combina com busca.
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'mista' } });
    expect(screen.getByText('1 de 6 chaves')).toBeTruthy();
    expect(screen.queryByText('multi um')).toBeNull();

    // Limpar restaura busca, estado e escopo.
    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }));
    expect(screen.getByText('6 de 6 chaves')).toBeTruthy();
    expect(scopeSelect.value).toBe('');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('all');
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('');

    // Escopo sem nenhuma chave: vazio filtrado distinto, contagem zerada.
    fireEvent.change(scopeSelect, { target: { value: 'reports:read' } });
    expect(screen.getByText('Nenhuma chave para esta busca/filtro.')).toBeTruthy();
    expect(screen.getByText('0 de 6 chaves')).toBeTruthy();
  });

  it('ordenação da lista: cada critério, nulos por último, padrão e combinação com busca', async () => {
    const base = { ...legacyKey, legacyInert: false, legacyReason: null };
    // Ordem do servidor propositalmente diferente de qualquer ordenação.
    // Duas "alfa" provam o desempate por id (k-a1 antes de k-a2 no nome).
    apiMock.list.mockResolvedValue({
      keys: [
        {
          ...base,
          id: 'k-bravo',
          name: 'bravo',
          scopes: ['leads:read'],
          createdAt: '2026-12-03T00:00:00.000Z',
          expiresAt: '2027-01-10T00:00:00.000Z',
          lastUsedAt: '2026-12-05T00:00:00.000Z',
        },
        {
          ...base,
          id: 'k-a2',
          name: 'alfa',
          scopes: ['deals:read'],
          createdAt: '2026-12-04T00:00:00.000Z',
          expiresAt: null,
          lastUsedAt: null,
        },
        {
          ...base,
          id: 'k-charlie',
          name: 'charlie',
          scopes: ['contacts:read'],
          createdAt: '2026-12-02T00:00:00.000Z',
          expiresAt: '2026-12-20T00:00:00.000Z',
          lastUsedAt: '2026-12-12T00:00:00.000Z',
        },
        {
          ...base,
          id: 'k-a1',
          name: 'alfa',
          scopes: ['leads:write'],
          createdAt: '2026-12-01T00:00:00.000Z',
          expiresAt: '2026-12-25T00:00:00.000Z',
          lastUsedAt: '2026-12-10T00:00:00.000Z',
        },
        {
          ...base,
          id: 'k-delta',
          name: 'delta',
          scopes: ['deals:write'],
          createdAt: '2026-12-05T00:00:00.000Z',
          expiresAt: null,
          lastUsedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      legacySummary: { total: 5, legacyInert: 0 },
    });
    render(<ApiKeysPanel />);
    expect(await screen.findByText('bravo')).toBeTruthy();
    expect(screen.getByText('5 de 5 chaves')).toBeTruthy();

    // Ordem visível pelos botões Revogar; escopo distingue as duas "alfa".
    const visibleOrder = () =>
      screen.getAllByRole('button', { name: /Revogar chave/ }).map((button) => {
        const card = button.parentElement?.textContent ?? '';
        const scope = [
          'leads:read',
          'deals:read',
          'contacts:read',
          'leads:write',
          'deals:write',
        ].find((candidate) => card.includes(candidate));
        return scope;
      });

    // Padrão preserva a ordem do servidor.
    expect(visibleOrder()).toEqual([
      'leads:read',
      'deals:read',
      'contacts:read',
      'leads:write',
      'deals:write',
    ]);

    const sortCases: [string, string[]][] = [
      // Nome A–Z, desempate alfa por id: k-a1 (leads:write) antes de k-a2.
      ['name', ['leads:write', 'deals:read', 'leads:read', 'contacts:read', 'deals:write']],
      // Criação mais recente primeiro.
      ['created', ['deals:write', 'deals:read', 'leads:read', 'contacts:read', 'leads:write']],
      // Expiração mais próxima; sem expiração por último (desempate por nome).
      ['expires', ['contacts:read', 'leads:write', 'leads:read', 'deals:read', 'deals:write']],
      // Último uso mais recente; nunca usada por último.
      ['lastUsed', ['contacts:read', 'leads:write', 'leads:read', 'deals:write', 'deals:read']],
    ];
    for (const [value, expected] of sortCases) {
      fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value } });
      expect(visibleOrder()).toEqual(expected);
      expect(screen.getByText('5 de 5 chaves')).toBeTruthy();
    }

    // Combina com busca: ordenação vale sobre a lista filtrada.
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'alfa' } });
    expect(screen.getByText('2 de 5 chaves')).toBeTruthy();
    expect(visibleOrder()).toEqual(['leads:write', 'deals:read']);

    // Voltar ao padrão restaura a ordem do servidor (array não mutado).
    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }));
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'server' } });
    expect(visibleOrder()).toEqual([
      'leads:read',
      'deals:read',
      'contacts:read',
      'leads:write',
      'deals:write',
    ]);
  });

  it('filtros de auditoria: ação e chave reiniciam, carregar mais mantém, limpar volta', async () => {
    const event = {
      id: 'e1',
      action: 'API_KEY_ACCESS_DENIED',
      entity: 'APIKey',
      entityId: 'k-legacy',
      actorId: 'apikey:k-legacy',
      apiKeyId: 'k-legacy',
      reason: 'revoked',
      scope: 'leads:read',
      route: 'GET /api/v1/leads',
      status: 401,
      keyName: null,
      keyScopes: null,
      timestamp: '2026-12-13T00:00:00.000Z',
    };
    const page = (events: unknown[], hasMore: boolean) => ({
      events,
      pagination: { limit: 20, offset: 0, total: events.length, hasMore },
    });
    apiMock.auditEvents
      .mockResolvedValueOnce(page([event], true))
      .mockResolvedValueOnce(page([], false))
      .mockResolvedValueOnce(page([event], true))
      .mockResolvedValueOnce(page([{ ...event, id: 'e2' }], false))
      .mockResolvedValueOnce(page([event], false));
    render(<ApiKeysPanel />);
    expect(await screen.findAllByText('Acesso negado')).toHaveLength(2);
    // Seletor de chave inclui a chave da listagem (nome + id curto).
    expect(screen.getByRole('option', { name: /chave antiga/ })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Ação'), {
      target: { value: 'API_KEY_WRITE' },
    });
    expect(await screen.findByText('Nenhum evento de auditoria para este filtro.')).toBeTruthy();
    expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, { action: 'API_KEY_WRITE' });

    fireEvent.change(screen.getByLabelText('Chave'), { target: { value: 'k-legacy' } });
    await waitFor(() =>
      expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, {
        action: 'API_KEY_WRITE',
        apiKeyId: 'k-legacy',
      }),
    );
    expect(await screen.findAllByText('Acesso negado')).toHaveLength(2);

    fireEvent.click(screen.getByText('Carregar mais'));
    await waitFor(() =>
      expect(apiMock.auditEvents).toHaveBeenLastCalledWith(1, 20, {
        action: 'API_KEY_WRITE',
        apiKeyId: 'k-legacy',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await waitFor(() => expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, {}));
    expect((screen.getByLabelText('Ação') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Chave') as HTMLSelectElement).value).toBe('');
  });

  it('anúncio acessível nos filtros da auditoria: aplicar ação/chave e limpar, sem PII', async () => {
    const event = {
      id: 'e1',
      action: 'API_KEY_WRITE',
      entity: 'Lead',
      entityId: 'l1',
      actorId: 'apikey:k-legacy',
      apiKeyId: 'k-legacy',
      reason: null,
      scope: 'leads:write',
      route: 'POST /api/v1/leads',
      status: 201,
      keyName: 'chave antiga',
      keyScopes: null,
      timestamp: '2026-12-13T00:00:00.000Z',
    };
    const page = (events: unknown[]) => ({
      events,
      pagination: { limit: 20, offset: 0, total: events.length, hasMore: false },
    });
    apiMock.auditEvents
      .mockResolvedValueOnce(page([event]))
      .mockResolvedValueOnce(page([event, { ...event, id: 'e2' }]))
      .mockResolvedValueOnce(page([event]))
      .mockResolvedValueOnce(page([event, { ...event, id: 'e2' }]))
      .mockResolvedValueOnce(page([event, { ...event, id: 'e2' }]))
      .mockRejectedValueOnce(new Error('falha sintética da auditoria'));
    const { container } = render(<ApiKeysPanel />);
    await screen.findByText('Auditoria recente');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion?.textContent).toBe('');

    // Aplicar ação anuncia rótulo e contagem carregada.
    fireEvent.change(screen.getByLabelText('Ação'), { target: { value: 'API_KEY_WRITE' } });
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Filtro aplicado na auditoria: Ação: Escrita via chave. 2 evento(s) carregado(s).',
      ),
    );
    const firstAnnouncementNode = liveRegion?.firstElementChild;

    // Aplicar chave anuncia só "chave selecionada": sem nome, id, ator ou rota.
    fireEvent.change(screen.getByLabelText('Chave'), { target: { value: 'k-legacy' } });
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Filtro aplicado na auditoria: Ação: Escrita via chave; chave selecionada. 1 evento(s) carregado(s).',
      ),
    );
    expect(liveRegion?.textContent).not.toContain('k-legacy');
    expect(liveRegion?.textContent).not.toContain('chave antiga');
    expect(liveRegion?.textContent).not.toContain('POST /api/v1/leads');
    expect(liveRegion?.textContent).not.toContain('bhk_');

    // Limpar anuncia a remoção com a contagem e o foco vai ao filtro Ação
    // (o botão some), nunca ao corpo da página.
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Filtros da auditoria removidos. 2 evento(s) carregado(s).',
      ),
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Ação'));

    // Reaplicar o mesmo filtro reanuncia o mesmo texto com nó novo.
    fireEvent.change(screen.getByLabelText('Ação'), { target: { value: 'API_KEY_WRITE' } });
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Filtro aplicado na auditoria: Ação: Escrita via chave. 2 evento(s) carregado(s).',
      ),
    );
    expect(liveRegion?.firstElementChild).not.toBe(firstAnnouncementNode);

    // Falha ao aplicar não anuncia contagem nem sucesso simulado: o aviso
    // visível role="alert" comunica o erro e o anúncio anterior permanece.
    fireEvent.change(screen.getByLabelText('Chave'), { target: { value: 'k-legacy' } });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(liveRegion?.textContent).toBe(
      'Filtro aplicado na auditoria: Ação: Escrita via chave. 2 evento(s) carregado(s).',
    );

    // Sem duplicar: região única e nenhum role=status com o anúncio.
    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
    const statusTexts = screen.getAllByRole('status').map((element) => element.textContent);
    expect(statusTexts.some((text) => text?.includes('Filtro aplicado na auditoria'))).toBe(false);
  });

  it('exportar CSV da auditoria: desabilitado sem eventos, clique baixa o carregado', async () => {
    const createObjectURL = vi.fn(() => 'blob:auditoria');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    try {
      const { unmount } = render(<ApiKeysPanel />);
      const emptyButton = await screen.findByRole('button', { name: /Exportar auditoria CSV/ });
      expect((emptyButton as HTMLButtonElement).disabled).toBe(true);
      unmount();

      apiMock.auditEvents.mockResolvedValue({
        events: [
          {
            id: 'e1',
            action: 'API_KEY_WRITE',
            entity: 'Lead',
            entityId: 'l1',
            actorId: 'apikey:k1',
            apiKeyId: 'k1',
            reason: null,
            scope: 'leads:write',
            route: 'POST /api/v1/leads',
            status: 201,
            keyName: null,
            keyScopes: null,
            timestamp: '2026-12-13T00:00:00.000Z',
          },
        ],
        pagination: { limit: 20, offset: 0, total: 1, hasMore: false },
      });
      render(<ApiKeysPanel />);
      const button = await screen.findByRole('button', { name: /Exportar auditoria CSV/ });
      await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
      expect(screen.getByText(/só os 1 evento\(s\) carregados/)).toBeTruthy();

      fireEvent.click(button);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0][0] as Blob;
      expect(blob.type).toContain('text/csv');
      expect(click).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:auditoria');
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('copiar ID da chave: copia o id exato e mostra feedback; falha mostra erro sem sucesso', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    try {
      render(<ApiKeysPanel />);
      const button = await screen.findByRole('button', {
        name: 'Copiar ID da chave chave antiga',
      });
      expect(screen.getByText('ID k-legacy')).toBeTruthy();

      fireEvent.click(button);
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('k-legacy'));
      expect(await screen.findByText('ID copiado')).toBeTruthy();
      expect(screen.queryByText('Não foi possível copiar o ID.')).toBeNull();

      writeText.mockRejectedValueOnce(new Error('negado'));
      fireEvent.click(button);
      expect(await screen.findByText('Não foi possível copiar o ID.')).toBeTruthy();
      expect(screen.queryByText('ID copiado')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('exportar lista CSV: só visíveis do filtro vigente, desabilitado sem linhas', async () => {
    apiMock.list.mockResolvedValue({
      keys: [
        {
          ...legacyKey,
          id: 'k-parceiro',
          name: 'parceiro leads',
          scopes: ['leads:read'],
          legacyInert: false,
          legacyReason: null,
        },
        {
          ...legacyKey,
          id: 'k-contatos',
          name: 'contatos leitura',
          scopes: ['contacts:read'],
          legacyInert: false,
          legacyReason: null,
        },
      ],
      legacySummary: { total: 2, legacyInert: 0 },
    });
    const createObjectURL = vi.fn(() => 'blob:lista');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    try {
      render(<ApiKeysPanel />);
      const button = await screen.findByRole('button', { name: /Exportar lista CSV/ });
      expect((button as HTMLButtonElement).disabled).toBe(false);
      expect(screen.getByText(/só as 2 chave\(s\) visíveis/)).toBeTruthy();

      // Filtro de escopo vigente reflete no arquivo: só a chave de leads.
      fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
      expect(screen.getByText(/só as 1 chave\(s\) visíveis/)).toBeTruthy();
      fireEvent.click(button);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0][0] as Blob;
      expect(blob.type).toContain('text/csv');
      // jsdom Blob não tem .text(): lê via FileReader.
      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob);
      });
      expect(content).toContain('id;nome;escopos;estado;criada_iso');
      expect(content).toContain('k-parceiro;parceiro leads;leads:read;');
      expect(content).not.toContain('k-contatos');
      expect(content).not.toContain('bhk_');
      expect(click).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:lista');

      // Busca sem resultado: botão desabilitado, sem novo download.
      fireEvent.change(screen.getByLabelText('Buscar chave'), {
        target: { value: 'inexistente' },
      });
      expect((button as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(button);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('atualizar recarrega status, lista e auditoria uma vez, preservando filtros', async () => {
    const first = '2026-12-13T11:42:00.000Z';
    const second = '2026-12-13T12:05:00.000Z';
    const label = (iso: string) => {
      const date = new Date(iso);
      const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      return `Resumos atualizados em ${date.toLocaleDateString('pt-BR')} às ${time}.`;
    };
    const parceiro = {
      ...legacyKey,
      id: 'k-parceiro',
      name: 'parceiro leads',
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    const contatos = {
      ...legacyKey,
      id: 'k-contatos',
      name: 'contatos leitura',
      scopes: ['contacts:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [parceiro, contatos],
      legacySummary: { total: 2, legacyInert: 0 },
    });
    apiMock.activationStatus
      .mockResolvedValueOnce({ activation: { ...statusOff, generatedAt: first } })
      .mockResolvedValue({ activation: { ...statusOff, generatedAt: second } });
    const event = {
      id: 'e1',
      action: 'API_KEY_WRITE',
      entity: 'Lead',
      entityId: 'l1',
      actorId: 'apikey:k-parceiro',
      apiKeyId: 'k-parceiro',
      reason: null,
      scope: 'leads:write',
      route: 'POST /api/v1/leads',
      status: 201,
      keyName: null,
      keyScopes: null,
      timestamp: '2026-12-13T00:00:00.000Z',
    };
    const page = (events: unknown[], hasMore: boolean) => ({
      events,
      pagination: { limit: 20, offset: 0, total: events.length, hasMore },
    });
    apiMock.auditEvents
      .mockResolvedValueOnce(page([event], true))
      .mockResolvedValueOnce(page([event], true))
      .mockResolvedValueOnce(page([event], true))
      .mockResolvedValueOnce(page([{ ...event, id: 'e2' }], false))
      .mockResolvedValue(page([event], false));
    render(<ApiKeysPanel />);
    expect(await screen.findByText(label(first))).toBeTruthy();

    // Filtros vigentes da lista e da auditoria; auditoria avança de página.
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:read' } });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    fireEvent.change(screen.getByLabelText('Ação'), { target: { value: 'API_KEY_WRITE' } });
    await waitFor(() =>
      expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, { action: 'API_KEY_WRITE' }),
    );
    fireEvent.change(screen.getByLabelText('Chave'), { target: { value: 'k-parceiro' } });
    await waitFor(() =>
      expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, {
        action: 'API_KEY_WRITE',
        apiKeyId: 'k-parceiro',
      }),
    );
    fireEvent.click(screen.getByText('Carregar mais'));
    await waitFor(() =>
      expect(apiMock.auditEvents).toHaveBeenLastCalledWith(1, 20, {
        action: 'API_KEY_WRITE',
        apiKeyId: 'k-parceiro',
      }),
    );
    expect(screen.getAllByText('Escrita via chave')).toHaveLength(3);

    const counts = {
      list: apiMock.list.mock.calls.length,
      status: apiMock.activationStatus.mock.calls.length,
      audit: apiMock.auditEvents.mock.calls.length,
    };
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));

    // Carimbo novo prova o status recarregado; cada fonte, uma única vez.
    expect(await screen.findByText(label(second))).toBeTruthy();
    expect(apiMock.list.mock.calls.length).toBe(counts.list + 1);
    expect(apiMock.activationStatus.mock.calls.length).toBe(counts.status + 1);
    expect(apiMock.auditEvents.mock.calls.length).toBe(counts.audit + 1);
    // Auditoria volta à primeira página do filtro vigente.
    expect(apiMock.auditEvents).toHaveBeenLastCalledWith(0, 20, {
      action: 'API_KEY_WRITE',
      apiKeyId: 'k-parceiro',
    });
    expect(screen.getAllByText('Escrita via chave')).toHaveLength(2);

    // Busca/estado/escopo/ordenação e filtros de auditoria preservados.
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('active');
    expect((screen.getByLabelText('Escopo') as HTMLSelectElement).value).toBe('leads:read');
    expect((screen.getByLabelText('Ordenar por') as HTMLSelectElement).value).toBe('name');
    expect((screen.getByLabelText('Ação') as HTMLSelectElement).value).toBe('API_KEY_WRITE');
    expect((screen.getByLabelText('Chave') as HTMLSelectElement).value).toBe('k-parceiro');
    expect(screen.getByText('parceiro', { selector: 'mark' }).closest('p')?.textContent).toBe(
      'parceiro leads',
    );
    expect(screen.queryByText('contatos leitura')).toBeNull();
  });

  it('atualizar com erro mantém dados e filtros e oferece retry', async () => {
    render(<ApiKeysPanel />);
    expect(await screen.findByText('chave antiga')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'antiga' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'legacy' } });

    apiMock.list.mockRejectedValueOnce(new Error('Falha temporária.'));
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));

    expect(await screen.findByText(/Não foi possível atualizar: Falha temporária\./)).toBeTruthy();
    expect(screen.getByText(/dados anteriores e os filtros foram mantidos/)).toBeTruthy();
    // Tela e filtros intactos: nada foi apagado pela falha. O nome segue
    // inteiro, com o termo buscado destacado em <mark>.
    expect(screen.getByText('antiga', { selector: 'mark' }).closest('p')?.textContent).toBe(
      'chave antiga',
    );
    expect(screen.getByText('Kill switch global')).toBeTruthy();
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('antiga');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('legacy');

    fireEvent.click(screen.getByRole('button', { name: 'Tentar atualizar novamente' }));
    await waitFor(() => expect(screen.queryByText(/Não foi possível atualizar/)).toBeNull());
    expect(screen.getByText('antiga', { selector: 'mark' }).closest('p')?.textContent).toBe(
      'chave antiga',
    );
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('antiga');
  });

  it('clique repetido durante a atualização não duplica requisições', async () => {
    render(<ApiKeysPanel />);
    const button = await screen.findByRole('button', { name: /Atualizar/ });
    expect(screen.getByText('chave antiga')).toBeTruthy();

    let resolveList: (value: unknown) => void = () => undefined;
    apiMock.list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveList = resolve;
        }),
    );
    const counts = {
      list: apiMock.list.mock.calls.length,
      status: apiMock.activationStatus.mock.calls.length,
      audit: apiMock.auditEvents.mock.calls.length,
    };

    fireEvent.click(button);
    const refreshing = await screen.findByRole('button', { name: /Atualizando/ });
    expect((refreshing as HTMLButtonElement).disabled).toBe(true);
    // Dados bons continuam na tela durante a carga, sem skeleton.
    expect(screen.getByText('chave antiga')).toBeTruthy();
    expect(screen.queryByLabelText('Carregando chaves de API')).toBeNull();

    fireEvent.click(refreshing);
    fireEvent.click(refreshing);
    expect(apiMock.list.mock.calls.length).toBe(counts.list + 1);
    expect(apiMock.activationStatus.mock.calls.length).toBe(counts.status + 1);
    expect(apiMock.auditEvents.mock.calls.length).toBe(counts.audit + 1);

    resolveList({ keys: [legacyKey], legacySummary: { total: 1, legacyInert: 1 } });
    const done = await screen.findByRole('button', { name: /Atualizar/ });
    await waitFor(() => expect((done as HTMLButtonElement).disabled).toBe(false));
    expect(apiMock.list.mock.calls.length).toBe(counts.list + 1);
  });

  it('atualizar anuncia resultado na região viva: sucesso com contagens/hora, falha sem apagar dados', async () => {
    const generatedAt = '2026-12-13T12:05:00.000Z';
    const date = new Date(generatedAt);
    const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const label = `${date.toLocaleDateString('pt-BR')} às ${time}`;
    const parceiro = {
      ...legacyKey,
      id: 'k-parceiro',
      name: 'parceiro leads',
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [parceiro, legacyKey],
      legacySummary: { total: 2, legacyInert: 1 },
    });
    apiMock.activationStatus.mockResolvedValue({
      activation: {
        ...statusOff,
        generatedAt,
        scopeSummary: { ...statusOff.scopeSummary, usableKeys: 1 },
      },
    });
    apiMock.auditEvents.mockResolvedValue({
      events: [
        {
          id: 'e1',
          action: 'API_KEY_WRITE',
          entity: 'Lead',
          entityId: 'l1',
          actorId: 'apikey:k-parceiro',
          apiKeyId: 'k-parceiro',
          reason: null,
          scope: 'leads:write',
          route: 'POST /api/v1/leads',
          status: 201,
          keyName: null,
          keyScopes: null,
          timestamp: '2026-12-13T00:00:00.000Z',
        },
      ],
      pagination: { limit: 20, offset: 0, total: 1, hasMore: false },
    });
    const { container } = render(<ApiKeysPanel />);
    expect(await screen.findByText('parceiro leads')).toBeTruthy();
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    // Carga inicial não anuncia: só o Atualizar manual.
    expect(liveRegion?.textContent).toBe('');

    const successText = `Painel atualizado em ${label}. 2 chaves no total, 1 utilizável. 1 evento de auditoria carregado.`;
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    await waitFor(() => expect(liveRegion?.textContent).toBe(successText));
    const firstNode = liveRegion?.firstElementChild;
    // Sem duplicar em role=status/alert.
    const statusTexts = screen.getAllByRole('status').map((element) => element.textContent);
    expect(statusTexts.some((text) => text?.includes('Painel atualizado'))).toBe(false);

    // Repetir o Atualizar reanuncia com nó novo, mesmo com o mesmo texto.
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    await waitFor(() => expect(liveRegion?.firstElementChild).not.toBe(firstNode));
    expect(liveRegion?.textContent).toBe(successText);

    // Falha anuncia e mantém dados/filtros; retry com sucesso reanuncia.
    fireEvent.change(screen.getByLabelText('Buscar chave'), { target: { value: 'parceiro' } });
    apiMock.list.mockRejectedValueOnce(new Error('Falha temporária.'));
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'A atualização falhou: Falha temporária. Os dados exibidos e os filtros foram preservados.',
      ),
    );
    expect(screen.getByText('parceiro', { selector: 'mark' }).closest('p')?.textContent).toBe(
      'parceiro leads',
    );
    expect((screen.getByLabelText('Buscar chave') as HTMLInputElement).value).toBe('parceiro');
    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);

    fireEvent.click(screen.getByRole('button', { name: 'Tentar atualizar novamente' }));
    await waitFor(() => expect(liveRegion?.textContent).toBe(successText));
    expect(screen.queryByText(/Não foi possível atualizar/)).toBeNull();
  });

  it('Ctrl/⌘+Shift+K dentro do painel foca a busca; fora e Ctrl+K puro não; Esc limpa', async () => {
    render(
      <div>
        <button type="button">Fora do painel</button>
        <ApiKeysPanel />
      </div>,
    );
    const search = (await screen.findByLabelText('Buscar chave')) as HTMLInputElement;
    expect(search.getAttribute('aria-keyshortcuts')).toBe('Control+Shift+K Meta+Shift+K');
    expect(screen.getByText('Ctrl/⌘+Shift+K')).toBeTruthy();

    // Fora do painel: atalho não interfere nem rouba o foco.
    const outside = screen.getByRole('button', { name: 'Fora do painel' });
    outside.focus();
    fireEvent.keyDown(outside, { key: 'K', ctrlKey: true, shiftKey: true });
    expect(document.activeElement).toBe(outside);

    // Ctrl+K puro dentro do painel é da Command Palette: não foca a busca.
    const stateFilter = screen.getByLabelText('Estado');
    stateFilter.focus();
    fireEvent.keyDown(stateFilter, { key: 'k', ctrlKey: true });
    expect(document.activeElement).toBe(stateFilter);

    // Ctrl+Shift+K dentro do painel foca a busca e seleciona o termo.
    fireEvent.change(search, { target: { value: 'antiga' } });
    stateFilter.focus();
    fireEvent.keyDown(stateFilter, { key: 'K', ctrlKey: true, shiftKey: true });
    expect(document.activeElement).toBe(search);
    expect(search.selectionStart).toBe(0);
    expect(search.selectionEnd).toBe('antiga'.length);

    // ⌘+Shift+K também foca.
    stateFilter.focus();
    fireEvent.keyDown(stateFilter, { key: 'K', metaKey: true, shiftKey: true });
    expect(document.activeElement).toBe(search);

    // Esc no campo limpa a busca mantendo o foco.
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search.value).toBe('');
    expect(document.activeElement).toBe(search);
    expect(screen.getByText('chave antiga')).toBeTruthy();
  });

  it('copiar resumo: copia texto exato só de contagens; falha mostra erro sem sucesso', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    try {
      render(<ApiKeysPanel />);
      // Sem status carregado o botão ainda não existe (seção de ativação).
      expect(screen.queryByRole('button', { name: /Copiar resumo/ })).toBeNull();
      const button = await screen.findByRole('button', { name: /Copiar resumo/ });

      fireEvent.click(button);
      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(buildApiKeySummaryText(statusOff)),
      );
      const copied = writeText.mock.calls[0][0] as string;
      expect(copied).toContain('Legadas inertes: 1 de 2');
      expect(copied).not.toContain('chave antiga');
      expect(copied).not.toContain('k-legacy');
      expect(copied).not.toContain('bhk_');
      expect(await screen.findByText('Resumo copiado')).toBeTruthy();
      expect(screen.queryByText('Não foi possível copiar o resumo.')).toBeNull();

      writeText.mockRejectedValueOnce(new Error('negado'));
      fireEvent.click(button);
      expect(await screen.findByText('Não foi possível copiar o resumo.')).toBeTruthy();
      expect(screen.queryByText('Resumo copiado')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('anúncio acessível ao copiar ID e resumo: região viva única, sem valor copiado, reanuncia', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    try {
      const { container } = render(<ApiKeysPanel />);
      const copyId = await screen.findByRole('button', {
        name: 'Copiar ID da chave chave antiga',
      });
      const copySummary = await screen.findByRole('button', { name: /Copiar resumo/ });
      const liveRegion = container.querySelector('p[aria-live="polite"]');
      expect(liveRegion).toBeTruthy();
      expect(liveRegion?.textContent).toBe('');

      // Sucesso do ID: anuncia nome exibido, nunca o id nem segredo.
      fireEvent.click(copyId);
      await waitFor(() =>
        expect(liveRegion?.textContent).toBe('ID da chave chave antiga copiado.'),
      );
      expect(liveRegion?.textContent).not.toContain('k-legacy');
      expect(liveRegion?.textContent).not.toContain('bhk_');
      const firstNode = liveRegion?.firstElementChild;

      // Repetir reanuncia com nó novo, mesma região.
      fireEvent.click(copyId);
      await waitFor(() => expect(liveRegion?.firstElementChild).not.toBe(firstNode));
      expect(liveRegion?.textContent).toBe('ID da chave chave antiga copiado.');

      // Falha do ID anuncia sem sucesso simulado.
      writeText.mockRejectedValueOnce(new Error('negado'));
      fireEvent.click(copyId);
      await waitFor(() =>
        expect(liveRegion?.textContent).toBe(
          'Não foi possível copiar o ID da chave chave antiga. Copie manualmente.',
        ),
      );

      // Sucesso e falha do resumo na mesma região, sem o texto copiado.
      fireEvent.click(copySummary);
      await waitFor(() => expect(liveRegion?.textContent).toBe('Resumo do painel copiado.'));
      expect(liveRegion?.textContent).not.toContain('Legadas inertes');
      writeText.mockRejectedValueOnce(new Error('negado'));
      fireEvent.click(copySummary);
      await waitFor(() =>
        expect(liveRegion?.textContent).toBe(
          'Não foi possível copiar o resumo do painel. Copie manualmente.',
        ),
      );

      // Região única; feedbacks visíveis sem aria-live/role duplicando.
      expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
      expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
      expect(screen.getByText('Não foi possível copiar o resumo.').getAttribute('role')).toBeNull();
      expect(screen.getByText('Não foi possível copiar o ID.').getAttribute('role')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('baixar resumo .txt: baixa o texto exato do copiar, sem segredo', async () => {
    const createObjectURL = vi.fn(() => 'blob:resumo');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    let downloadedName = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedName = this.download;
    });
    try {
      render(<ApiKeysPanel />);
      // Sem status carregado o botão ainda não existe (seção de ativação).
      expect(screen.queryByRole('button', { name: /Baixar resumo \.txt/ })).toBeNull();
      const button = await screen.findByRole('button', { name: /Baixar resumo \.txt/ });

      fireEvent.click(button);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const blob = createObjectURL.mock.calls[0][0] as Blob;
      expect(blob.type).toBe('text/plain;charset=utf-8');
      // jsdom Blob não tem .text(): lê via FileReader.
      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob);
      });
      expect(content).toBe(buildApiKeySummaryText(statusOff));
      expect(content).not.toContain('chave antiga');
      expect(content).not.toContain('k-legacy');
      expect(content).not.toContain('bhk_');
      expect(downloadedName).toMatch(/^resumo-chaves-api-\d{4}-\d{2}-\d{2}\.txt$/);
      expect(click).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:resumo');
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('anúncio acessível nas exportações: região viva única, só contagem, reanuncia', async () => {
    apiMock.auditEvents.mockResolvedValue({
      events: [
        {
          id: 'e1',
          action: 'API_KEY_WRITE',
          entity: 'Lead',
          entityId: 'l1',
          actorId: 'apikey:k1',
          apiKeyId: 'k1',
          reason: null,
          scope: 'leads:write',
          route: 'POST /api/v1/leads',
          status: 201,
          keyName: null,
          keyScopes: null,
          timestamp: '2026-12-13T00:00:00.000Z',
        },
      ],
      pagination: { limit: 20, offset: 0, total: 1, hasMore: false },
    });
    const createObjectURL = vi.fn(() => 'blob:exportacao');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    try {
      const { container } = render(<ApiKeysPanel />);
      const exportKeys = await screen.findByRole('button', { name: /Exportar lista CSV/ });
      const exportAudit = await screen.findByRole('button', { name: /Exportar auditoria CSV/ });
      const downloadTxt = await screen.findByRole('button', { name: /Baixar resumo \.txt/ });
      await waitFor(() => expect((exportAudit as HTMLButtonElement).disabled).toBe(false));
      const liveRegion = container.querySelector('p[aria-live="polite"]');
      expect(liveRegion).toBeTruthy();
      expect(liveRegion?.textContent).toBe('');

      // CSV da lista: só a contagem visível, sem nome/id/segredo.
      fireEvent.click(exportKeys);
      await waitFor(() =>
        expect(liveRegion?.textContent).toBe('CSV da lista exportado com 1 chave(s) visível(is).'),
      );
      expect(liveRegion?.textContent).not.toContain('chave antiga');
      expect(liveRegion?.textContent).not.toContain('k-legacy');
      expect(liveRegion?.textContent).not.toContain('bhk_');
      const firstNode = liveRegion?.firstElementChild;

      // Repetir a exportação reanuncia com nó novo, mesma região.
      fireEvent.click(exportKeys);
      await waitFor(() => expect(liveRegion?.firstElementChild).not.toBe(firstNode));
      expect(liveRegion?.textContent).toBe('CSV da lista exportado com 1 chave(s) visível(is).');

      // CSV da auditoria: só a contagem carregada, sem ator/rota/PII.
      fireEvent.click(exportAudit);
      await waitFor(() =>
        expect(liveRegion?.textContent).toBe(
          'CSV da auditoria exportado com 1 evento(s) carregado(s).',
        ),
      );
      expect(liveRegion?.textContent).not.toContain('apikey:');
      expect(liveRegion?.textContent).not.toContain('/api/v1/leads');

      // Resumo .txt: só o total já exibido, sem o texto baixado.
      fireEvent.click(downloadTxt);
      await waitFor(() =>
        expect(liveRegion?.textContent).toBe(
          'Resumo do painel baixado em arquivo .txt com 2 chave(s) no total.',
        ),
      );
      expect(liveRegion?.textContent).not.toContain('Legadas inertes');
      expect(liveRegion?.textContent).not.toContain('bhk_');

      expect(createObjectURL).toHaveBeenCalledTimes(4);
      expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
      expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('anúncio acessível ao criar e revogar: região viva única, sem segredo, sucesso e falha', async () => {
    apiMock.create.mockResolvedValue({
      key: {
        ...legacyKey,
        id: 'k-new',
        name: 'parceiro',
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      },
      rawKey: 'bhk_segredo-de-teste',
    });
    apiMock.revoke.mockResolvedValue({ success: true });
    const { container } = render(<ApiKeysPanel />);
    await screen.findByText('Kill switch global');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion).toBeTruthy();
    expect(liveRegion?.textContent).toBe('');

    // Criar com sucesso: anuncia nome exibido, nunca chave bruta nem id.
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'parceiro' } });
    fireEvent.click(screen.getByLabelText('leads:read'));
    fireEvent.click(screen.getByRole('button', { name: /Criar chave/ }));
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Chave parceiro criada. A chave bruta é exibida uma única vez; copie e guarde agora.',
      ),
    );
    expect(await screen.findByText('bhk_segredo-de-teste')).toBeTruthy();
    expect(liveRegion?.textContent).not.toContain('bhk_');
    expect(liveRegion?.textContent).not.toContain('k-new');

    // Criar com falha: anuncia sem sucesso simulado.
    apiMock.create.mockRejectedValueOnce(new Error('Nome já existe.'));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'parceiro' } });
    fireEvent.click(screen.getByLabelText('leads:read'));
    fireEvent.click(screen.getByRole('button', { name: /Criar chave/ }));
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Não foi possível criar a chave parceiro: Nome já existe.',
      ),
    );
    expect(liveRegion?.textContent).not.toContain('bhk_');

    // Revogar com sucesso: anuncia nome exibido, nunca o id.
    fireEvent.click(screen.getByRole('button', { name: 'Revogar chave chave antiga' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar revogação da chave chave antiga' }),
    );
    await waitFor(() => expect(liveRegion?.textContent).toBe('Chave chave antiga revogada.'));
    expect(liveRegion?.textContent).not.toContain('k-legacy');
    const firstNode = liveRegion?.firstElementChild;

    // Revogar com falha: anuncia sem sucesso simulado e reanuncia (nó novo).
    apiMock.revoke.mockRejectedValueOnce(new Error('Sem permissão para revogar.'));
    fireEvent.click(screen.getByRole('button', { name: 'Revogar chave chave antiga' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar revogação da chave chave antiga' }),
    );
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Não foi possível revogar a chave chave antiga: Sem permissão para revogar.',
      ),
    );
    expect(liveRegion?.firstElementChild).not.toBe(firstNode);
    expect(liveRegion?.textContent).not.toContain('bhk_');

    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
  });

  it('anúncio acessível ao cancelar a revogação: região viva única, sem segredo, foco volta ao Revogar', async () => {
    const { container } = render(<ApiKeysPanel />);
    await screen.findByText('Kill switch global');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion).toBeTruthy();
    expect(liveRegion?.textContent).toBe('');

    // Cancelar anuncia só o nome exibido, não chama a API e o foco volta
    // ao botão Revogar da mesma chave (nunca ao body).
    fireEvent.click(screen.getByRole('button', { name: 'Revogar chave chave antiga' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Cancelar revogação da chave chave antiga' }),
    );
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Revogação da chave chave antiga cancelada. A chave não foi revogada.',
      ),
    );
    expect(apiMock.revoke).not.toHaveBeenCalled();
    expect(liveRegion?.textContent).not.toContain('k-legacy');
    expect(liveRegion?.textContent).not.toContain('bhk_');
    expect(
      screen.queryByRole('button', { name: 'Confirmar revogação da chave chave antiga' }),
    ).toBeNull();
    const revokeButton = screen.getByRole('button', { name: 'Revogar chave chave antiga' });
    await waitFor(() => expect(document.activeElement).toBe(revokeButton));
    const firstNode = liveRegion?.firstElementChild;

    // Repetir o cancelamento reanuncia com nó novo e mantém o foco.
    fireEvent.click(revokeButton);
    fireEvent.click(
      screen.getByRole('button', { name: 'Cancelar revogação da chave chave antiga' }),
    );
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Revogação da chave chave antiga cancelada. A chave não foi revogada.',
      ),
    );
    expect(liveRegion?.firstElementChild).not.toBe(firstNode);
    expect(apiMock.revoke).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Revogar chave chave antiga' }),
      ),
    );

    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
  });

  it('rótulos acessíveis específicos por chave: Revogar, Copiar ID, Confirmar e Cancelar sem id nem segredo', async () => {
    const parceiro = {
      ...legacyKey,
      id: 'k-parceiro',
      name: 'parceiro leads',
      scopes: ['leads:read'],
      legacyInert: false,
      legacyReason: null,
    };
    apiMock.list.mockResolvedValue({
      keys: [legacyKey, parceiro],
      legacySummary: { total: 2, legacyInert: 1 },
    });
    apiMock.revoke.mockResolvedValue({ ...parceiro, revokedAt: '2026-12-13T00:00:00.000Z' });
    render(<ApiKeysPanel />);
    await screen.findByText('Kill switch global');

    // Cada botão por chave nomeia a chave exibida, distinguível entre as
    // duas, sem id nem segredo no rótulo acessível.
    for (const name of [
      'Revogar chave chave antiga',
      'Revogar chave parceiro leads',
      'Copiar ID da chave chave antiga',
      'Copiar ID da chave parceiro leads',
    ]) {
      const button = screen.getByRole('button', { name });
      expect(button.getAttribute('aria-label')).toBe(name);
      expect(name).not.toContain('k-legacy');
      expect(name).not.toContain('k-parceiro');
      expect(name).not.toContain('bhk_');
    }
    // Nenhum rótulo genérico repetido entre chaves.
    expect(screen.queryByRole('button', { name: 'Revogar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copiar ID' })).toBeNull();

    // Confirmar/Cancelar da segunda chave também são específicos, e
    // confirmar revoga só ela.
    fireEvent.click(screen.getByRole('button', { name: 'Revogar chave parceiro leads' }));
    expect(
      screen.getByRole('button', { name: 'Cancelar revogação da chave parceiro leads' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirmar revogação' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirmar revogação da chave parceiro leads' }),
    );
    await waitFor(() => expect(apiMock.revoke).toHaveBeenCalledTimes(1));
    expect(apiMock.revoke).toHaveBeenCalledWith('k-parceiro');
  });

  it('anúncio acessível ao copiar a chave recém-criada: região viva única, sem segredo, sucesso e falha', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    try {
      apiMock.create.mockResolvedValue({
        key: {
          ...legacyKey,
          id: 'k-new',
          name: 'parceiro',
          scopes: ['leads:read'],
          legacyInert: false,
          legacyReason: null,
        },
        rawKey: 'bhk_segredo-de-teste',
      });
      const { container } = render(<ApiKeysPanel />);
      await screen.findByText('Kill switch global');
      const liveRegion = container.querySelector('p[aria-live="polite"]');
      expect(liveRegion).toBeTruthy();

      fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'parceiro' } });
      fireEvent.click(screen.getByLabelText('leads:read'));
      fireEvent.click(screen.getByRole('button', { name: /Criar chave/ }));
      expect(await screen.findByText('bhk_segredo-de-teste')).toBeTruthy();
      const copy = screen.getByRole('button', { name: 'Copiar' });

      // Sucesso: copia o valor exato, mas o anúncio nunca carrega o segredo.
      fireEvent.click(copy);
      await waitFor(() =>
        expect(liveRegion?.textContent).toBe(
          'Chave recém-criada copiada. Guarde-a agora; ela não será mostrada novamente.',
        ),
      );
      expect(writeText).toHaveBeenCalledWith('bhk_segredo-de-teste');
      expect(liveRegion?.textContent).not.toContain('bhk_');
      expect(liveRegion?.textContent).not.toContain('k-new');
      const firstNode = liveRegion?.firstElementChild;

      // Repetir reanuncia com nó novo, mesma região.
      fireEvent.click(copy);
      await waitFor(() => expect(liveRegion?.firstElementChild).not.toBe(firstNode));
      expect(liveRegion?.textContent).toBe(
        'Chave recém-criada copiada. Guarde-a agora; ela não será mostrada novamente.',
      );

      // Falha anuncia sem sucesso simulado e sem segredo; aviso preservado.
      writeText.mockRejectedValueOnce(new Error('negado'));
      fireEvent.click(copy);
      await waitFor(() =>
        expect(liveRegion?.textContent).toBe(
          'Não foi possível copiar a chave recém-criada. Copie manualmente agora.',
        ),
      );
      expect(liveRegion?.textContent).not.toContain('bhk_');
      expect(screen.getByText('bhk_segredo-de-teste')).toBeTruthy();

      expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
      expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('anúncio acessível ao fechar o aviso da chave recém-criada: região viva única, sem segredo, foco no Nome', async () => {
    apiMock.create.mockResolvedValue({
      key: {
        ...legacyKey,
        id: 'k-new',
        name: 'parceiro',
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      },
      rawKey: 'bhk_segredo-de-teste',
    });
    const { container } = render(<ApiKeysPanel />);
    await screen.findByText('Kill switch global');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion).toBeTruthy();

    const createAndClose = async (name: string) => {
      fireEvent.change(screen.getByLabelText('Nome'), { target: { value: name } });
      fireEvent.click(screen.getByLabelText('leads:read'));
      fireEvent.click(screen.getByRole('button', { name: /Criar chave/ }));
      expect(await screen.findByText('bhk_segredo-de-teste')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso da chave recém-criada' }));
      await waitFor(() =>
        expect(liveRegion?.textContent).toBe(
          'Aviso da chave recém-criada fechado. A chave não será mostrada novamente.',
        ),
      );
      // Aviso some (segredo fora da tela) e o anúncio nunca o carrega.
      expect(screen.queryByText('bhk_segredo-de-teste')).toBeNull();
      expect(liveRegion?.textContent).not.toContain('bhk_');
      expect(liveRegion?.textContent).not.toContain('k-new');
      // Foco volta ao campo Nome, nunca ao body.
      await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Nome')));
      return liveRegion?.firstElementChild;
    };

    const firstNode = await createAndClose('parceiro');
    // Repetir (nova chave, fechar de novo) reanuncia com nó novo.
    const secondNode = await createAndClose('parceiro dois');
    expect(secondNode).not.toBe(firstNode);

    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
  });

  it('anúncio acessível na paginação da auditoria: região viva única, só total, sem PII', async () => {
    const event = (id: string) => ({
      id,
      action: 'API_KEY_WRITE',
      entity: 'APIKey',
      entityId: 'k-legacy',
      actorId: 'apikey:k-legacy',
      apiKeyId: 'k-legacy',
      reason: null,
      scope: 'leads:write',
      route: 'POST /api/v1/leads',
      status: 201,
      keyName: 'chave antiga',
      keyScopes: ['leads:write'],
      timestamp: '2026-12-13T00:00:00.000Z',
    });
    apiMock.auditEvents
      .mockResolvedValueOnce({
        events: [event('e1')],
        pagination: { limit: 20, offset: 0, total: 3, hasMore: true },
      })
      .mockResolvedValueOnce({
        events: [event('e2')],
        pagination: { limit: 20, offset: 1, total: 3, hasMore: true },
      })
      .mockResolvedValueOnce({
        events: [event('e3')],
        pagination: { limit: 20, offset: 2, total: 3, hasMore: false },
      });
    const { container } = render(<ApiKeysPanel />);
    await screen.findByText('Auditoria recente');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion).toBeTruthy();
    expect(liveRegion?.textContent).toBe('');

    // Carregar mais anuncia só o total carregado, sem nome/id/ator/rota.
    fireEvent.click(screen.getByText('Carregar mais'));
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Mais eventos de auditoria carregados. 2 evento(s) carregado(s) no total.',
      ),
    );
    expect(apiMock.auditEvents).toHaveBeenLastCalledWith(1, 20, {});
    expect(liveRegion?.textContent).not.toContain('chave antiga');
    expect(liveRegion?.textContent).not.toContain('k-legacy');
    expect(liveRegion?.textContent).not.toContain('apikey:');
    expect(liveRegion?.textContent).not.toContain('/api/v1/leads');
    const firstNode = liveRegion?.firstElementChild;

    // Última página reanuncia com nó novo, declara o fim e o foco não cai
    // no body quando o botão some.
    fireEvent.click(screen.getByText('Carregar mais'));
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Mais eventos de auditoria carregados. 3 evento(s) carregado(s) no total. Não há mais eventos para o filtro vigente.',
      ),
    );
    expect(apiMock.auditEvents).toHaveBeenLastCalledWith(2, 20, {});
    expect(liveRegion?.firstElementChild).not.toBe(firstNode);
    expect(screen.queryByText('Carregar mais')).toBeNull();
    expect(document.activeElement).toBe(screen.getByText('Auditoria recente'));
    expect(document.activeElement).not.toBe(document.body);

    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
    const statusTexts = screen.queryAllByRole('status').map((el) => el.textContent);
    expect(statusTexts.some((text) => text?.includes('Mais eventos de auditoria'))).toBe(false);
  });

  it('falha ao carregar mais auditoria não anuncia contagem nem sucesso simulado', async () => {
    apiMock.auditEvents
      .mockResolvedValueOnce({
        events: [
          {
            id: 'e1',
            action: 'API_KEY_CREATED',
            entity: 'APIKey',
            entityId: 'k-legacy',
            actorId: 'user-1',
            apiKeyId: 'k-legacy',
            reason: null,
            scope: null,
            route: null,
            status: null,
            keyName: 'chave antiga',
            keyScopes: ['leads:read'],
            timestamp: '2026-12-13T00:00:00.000Z',
          },
        ],
        pagination: { limit: 20, offset: 0, total: 2, hasMore: true },
      })
      .mockRejectedValueOnce(new Error('Falha ao carregar a auditoria.'));
    const { container } = render(<ApiKeysPanel />);
    await screen.findByText('Auditoria recente');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion?.textContent).toBe('');

    fireEvent.click(screen.getByText('Carregar mais'));
    expect(await screen.findByText('Falha ao carregar a auditoria.')).toBeTruthy();
    expect(liveRegion?.textContent).toBe('');
    // Evento já carregado preservado (rótulo também aparece nos resumos).
    expect(screen.getAllByText('Chave criada').length).toBeGreaterThan(0);
  });

  it('anúncio acessível nos controles da lista: busca com debounce, estado, escopo e ordenação', async () => {
    const usable = { ...legacyKey, scopes: ['leads:read'], legacyInert: false, legacyReason: null };
    apiMock.list.mockResolvedValue({
      keys: [
        { ...usable, id: 'k-ativa', name: 'parceiro ativa' },
        {
          ...usable,
          id: 'k-revogada',
          name: 'parceiro revogada',
          scopes: ['leads:write'],
          revokedAt: '2026-12-02T00:00:00.000Z',
        },
        legacyKey,
      ],
      legacySummary: { total: 3, legacyInert: 1, revoked: 1 },
    });
    const { container } = render(<ApiKeysPanel />);
    await screen.findByText('3 de 3 chaves');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion?.textContent).toBe('');

    // Estado anuncia rótulo e N de M com busca/escopo vigentes.
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'active' } });
    expect(liveRegion?.textContent).toBe(
      'Filtro aplicado na lista: Estado: Ativas. 1 de 3 chaves.',
    );

    // Escopo combina com o estado vigente; voltar a todos também anuncia.
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: 'leads:write' } });
    expect(liveRegion?.textContent).toBe(
      'Filtro aplicado na lista: Escopo: leads:write. 0 de 3 chaves.',
    );
    fireEvent.change(screen.getByLabelText('Escopo'), { target: { value: '' } });
    expect(liveRegion?.textContent).toBe(
      'Filtro aplicado na lista: Escopo: todos os escopos. 1 de 3 chaves.',
    );

    // Ordenação anuncia o rótulo e reanuncia com nó novo ao repetir o ciclo.
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    expect(liveRegion?.textContent).toBe('Ordenação aplicada na lista: Nome A–Z. 1 de 3 chaves.');
    const sortNode = liveRegion?.firstElementChild;
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'server' } });
    expect(liveRegion?.textContent).toBe(
      'Ordenação aplicada na lista: Padrão do servidor. 1 de 3 chaves.',
    );
    expect(liveRegion?.firstElementChild).not.toBe(sortNode);

    // Busca anuncia só após o debounce, sem o termo digitado (pode ser
    // segredo colado) e só com o resultado assentado.
    vi.useFakeTimers();
    try {
      const search = screen.getByLabelText('Buscar chave');
      fireEvent.change(search, { target: { value: 'bhk_segredo' } });
      fireEvent.change(search, { target: { value: 'parceiro' } });
      expect(liveRegion?.textContent).toContain('Ordenação aplicada');
      act(() => vi.advanceTimersByTime(600));
      expect(liveRegion?.textContent).toBe('Busca aplicada na lista: 1 de 3 chaves.');
      expect(liveRegion?.textContent).not.toContain('parceiro');
      expect(liveRegion?.textContent).not.toContain('bhk_');

      // Limpar a busca anuncia o resultado com os demais filtros vigentes.
      fireEvent.change(search, { target: { value: '' } });
      act(() => vi.advanceTimersByTime(600));
      expect(liveRegion?.textContent).toBe('Busca limpa na lista: 1 de 3 chaves.');

      // Outra ação de filtro cancela o anúncio de busca pendente (velho).
      fireEvent.change(search, { target: { value: 'zzz' } });
      fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'all' } });
      expect(liveRegion?.textContent).toBe(
        'Filtro aplicado na lista: Estado: Todas. 0 de 3 chaves.',
      );
      act(() => vi.advanceTimersByTime(1000));
      expect(liveRegion?.textContent).toBe(
        'Filtro aplicado na lista: Estado: Todas. 0 de 3 chaves.',
      );
    } finally {
      vi.useRealTimers();
    }

    // Região única; contagens visíveis sem role=status duplicando.
    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
    const statusTexts = screen.queryAllByRole('status').map((el) => el.textContent);
    expect(statusTexts.some((text) => text?.includes('de 3 chaves'))).toBe(false);
    expect(statusTexts.some((text) => text?.includes('Filtro aplicado na lista'))).toBe(false);
  });

  it('anúncio acessível na validação da criação: região viva única, foco no campo, sem chamar a API', async () => {
    apiMock.create.mockResolvedValue({
      key: {
        ...legacyKey,
        id: 'k-new',
        name: 'parceiro',
        scopes: ['leads:read'],
        legacyInert: false,
        legacyReason: null,
      },
      rawKey: 'bhk_segredo-de-teste',
    });
    const { container } = render(<ApiKeysPanel />);
    await screen.findByText('Kill switch global');
    const liveRegion = container.querySelector('p[aria-live="polite"]');
    expect(liveRegion).toBeTruthy();
    expect(liveRegion?.textContent).toBe('');
    const create = screen.getByRole('button', { name: /Criar chave/ });
    const nameInput = screen.getByLabelText('Nome') as HTMLInputElement;
    const expiresInput = screen.getByLabelText('Expira em (dias, opcional)') as HTMLInputElement;

    // Formulário vazio: anuncia nome e escopos, foca o nome, não cria.
    fireEvent.click(create);
    expect(liveRegion?.textContent).toBe(
      'Não foi possível criar a chave. Informe um nome para a chave. Selecione pelo menos um escopo.',
    );
    expect(document.activeElement).toBe(nameInput);
    expect(nameInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Informe um nome para a chave.')).toBeTruthy();
    expect(screen.getByText('Selecione pelo menos um escopo.')).toBeTruthy();
    expect(apiMock.create).not.toHaveBeenCalled();
    const firstNode = liveRegion?.firstElementChild;

    // Repetir reanuncia com nó novo, mesma região.
    fireEvent.click(create);
    expect(liveRegion?.firstElementChild).not.toBe(firstNode);
    expect(liveRegion?.textContent).toBe(
      'Não foi possível criar a chave. Informe um nome para a chave. Selecione pelo menos um escopo.',
    );

    // Corrigir o nome limpa só o erro dele; sem escopo, foca o 1º escopo.
    fireEvent.change(nameInput, { target: { value: 'parceiro' } });
    expect(screen.queryByText('Informe um nome para a chave.')).toBeNull();
    fireEvent.click(create);
    expect(liveRegion?.textContent).toBe(
      'Não foi possível criar a chave. Selecione pelo menos um escopo.',
    );
    expect(document.activeElement).toBe(screen.getByLabelText('leads:read'));
    expect(apiMock.create).not.toHaveBeenCalled();

    // Expiração fora da regra (inteiro 1–3650 ou vazia): anuncia e foca.
    fireEvent.click(screen.getByLabelText('leads:read'));
    expect(screen.queryByText('Selecione pelo menos um escopo.')).toBeNull();
    fireEvent.change(expiresInput, { target: { value: '0' } });
    fireEvent.click(create);
    expect(liveRegion?.textContent).toBe(
      'Não foi possível criar a chave. A expiração deve ser um número inteiro de dias entre 1 e 3650, ou ficar vazia.',
    );
    expect(document.activeElement).toBe(expiresInput);
    expect(expiresInput.getAttribute('aria-invalid')).toBe('true');
    expect(apiMock.create).not.toHaveBeenCalled();

    // Corrigida a expiração, cria com os valores exatos e limpa os erros.
    fireEvent.change(expiresInput, { target: { value: '30' } });
    fireEvent.click(create);
    await waitFor(() =>
      expect(liveRegion?.textContent).toBe(
        'Chave parceiro criada. A chave bruta é exibida uma única vez; copie e guarde agora.',
      ),
    );
    expect(apiMock.create).toHaveBeenCalledWith({
      name: 'parceiro',
      scopes: ['leads:read'],
      expiresInDays: 30,
    });
    expect(screen.queryByText(/expiração deve ser/)).toBeNull();
    expect(liveRegion?.textContent).not.toContain('bhk_');

    expect(container.querySelectorAll('p[aria-live="polite"]')).toHaveLength(1);
    expect(container.querySelector('p[aria-live="polite"]')).toBe(liveRegion);
  });
});
