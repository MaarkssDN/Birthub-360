import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
const loggerMock = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }));

vi.mock('../../../../lib/api.js', () => ({ api: apiMock }));
vi.mock('../../../../lib/clientLogger.js', () => ({ clientLogger: loggerMock }));

import { AIPendingActions } from '../AIPendingActions.js';

type Route = {
  pending?: unknown;
  awaiting?: unknown;
  failed?: unknown;
};

function setupGet(routes: Route) {
  apiMock.get.mockImplementation(async (url: string) => {
    const pick = url.endsWith('/awaiting-outcome')
      ? routes.awaiting
      : url.endsWith('/failed')
        ? routes.failed
        : routes.pending;
    if (pick instanceof Error) throw pick;
    return pick;
  });
}

const emailAction = {
  id: 'a-email',
  entity: 'Lead',
  action: 'send_email',
  payload: { to: 'lead@example.com', subject: 'Olá', body: 'Corpo', leadId: 'lead-123456789012' },
  riskLevel: 'high',
  confidence: 0.82,
};

beforeEach(() => {
  vi.clearAllMocks();
  window.open = vi.fn();
});

describe('AIPendingActions — estados', () => {
  it('mostra loading e depois o estado vazio quando não há ações', async () => {
    setupGet({ pending: [], awaiting: { actions: [] }, failed: { actions: [] } });
    render(<AIPendingActions />);

    expect(screen.getByText('Carregando ações da IA...')).toBeTruthy();
    expect(await screen.findByText('Nenhuma ação pendente')).toBeTruthy();
  });

  it('trata resposta não-array como vazio (sem quebrar)', async () => {
    setupGet({ pending: { unexpected: true }, awaiting: { actions: [] }, failed: { actions: [] } });
    render(<AIPendingActions />);
    expect(await screen.findByText('Nenhuma ação pendente')).toBeTruthy();
  });

  it('falha ao buscar é registrada no logger e não deixa a tela em loading infinito', async () => {
    setupGet({
      pending: new Error('500'),
      awaiting: new Error('500'),
      failed: new Error('500'),
    });
    render(<AIPendingActions />);

    expect(await screen.findByText('Nenhuma ação pendente')).toBeTruthy();
    await waitFor(() => expect(loggerMock.error).toHaveBeenCalledTimes(3));
    expect(screen.queryByText('Carregando ações da IA...')).toBeNull();
  });

  it('renderiza ação de e-mail com campos, risco e confiança', async () => {
    setupGet({ pending: [emailAction], awaiting: { actions: [] }, failed: { actions: [] } });
    render(<AIPendingActions />);

    expect(await screen.findByText('Primeiro contato do SDR')).toBeTruthy();
    expect(screen.getByText('lead@example.com')).toBeTruthy();
    expect(screen.getByText('Olá')).toBeTruthy();
    expect(screen.getByText('Corpo')).toBeTruthy();
    expect(screen.getByText('Risco alto')).toBeTruthy();
    expect(screen.getByText('Confiança 82%')).toBeTruthy();
    expect(screen.getByText('1 decisão aguardando revisão')).toBeTruthy();
  });

  it('usa placeholders quando o e-mail não traz destinatário/assunto', async () => {
    setupGet({
      pending: [{ id: 'x', entity: 'Lead', action: 'send_email', payload: {} }],
      awaiting: { actions: [] },
      failed: { actions: [] },
    });
    render(<AIPendingActions />);
    expect(await screen.findByText('Destinatário não identificado')).toBeTruthy();
    expect(screen.getByText('Sem assunto')).toBeTruthy();
    expect(screen.getByText('Risco médio')).toBeTruthy();
  });

  it('apresenta WhatsApp (primeiro contato e réplica), follow-up e recomendação genérica', async () => {
    setupGet({
      pending: [
        {
          id: 'w1',
          entity: 'Lead',
          action: 'send_whatsapp_reply',
          payload: { to: '+5500000000000', trigger: 'first_contact', triggerDetail: 'evidência' },
          riskLevel: 'low',
        },
        { id: 'w2', entity: 'Lead', action: 'send_whatsapp_reply', payload: {} },
        { id: 'f1', entity: 'Lead', action: 'create_follow_up', payload: {} },
        {
          id: 'r1',
          entity: 'Lead',
          action: 'recommend',
          agentRole: 'Closer',
          payload: { synthesis: 'Fechar hoje', triggerDetail: 'sinal' },
        },
        { id: 'r2', entity: 'Lead', action: 'recommend', payload: {} },
      ],
      awaiting: { actions: [] },
      failed: { actions: [] },
    });
    render(<AIPendingActions />);

    expect(await screen.findByText('Primeiro contato do SDR (WhatsApp)')).toBeTruthy();
    expect(screen.getByText('Mensagem de primeiro contato')).toBeTruthy();
    expect(screen.getByText('evidência')).toBeTruthy();
    expect(screen.getByText('Risco baixo')).toBeTruthy();
    expect(screen.getByText('Negociador de IA · réplica sugerida')).toBeTruthy();
    expect(screen.getByText('Número não identificado')).toBeTruthy();
    expect(screen.getByText('Atividade sugerida')).toBeTruthy();
    expect(screen.getByText('Closer · recomendação')).toBeTruthy();
    expect(screen.getByText('Fechar hoje')).toBeTruthy();
    expect(screen.getByText('IA · recomendação')).toBeTruthy();
    // `f1` (follow-up) e `r2` (recomendação sem payload) caem no mesmo ramo genérico e exibem o
    // mesmo placeholder — dois elementos legítimos, não um seletor ambíguo a esconder.
    expect(screen.getAllByText('Sem detalhamento textual.')).toHaveLength(2);
  });
});

describe('AIPendingActions — escritas do enxame que exigem aprovação (DEM-20261211-011)', () => {
  it('rotula qualificação, Prompt, anotação e tarefa com o efeito real da aprovação', async () => {
    setupGet({
      pending: [
        {
          id: 'q1',
          entity: 'Lead',
          action: 'update_lead_qualification',
          payload: { leadId: 'lead-1', summary: 'ICP forte' },
          riskLevel: 'medium',
        },
        {
          id: 'p1',
          entity: 'Prompt',
          action: 'save_prompt',
          payload: { name: 'Script CFO' },
          riskLevel: 'medium',
        },
        {
          id: 'n1',
          entity: 'Note',
          action: 'universal_tasks_and_notes',
          payload: { action: 'create_note', leadId: 'lead-1' },
          riskLevel: 'medium',
        },
        {
          id: 't1',
          entity: 'Activity',
          action: 'universal_tasks_and_notes',
          payload: { action: 'create_task' },
          riskLevel: 'high',
        },
      ],
      awaiting: { actions: [] },
      failed: { actions: [] },
    });
    render(<AIPendingActions />);

    expect(await screen.findByText('Qualificação do lead (score e status)')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Aplicar qualificação/ })).toBeTruthy();
    expect(screen.getByText('Prompt para a biblioteca')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Salvar prompt/ })).toBeTruthy();
    expect(screen.getByText('Anotação sugerida')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Criar anotação/ })).toBeTruthy();
    expect(screen.getByText('Tarefa sugerida')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Criar tarefa/ })).toBeTruthy();
    expect(
      screen.getByTitle('Grava a nota, o resumo e o novo status do lead no CRM.'),
    ).toBeTruthy();
    expect(
      screen.getAllByTitle(
        'Grava no CRM e, se pedido, sincroniza com a plataforma externa conectada (Trello, Monday, Bitrix, Notion).',
      ),
    ).toHaveLength(2);
  });
});

describe('AIPendingActions — aprovar e descartar', () => {
  it('aprova com sucesso e remove o cartão', async () => {
    setupGet({ pending: [emailAction], awaiting: { actions: [] }, failed: { actions: [] } });
    apiMock.post.mockResolvedValue({ execution: { sent: true } });
    render(<AIPendingActions />);

    fireEvent.click(await screen.findByText('Aprovar e enviar'));

    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith('/api/intelligence/pending/a-email/approve'),
    );
    expect(await screen.findByText('Nenhuma ação pendente')).toBeTruthy();
    expect(window.open).not.toHaveBeenCalled();
  });

  it('e-mail não enviado abre o fallback mailto com campos codificados', async () => {
    setupGet({ pending: [emailAction], awaiting: { actions: [] }, failed: { actions: [] } });
    apiMock.post.mockResolvedValue({ execution: { sent: false, reason: 'sem smtp' } });
    render(<AIPendingActions />);

    fireEvent.click(await screen.findByText('Aprovar e enviar'));

    await waitFor(() => expect(window.open).toHaveBeenCalled());
    expect((window.open as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toBe(
      'mailto:lead%40example.com?subject=Ol%C3%A1&body=Corpo',
    );
  });

  it('não abre mailto para ação que não é e-mail', async () => {
    setupGet({
      pending: [{ id: 'f1', entity: 'Lead', action: 'create_follow_up', payload: {} }],
      awaiting: { actions: [] },
      failed: { actions: [] },
    });
    apiMock.post.mockResolvedValue({ execution: { sent: false } });
    render(<AIPendingActions />);

    fireEvent.click(await screen.findByText('Criar atividade'));

    await screen.findByText('Nenhuma ação pendente');
    expect(window.open).not.toHaveBeenCalled();
  });

  it('erro na aprovação é logado e a ação permanece para nova tentativa', async () => {
    setupGet({ pending: [emailAction], awaiting: { actions: [] }, failed: { actions: [] } });
    apiMock.post.mockRejectedValue(new Error('403'));
    render(<AIPendingActions />);

    fireEvent.click(await screen.findByText('Aprovar e enviar'));

    await waitFor(() => expect(loggerMock.error).toHaveBeenCalled());
    expect(await screen.findByText('Aprovar e enviar')).toBeTruthy();
    expect(screen.queryByText('Nenhuma ação pendente')).toBeNull();
  });

  it('descarta a ação e remove o cartão', async () => {
    setupGet({ pending: [emailAction], awaiting: { actions: [] }, failed: { actions: [] } });
    apiMock.delete.mockResolvedValue({});
    render(<AIPendingActions />);

    await screen.findByText('Aprovar e enviar');
    fireEvent.click(screen.getByTitle('Descartar mantendo o registro de auditoria'));

    await waitFor(() =>
      expect(apiMock.delete).toHaveBeenCalledWith('/api/intelligence/pending/a-email'),
    );
    expect(await screen.findByText('Nenhuma ação pendente')).toBeTruthy();
  });

  it('erro ao descartar é logado e o cartão permanece', async () => {
    setupGet({ pending: [emailAction], awaiting: { actions: [] }, failed: { actions: [] } });
    apiMock.delete.mockRejectedValue(new Error('500'));
    render(<AIPendingActions />);

    await screen.findByText('Aprovar e enviar');
    fireEvent.click(screen.getByTitle('Descartar mantendo o registro de auditoria'));

    await waitFor(() => expect(loggerMock.error).toHaveBeenCalled());
    expect(screen.getByText('Aprovar e enviar')).toBeTruthy();
  });
});

describe('AIPendingActions — falhas aprovadas (retry)', () => {
  const failed = {
    id: 'f-1',
    entity: 'Lead',
    action: 'send_email',
    payload: {},
    executionError: 'SMTP timeout',
    attempts: 2,
  };

  it('lista ação com falha, erro e tentativas; usa mensagem padrão sem executionError', async () => {
    setupGet({
      pending: [],
      awaiting: { actions: [] },
      failed: {
        actions: [failed, { ...failed, id: 'f-2', executionError: null, attempts: undefined }],
      },
    });
    render(<AIPendingActions />);

    expect(await screen.findByText('Ações aprovadas com falha na execução (2)')).toBeTruthy();
    expect(screen.getByText('SMTP timeout (2 tentativa(s))')).toBeTruthy();
    expect(screen.getByText('Falha transitória durante execução.')).toBeTruthy();
  });

  it('retry bem-sucedido remove a ação da lista e recarrega aguardando-resultado', async () => {
    setupGet({ pending: [], awaiting: { actions: [] }, failed: { actions: [failed] } });
    apiMock.post.mockResolvedValue({ execution: { sent: true } });
    render(<AIPendingActions />);

    fireEvent.click(await screen.findByText('Reexecutar'));

    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith('/api/intelligence/pending/f-1/retry'),
    );
    await waitFor(() =>
      expect(screen.queryByText('Ações aprovadas com falha na execução (1)')).toBeNull(),
    );
    const awaitingCalls = apiMock.get.mock.calls.filter((c) =>
      String(c[0]).endsWith('/awaiting-outcome'),
    );
    expect(awaitingCalls.length).toBeGreaterThanOrEqual(2);
  });

  it('retry que falha de novo mantém a ação visível e recarrega a lista de falhas', async () => {
    setupGet({ pending: [], awaiting: { actions: [] }, failed: { actions: [failed] } });
    apiMock.post.mockResolvedValue({ execution: { sent: false, reason: 'smtp' } });
    render(<AIPendingActions />);

    fireEvent.click(await screen.findByText('Reexecutar'));

    await waitFor(() => {
      const failedCalls = apiMock.get.mock.calls.filter((c) => String(c[0]).endsWith('/failed'));
      expect(failedCalls.length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText('Ações aprovadas com falha na execução (1)')).toBeTruthy();
  });

  it('erro HTTP no retry é logado e o botão volta a ficar disponível', async () => {
    setupGet({ pending: [], awaiting: { actions: [] }, failed: { actions: [failed] } });
    apiMock.post.mockRejectedValue(new Error('404'));
    render(<AIPendingActions />);

    fireEvent.click(await screen.findByText('Reexecutar'));

    await waitFor(() => expect(loggerMock.error).toHaveBeenCalled());
    expect((await screen.findByText('Reexecutar')).closest('button')?.disabled).toBe(false);
  });

  it('mostra "Reexecutando..." e desabilita o botão enquanto o retry está em andamento', async () => {
    setupGet({ pending: [], awaiting: { actions: [] }, failed: { actions: [failed] } });
    let resolvePost: (v: unknown) => void = () => {};
    apiMock.post.mockReturnValue(
      new Promise((r) => {
        resolvePost = r;
      }),
    );
    render(<AIPendingActions />);

    fireEvent.click(await screen.findByText('Reexecutar'));

    const busy = await screen.findByText('Reexecutando...');
    expect(busy.closest('button')?.disabled).toBe(true);
    await act(async () => resolvePost({ execution: { sent: false } }));
  });
});

describe('AIPendingActions — resultado das ações executadas', () => {
  const executed = {
    id: 'o-1',
    entity: 'Lead',
    action: 'send_email',
    payload: {},
    executedAt: '2026-03-04T12:00:00.000Z',
  };

  it('registra resultado POSITIVE com notas aparadas e remove o cartão', async () => {
    setupGet({ pending: [], awaiting: { actions: [executed] }, failed: { actions: [] } });
    apiMock.post.mockResolvedValue({});
    render(<AIPendingActions />);

    const textarea = await screen.findByPlaceholderText('O que aconteceu depois? (opcional)');
    fireEvent.change(textarea, { target: { value: '  respondeu  ' } });
    expect(screen.getByText(/executada em/)).toBeTruthy();
    fireEvent.click(screen.getByText('Funcionou'));

    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith('/api/intelligence/pending/o-1/outcome', {
        status: 'POSITIVE',
        notes: 'respondeu',
      }),
    );
    await waitFor(() => expect(screen.queryByText(/Fechando o ciclo/)).toBeNull());
  });

  it('envia NEGATIVE e NEUTRAL; notas vazias viram undefined', async () => {
    setupGet({
      pending: [],
      awaiting: { actions: [executed, { ...executed, id: 'o-2', executedAt: null }] },
      failed: { actions: [] },
    });
    apiMock.post.mockResolvedValue({});
    render(<AIPendingActions />);

    fireEvent.click((await screen.findAllByText('Não funcionou'))[0] as HTMLElement);
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith('/api/intelligence/pending/o-1/outcome', {
        status: 'NEGATIVE',
        notes: undefined,
      }),
    );
    fireEvent.click(screen.getByText('Neutro'));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith('/api/intelligence/pending/o-2/outcome', {
        status: 'NEUTRAL',
        notes: undefined,
      }),
    );
  });

  it('erro ao registrar resultado é logado e o cartão permanece', async () => {
    setupGet({ pending: [], awaiting: { actions: [executed] }, failed: { actions: [] } });
    apiMock.post.mockRejectedValue(new Error('500'));
    render(<AIPendingActions />);

    fireEvent.click(await screen.findByText('Funcionou'));

    await waitFor(() => expect(loggerMock.error).toHaveBeenCalled());
    expect(screen.getByText(/Fechando o ciclo/)).toBeTruthy();
  });

  it('exibe as seções de falha e resultado também junto da lista de pendentes', async () => {
    setupGet({
      pending: [emailAction],
      awaiting: { actions: [executed] },
      failed: { actions: [{ id: 'f', entity: 'Lead', action: 'x', payload: {} }] },
    });
    render(<AIPendingActions />);

    expect(await screen.findByText('Central de decisões autônomas')).toBeTruthy();
    expect(screen.getByText(/Fechando o ciclo/)).toBeTruthy();
    expect(screen.getByText('Ações aprovadas com falha na execução (1)')).toBeTruthy();
  });
});
