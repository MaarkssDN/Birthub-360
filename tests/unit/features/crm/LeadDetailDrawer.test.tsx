// @vitest-environment jsdom
/**
 * Cobertura do PR #549 para LeadDetailDrawer.tsx (199/199 linhas descobertas):
 * carregamento, erro 404 vs rede+retry, Escape/backdrop, troca de status/owner,
 * nota, enriquecimento, qualificação BANT, exclusão com confirmação, ligação de
 * voz, export Bitrix e abertura do painel WhatsApp.
 */
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
  exportLead: vi.fn(),
  confirm: vi.fn(),
  setActiveRecord: vi.fn(),
  clearActiveRecord: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  soundPlay: vi.fn(),
  unifiedItems: [] as unknown[],
}));

vi.mock('framer-motion', async () => {
  const React = await import('react');
  const strip = ({ children, ...rest }: Record<string, unknown>) => {
    const {
      variants,
      initial,
      animate,
      exit,
      transition,
      whileHover,
      whileTap,
      whileFocus,
      whileInView,
      viewport,
      layout,
      ...domProps
    } = rest;
    return React.createElement('div', domProps, children);
  };
  const MotionDiv = React.forwardRef(strip as never);
  return {
    motion: new Proxy(
      {},
      {
        get: () => MotionDiv,
      },
    ),
    useReducedMotion: () => true,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  };
});

vi.mock('../../../../src/lib/api.js', () => ({
  api: {
    get: (...a: unknown[]) => mocks.apiGet(...a),
    post: (...a: unknown[]) => mocks.apiPost(...a),
    put: (...a: unknown[]) => mocks.apiPut(...a),
    delete: (...a: unknown[]) => mocks.apiDelete(...a),
  },
}));
vi.mock('../../../../src/lib/api', () => ({
  api: {
    get: (...a: unknown[]) => mocks.apiGet(...a),
    post: (...a: unknown[]) => mocks.apiPost(...a),
    put: (...a: unknown[]) => mocks.apiPut(...a),
    delete: (...a: unknown[]) => mocks.apiDelete(...a),
  },
}));

vi.mock('../../../../src/lib/soundEffects.js', () => ({ SoundFX: { play: mocks.soundPlay } }));
vi.mock('../../../../src/lib/soundEffects', () => ({ SoundFX: { play: mocks.soundPlay } }));

vi.mock('../../../../src/lib/toast.js', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));
vi.mock('../../../../src/lib/toast', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

vi.mock('../../../../src/lib/motion.js', () => ({
  drawerSlideRight: {},
  modalBackdropMotion: {},
}));
vi.mock('../../../../src/lib/motion', () => ({
  drawerSlideRight: {},
  modalBackdropMotion: {},
}));

vi.mock('../../../../src/contexts/AuthContext.js', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', name: 'Teste User' } }),
}));
vi.mock('../../../../src/contexts/AuthContext', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', name: 'Teste User' } }),
}));

vi.mock('../../../../src/hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ playbook: 'logistica', info: { label: 'Logística' } }),
}));
vi.mock('../../../../src/hooks/useActivePlaybook', () => ({
  useActivePlaybook: () => ({ playbook: 'logistica', info: { label: 'Logística' } }),
}));

vi.mock('../../../../src/hooks/useActiveRecord.js', () => ({
  useActiveRecord: () => ({
    setActiveRecord: mocks.setActiveRecord,
    clearActiveRecord: mocks.clearActiveRecord,
  }),
}));
vi.mock('../../../../src/hooks/useActiveRecord', () => ({
  useActiveRecord: () => ({
    setActiveRecord: mocks.setActiveRecord,
    clearActiveRecord: mocks.clearActiveRecord,
  }),
}));

vi.mock('../../../../src/components/ui/ConfirmDialog.js', () => ({
  useConfirmDialog: () => ({ confirm: mocks.confirm, dialog: null }),
}));
vi.mock('../../../../src/components/ui/ConfirmDialog', () => ({
  useConfirmDialog: () => ({ confirm: mocks.confirm, dialog: null }),
}));

vi.mock('../../../../src/components/crm/EntityAttachments.js', () => ({
  EntityAttachments: () => null,
}));
vi.mock('../../../../src/components/crm/EntityAttachments', () => ({
  EntityAttachments: () => null,
}));

vi.mock('../../../../src/components/ui/AIEmailGenerator.js', () => ({
  AIEmailGenerator: () => <div data-testid="ai-email-gen" />,
}));
vi.mock('../../../../src/components/ui/AIEmailGenerator', () => ({
  AIEmailGenerator: () => <div data-testid="ai-email-gen" />,
}));

vi.mock('../../../../src/features/copiloto-ia/components/LeadCopilotoPanel.js', () => ({
  LeadCopilotoPanel: () => <div data-testid="copiloto-panel" />,
}));
vi.mock('../../../../src/features/copiloto-ia/components/LeadCopilotoPanel', () => ({
  LeadCopilotoPanel: () => <div data-testid="copiloto-panel" />,
}));

vi.mock('../../../../src/features/integrations/whatsapp/components/WhatsAppChatPanel.js', () => ({
  WhatsAppChatPanel: ({ phone, onClose }: { phone: string; onClose: () => void }) => (
    <div data-testid="whatsapp-panel" data-phone={phone}>
      <button type="button" onClick={onClose}>
        fechar whatsapp
      </button>
    </div>
  ),
}));
vi.mock('../../../../src/features/integrations/whatsapp/components/WhatsAppChatPanel', () => ({
  WhatsAppChatPanel: ({ phone, onClose }: { phone: string; onClose: () => void }) => (
    <div data-testid="whatsapp-panel" data-phone={phone}>
      <button type="button" onClick={onClose}>
        fechar whatsapp
      </button>
    </div>
  ),
}));

vi.mock('../../../../src/features/intelligence/components/PredictiveScoringNbaCard.js', () => ({
  PredictiveScoringNbaCard: () => <div data-testid="nba-card" />,
}));
vi.mock('../../../../src/features/intelligence/components/PredictiveScoringNbaCard', () => ({
  PredictiveScoringNbaCard: () => <div data-testid="nba-card" />,
}));

vi.mock('../../../../src/features/integrations/bitrix/bitrix.api.js', () => ({
  bitrixApi: { exportLead: (...a: unknown[]) => mocks.exportLead(...a) },
}));
vi.mock('../../../../src/features/integrations/bitrix/bitrix.api', () => ({
  bitrixApi: { exportLead: (...a: unknown[]) => mocks.exportLead(...a) },
}));

vi.mock('../../../../src/features/crm/hooks/useUnifiedLeadConversation.js', () => ({
  useUnifiedLeadConversation: () => ({ items: mocks.unifiedItems }),
}));
vi.mock('../../../../src/features/crm/hooks/useUnifiedLeadConversation', () => ({
  useUnifiedLeadConversation: () => ({ items: mocks.unifiedItems }),
}));

vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

import { LeadDetailDrawer } from '../../../../src/features/crm/components/LeadDetailDrawer.js';
import type { Lead } from '../../../../src/types/index.js';

function makeLead(overrides: Partial<Lead> = {}): Lead {
  return {
    id: 'lead-1',
    status: 'Lead Recebido',
    currency: 'BRL',
    tags: [],
    companyId: null,
    contactId: null,
    title: 'Lead Teste',
    amount: 10000,
    probability: 50,
    score: 60,
    temperature: 'Morno',
    owner: 'Vendedor X',
    createdAt: new Date(),
    updatedAt: new Date(),
    company: {
      legalName: 'Transportes Silva LTDA',
      tradeName: 'Transportes Silva',
      phones: ['+5511999999999'],
    } as never,
    contact: {
      name: 'Maria Souza',
      phone: '+5511888888888',
      email: 'maria@x.com',
      role: 'Diretora',
    } as never,
    ...overrides,
  } as Lead;
}

const OWNERS = { owners: [{ id: 'u1', name: 'Vendedor X' }, { id: 'u2', name: 'Outro' }] };

function setupApi(lead: Lead | Error = makeLead()) {
  mocks.apiGet.mockImplementation((url: string) => {
    if (url === '/api/team/assignable') return Promise.resolve(OWNERS);
    if (url === '/api/leads/lead-1') {
      return lead instanceof Error ? Promise.reject(lead) : Promise.resolve(lead);
    }
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
}

async function renderLoaded(
  overrides: Partial<Lead> = {},
  props: { onClose?: () => void; onChanged?: () => void } = {},
) {
  setupApi(makeLead(overrides));
  const utils = render(
    <LeadDetailDrawer
      leadId="lead-1"
      onClose={props.onClose ?? vi.fn()}
      onChanged={props.onChanged ?? vi.fn()}
    />,
  );
  await waitFor(() => expect(screen.getByText('Transportes Silva')).toBeInTheDocument());
  return utils;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.unifiedItems = [];
  mocks.confirm.mockResolvedValue(true);
  mocks.apiPost.mockResolvedValue({});
  mocks.apiPut.mockImplementation((_url: string, body: unknown) =>
    Promise.resolve(makeLead(body as Partial<Lead>)),
  );
  mocks.apiDelete.mockResolvedValue({});
});

describe('LeadDetailDrawer — carregamento e erros', () => {
  it('mostra spinner e depois renderiza lead, seções e painéis', async () => {
    await renderLoaded({ timeline: [{ id: 't1', type: 'creation', description: 'criado', createdAt: new Date() }] as never });
    expect(screen.getByText('Transportes Silva')).toBeInTheDocument();
    expect(screen.getByText('Maria Souza')).toBeInTheDocument();
    expect(screen.getByText('Dados da Empresa')).toBeInTheDocument();
    expect(screen.getByText('Matriz BANT & Lead Score')).toBeInTheDocument();
    expect(screen.getByText('Linha do Tempo')).toBeInTheDocument();
    expect(screen.getByText('Notas & Histórico')).toBeInTheDocument();
    expect(screen.getByText('Integração Bitrix24')).toBeInTheDocument();
    expect(screen.getByTestId('nba-card')).toBeInTheDocument();
    expect(screen.getByTestId('copiloto-panel')).toBeInTheDocument();
    expect(screen.getByTestId('ai-email-gen')).toBeInTheDocument();
    expect(mocks.setActiveRecord).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'lead', id: 'lead-1' }),
    );
  });

  it('404 fecha o drawer com toast de não encontrado', async () => {
    const onClose = vi.fn();
    setupApi(new Error('Lead not found (status 404)'));
    render(<LeadDetailDrawer leadId="lead-1" onClose={onClose} onChanged={vi.fn()} />);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.toastError).toHaveBeenCalledWith('Lead não encontrado ou sem permissão de acesso');
  });

  it('erro de rede mantém drawer aberto com retry funcional', async () => {
    const onClose = vi.fn();
    setupApi(new Error('Não foi possível conectar ao servidor.'));
    render(<LeadDetailDrawer leadId="lead-1" onClose={onClose} onChanged={vi.fn()} />);
    await waitFor(() =>
      expect(screen.getByText('Falha ao carregar — tente novamente.')).toBeInTheDocument(),
    );
    expect(onClose).not.toHaveBeenCalled();

    // retry agora tem sucesso
    mocks.apiGet.mockImplementation((url: string) => {
      if (url === '/api/team/assignable') return Promise.resolve(OWNERS);
      return Promise.resolve(makeLead());
    });
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(screen.getByText('Transportes Silva')).toBeInTheDocument());
  });

  it('Escape e clique no backdrop fecham o drawer', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    await renderLoaded({}, { onClose });
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    const backdrop = document.querySelector('[role="button"]');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('LeadDetailDrawer — ações', () => {
  it('troca de status chama PUT e onChanged', async () => {
    const onChanged = vi.fn();
    const user = userEvent.setup();
    setupApi();
    render(<LeadDetailDrawer leadId="lead-1" onClose={vi.fn()} onChanged={onChanged} />);
    await waitFor(() => screen.getByText('Transportes Silva'));

    await user.selectOptions(screen.getByLabelText('Status do Funil'), 'Qualificação (SDR)');
    await waitFor(() =>
      expect(mocks.apiPut).toHaveBeenCalledWith('/api/leads/lead-1', {
        status: 'Qualificação (SDR)',
      }),
    );
    expect(onChanged).toHaveBeenCalled();
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Status atualizado para "Qualificação (SDR)"');
  });

  it('status ganho dispara confete (canvas-confetti)', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Status do Funil'), 'Negócios Ganhos');
    await waitFor(() => expect(mocks.apiPut).toHaveBeenCalled());
    const confetti = (await import('canvas-confetti')).default as ReturnType<typeof vi.fn>;
    await waitFor(() => expect(confetti).toHaveBeenCalled());
  });

  it('troca de owner envia o id do usuário (não o nome)', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    await user.selectOptions(screen.getByLabelText('Responsável'), 'u2');
    await waitFor(() =>
      expect(mocks.apiPut).toHaveBeenCalledWith('/api/leads/lead-1', { owner: 'u2' }),
    );
  });

  it('adiciona nota via POST e limpa o campo', async () => {
    const user = userEvent.setup();
    mocks.apiPost.mockImplementation((url: string) => {
      if (url === '/api/leads/lead-1/notes') {
        return Promise.resolve({
          id: 'n-new',
          content: 'liguei hoje',
          author: 'Teste User',
          leadId: 'lead-1',
          companyId: null,
          contactId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      return Promise.resolve({});
    });
    await renderLoaded();
    await user.type(
      screen.getByPlaceholderText('Adicionar uma observação...'),
      'liguei hoje',
    );
    await user.click(screen.getByRole('button', { name: /Adicionar Nota/i }));
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith('/api/leads/lead-1/notes', {
        content: 'liguei hoje',
        author: 'Teste User',
      }),
    );
    await waitFor(() => expect(screen.getByText('liguei hoje')).toBeInTheDocument());
    expect(screen.getByPlaceholderText('Adicionar uma observação...')).toHaveValue('');
  });

  it('enriquecimento chama POST /enrich e atualiza o lead', async () => {
    const onChanged = vi.fn();
    const user = userEvent.setup();
    mocks.apiPost.mockResolvedValue({ lead: makeLead({ score: 95 }) });
    setupApi();
    render(<LeadDetailDrawer leadId="lead-1" onClose={vi.fn()} onChanged={onChanged} />);
    await waitFor(() => screen.getByText('Transportes Silva'));

    // botão de enriquecer fica na LeadActionBar
    const enrichBtn = screen.getByRole('button', { name: 'Enriquecer' });
    await user.click(enrichBtn);
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith('/api/leads/lead-1/enrich', {}),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Lead enriquecido com sucesso!');
  });

  it('salva qualificação BANT com score calculado', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByText('Editar BANT'));
    // abre editor — seleciona uma opção de cada grupo via label
    const selects = screen.getAllByRole('combobox');
    // ordem no DOM: status, owner (header) → agentType (action bar) → budget/authority/need/timing (BANT)
    const budgetSelect = selects[3];
    await user.selectOptions(budgetSelect, 'aprovado');
    const saveBtn = screen.getByRole('button', { name: /Salvar Matriz & Atualizar Score/ });
    await user.click(saveBtn);
    await waitFor(() => expect(mocks.apiPut).toHaveBeenCalled());
    const [url, body] = mocks.apiPut.mock.calls.at(-1) as [string, Record<string, unknown>];
    expect(url).toBe('/api/leads/lead-1');
    expect(body).toHaveProperty('qualification');
    expect(body).toHaveProperty('score');
    expect(body).toHaveProperty('temperature');
  });

  it('exclui lead após confirmação e fecha', async () => {
    const onClose = vi.fn();
    const onChanged = vi.fn();
    const user = userEvent.setup();
    await renderLoaded({}, { onClose, onChanged });
    const deleteBtn = screen.getByRole('button', { name: /excluir/i });
    await user.click(deleteBtn);
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled());
    await waitFor(() => expect(mocks.apiDelete).toHaveBeenCalledWith('/api/leads/lead-1'));
    expect(onChanged).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('não exclui quando confirmação é cancelada', async () => {
    mocks.confirm.mockResolvedValue(false);
    const user = userEvent.setup();
    await renderLoaded();
    await user.click(screen.getByRole('button', { name: /excluir/i }));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled());
    expect(mocks.apiDelete).not.toHaveBeenCalled();
  });

  it('dispara ligação de voz com agentType', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    const voiceBtn = screen.getByRole('button', { name: 'Qualificar via Voz' });
    await user.click(voiceBtn);
    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith('/api/integrations/birth-voice/call/lead-1', {
        agentType: 'sdr',
      }),
    );
  });

  it('exporta para Bitrix e recarrega lead', async () => {
    const user = userEvent.setup();
    mocks.exportLead.mockResolvedValue({ data: { bitrixLeadId: '999' } });
    await renderLoaded();
    const exportBtn = screen.getByRole('button', { name: /Bitrix24/ });
    await user.click(exportBtn);
    await waitFor(() => expect(mocks.exportLead).toHaveBeenCalledWith('lead-1'));
    // fetchLead() é chamado de novo após o export — /api/leads/lead-1 deve ter sido buscado 2x
    await waitFor(() =>
      expect(
        mocks.apiGet.mock.calls.filter(([url]) => url === '/api/leads/lead-1'),
      ).toHaveLength(2),
    );
  });

  it('abre painel WhatsApp com telefone do contato', async () => {
    const user = userEvent.setup();
    await renderLoaded();
    const waBtn = screen.getByRole('button', { name: /whatsapp/i });
    await user.click(waBtn);
    const panel = await screen.findByTestId('whatsapp-panel');
    expect(panel).toHaveAttribute('data-phone', '+5511888888888');
  });
});
