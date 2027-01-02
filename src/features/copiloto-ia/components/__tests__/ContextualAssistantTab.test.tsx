// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { copilotoIaApi } from '../../copilotoIa.api.js';
import {
  ContextualAssistantTab,
  conversationExportFilename,
  deriveContextualEntityContext,
  formatConversationMarkdown,
  loadStoredConversation,
} from '../ContextualAssistantTab.js';

vi.mock('../../copilotoIa.api.js', () => ({
  copilotoIaApi: { askContextualAssistant: vi.fn() },
}));

const askMock = vi.mocked(copilotoIaApi.askContextualAssistant);

describe('ContextualAssistantTab (Luca 74)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('envia só mensagem, histórico e contexto da tela; mostra a resposta real da API', async () => {
    askMock.mockResolvedValue({
      answer: 'O próximo passo é revisar o rascunho antes do envio.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 10, promptTokens: 7, completionTokens: 3 },
      context: { surface: 'crm', entityType: 'lead', entityId: 'lead-sintetico' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });

    render(<ContextualAssistantTab leadId="lead-sintetico" />);
    expect(screen.getByText(/Financeiro, exclusão e permissão são bloqueados/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Mensagem para o copiloto comercial'), {
      target: { value: 'Qual é o próximo passo?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

    await waitFor(() =>
      expect(screen.getByText(/revisar o rascunho antes do envio/)).toBeInTheDocument(),
    );
    expect(askMock).toHaveBeenCalledWith({
      message: 'Qual é o próximo passo?',
      history: [],
      context: { surface: 'crm', entityType: 'lead', entityId: 'lead-sintetico' },
    });
  });

  it('falha da API vira alerta visível, sem resposta fabricada', async () => {
    askMock.mockRejectedValue(new Error('indisponível'));
    render(<ContextualAssistantTab />);

    fireEvent.change(screen.getByLabelText('Superfície'), { target: { value: 'pipeline' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Resuma o pipeline e aponte os maiores riscos.' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível falar com o copiloto',
    );
    expect(screen.queryByText(/Copiloto:/)).toBeNull();
    expect(askMock).toHaveBeenCalledWith(
      expect.objectContaining({ context: { surface: 'pipeline' } }),
    );
  });

  it('superfície escolhida e empresa em foco vão no contexto, sem rótulo nem permissão', async () => {
    askMock.mockResolvedValue({
      answer: 'Leitura sintética da empresa.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 10, promptTokens: 7, completionTokens: 3 },
      context: { surface: 'metricas', entityType: 'company', entityId: 'empresa-sintetica' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });
    render(
      <ContextualAssistantTab
        entityContext={{
          entityType: 'company',
          entityId: 'empresa-sintetica',
          label: 'Empresa Sintética',
        }}
      />,
    );
    expect(screen.getByText(/empresa em foco — Empresa Sintética/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Superfície'), { target: { value: 'metricas' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Resuma a performance sem inventar números.' }),
    );
    await waitFor(() => expect(screen.getByText(/Leitura sintética/)).toBeInTheDocument());
    expect(askMock).toHaveBeenCalledWith({
      message: 'Resuma a performance sem inventar números.',
      history: [],
      context: { surface: 'metricas', entityType: 'company', entityId: 'empresa-sintetica' },
    });
  });

  it('deriveContextualEntityContext: lead explícito vence, documento fica fora', () => {
    expect(
      deriveContextualEntityContext('lead-1', { type: 'company', id: 'empresa-1', label: 'E' }),
    ).toEqual({ entityType: 'lead', entityId: 'lead-1', label: undefined });
    expect(
      deriveContextualEntityContext(undefined, { type: 'deal', id: 'deal-1', label: 'Negócio' }),
    ).toEqual({ entityType: 'deal', entityId: 'deal-1', label: 'Negócio' });
    expect(
      deriveContextualEntityContext(undefined, { type: 'document', id: 'doc-1', label: 'Doc' }),
    ).toBeUndefined();
    expect(deriveContextualEntityContext(undefined, null)).toBeUndefined();
  });

  it('continuidade na sessão: remonta com histórico e superfície; limpar apaga', async () => {
    askMock.mockResolvedValue({
      answer: 'Resposta sintética persistida.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 10, promptTokens: 7, completionTokens: 3 },
      context: { surface: 'pipeline', entityType: 'lead', entityId: 'lead-sintetico' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });
    const first = render(<ContextualAssistantTab leadId="lead-sintetico" />);
    fireEvent.change(screen.getByLabelText('Superfície'), { target: { value: 'pipeline' } });
    fireEvent.change(screen.getByLabelText('Mensagem para o copiloto comercial'), {
      target: { value: 'Como está o funil?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(screen.getByText(/persistida/)).toBeInTheDocument());
    first.unmount();

    render(<ContextualAssistantTab leadId="lead-sintetico" />);
    expect(screen.getByText(/persistida/)).toBeInTheDocument();
    expect(screen.getByLabelText('Superfície')).toHaveValue('pipeline');

    fireEvent.click(screen.getByRole('button', { name: 'Limpar conversa' }));
    expect(screen.queryByText(/persistida/)).toBeNull();
    expect(loadStoredConversation('lead:lead-sintetico')).toBeNull();
  });

  it('conversa é isolada por registro e conteúdo malformado é descartado', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:company:empresa-1',
      JSON.stringify({
        surface: 'crm',
        messages: [{ id: 1, role: 'assistant', content: 'Só da empresa.' }],
      }),
    );
    window.sessionStorage.setItem('@birthhub:copiloto-contextual:lead:lead-1', '{quebrado');
    const { rerender } = render(
      <ContextualAssistantTab entityContext={{ entityType: 'company', entityId: 'empresa-1' }} />,
    );
    expect(screen.getByText('Só da empresa.')).toBeInTheDocument();
    rerender(<ContextualAssistantTab leadId="lead-1" />);
    expect(screen.queryByText('Só da empresa.')).toBeNull();
    expect(loadStoredConversation('lead:lead-1')).toBeNull();
  });

  it('Enter envia, Shift+Enter não; copiar resposta usa a área de transferência', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    askMock.mockResolvedValue({
      answer: 'Rascunho sintético para copiar.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 10, promptTokens: 7, completionTokens: 3 },
      context: { surface: 'crm' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });
    render(<ContextualAssistantTab />);
    const box = screen.getByLabelText('Mensagem para o copiloto comercial');
    fireEvent.change(box, { target: { value: 'Prepare o rascunho' } });
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(askMock).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: false });
    await waitFor(() => expect(screen.getByText(/para copiar/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Copiar resposta' }));
    await waitFor(() => expect(screen.getByText('Copiado')).toBeInTheDocument());
    expect(writeText).toHaveBeenCalledWith('Rascunho sintético para copiar.');
  });

  it('tentar de novo reenvia sem duplicar a pergunta no histórico', async () => {
    askMock.mockRejectedValueOnce(new Error('indisponível')).mockResolvedValueOnce({
      answer: 'Agora respondeu.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 10, promptTokens: 7, completionTokens: 3 },
      context: { surface: 'crm' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });
    render(<ContextualAssistantTab />);
    fireEvent.change(screen.getByLabelText('Mensagem para o copiloto comercial'), {
      target: { value: 'Pergunta que falhou' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(screen.getByText('Agora respondeu.')).toBeInTheDocument());
    expect(screen.getAllByText('Pergunta que falhou')).toHaveLength(1);
    expect(askMock).toHaveBeenLastCalledWith({
      message: 'Pergunta que falhou',
      history: [],
      context: { surface: 'crm' },
    });
  });

  it('histórico longo: erro e retry preservam rolagem de leitura e devolvem o foco', async () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: Array.from({ length: 30 }, (_, i) => ({
          id: i + 1,
          role: i % 2 ? 'assistant' : 'user',
          content: `Mensagem sintética ${i + 1}`,
        })),
      }),
    );
    askMock.mockRejectedValueOnce(new Error('indisponível')).mockResolvedValueOnce({
      answer: 'Recuperou após o erro.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 10, promptTokens: 7, completionTokens: 3 },
      context: { surface: 'crm' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });
    render(<ContextualAssistantTab />);
    const box = screen.getByLabelText('Mensagem para o copiloto comercial');
    const log = screen.getByRole('log');
    Object.defineProperty(log, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(log, 'clientHeight', { value: 200, configurable: true });
    // Bolha do usuário usa on-brand (contraste AA sobre brand), não branco.
    expect(screen.getByText('Mensagem sintética 1').closest('div')).toHaveClass(
      'bg-brand',
      'text-on-brand',
    );
    fireEvent.change(box, { target: { value: 'Pergunta que falhou' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    const retry = await screen.findByRole('button', { name: 'Tentar de novo' });
    // Sobe para ler o histórico longo antes de tentar de novo.
    log.scrollTop = 120;
    fireEvent.scroll(log);
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByText('Recuperou após o erro.')).toBeInTheDocument());
    expect(log.scrollTop).toBe(120);
    expect(document.activeElement).toBe(box);
  });

  it('exporta a conversa em Markdown local e mostra o contador de caracteres', async () => {
    const markdown = formatConversationMarkdown({
      surface: 'pipeline',
      entityLabel: 'negócio — Negócio Sintético',
      messages: [
        { id: 1, role: 'user', content: 'Como está?' },
        { id: 2, role: 'assistant', content: 'Em risco.' },
      ],
    });
    expect(markdown).toContain('- Superfície: Pipeline');
    expect(markdown).toContain('- Registro em foco: negócio — Negócio Sintético');
    expect(markdown).toContain('## Você\n\nComo está?');
    expect(markdown).toContain('## Copiloto\n\nEm risco.');

    const createObjectURL = vi.fn(() => 'blob:sintetico');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [{ id: 1, role: 'assistant', content: 'Resposta sintética.' }],
      }),
    );
    render(<ContextualAssistantTab />);
    fireEvent.change(screen.getByLabelText('Mensagem para o copiloto comercial'), {
      target: { value: 'abc' },
    });
    expect(screen.getByText('3/4000')).toBeInTheDocument();
    expect(screen.getByText('Enter envia · Shift+Enter quebra a linha')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Mensagem para o copiloto comercial'), {
      target: { value: 'x'.repeat(3600) },
    });
    expect(screen.getByText('3600/4000 · restam 400')).toBeInTheDocument();
    expect(conversationExportFilename(new Date(2026, 11, 13))).toBe(
      'copiloto-contextual-2026-12-13.md',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exportar conversa' }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:sintetico');
    click.mockRestore();
  });

  it('Enter em composição IME não envia; após responder, rola ao fim e devolve o foco', async () => {
    askMock.mockResolvedValue({
      answer: 'Resposta sintética.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 10, promptTokens: 7, completionTokens: 3 },
      context: { surface: 'crm' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });
    render(<ContextualAssistantTab />);
    const box = screen.getByLabelText('Mensagem para o copiloto comercial');
    const log = screen.getByRole('log');
    Object.defineProperty(log, 'scrollHeight', { value: 999, configurable: true });
    fireEvent.change(box, { target: { value: 'Pergunta' } });
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    expect(askMock).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
    expect(askMock).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(screen.getByText('Resposta sintética.')).toBeInTheDocument());
    expect(log.scrollTop).toBe(999);
    expect(document.activeElement).toBe(box);
  });

  it('avaliação útil/não útil alterna, persiste na sessão e entra na exportação', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [
          { id: 1, role: 'assistant', content: 'Resposta sintética.', feedback: 'invalido' },
        ],
      }),
    );
    const first = render(<ContextualAssistantTab />);
    const util = screen.getByRole('button', { name: 'Útil' });
    expect(util).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(util);
    expect(util).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Não útil' }));
    expect(util).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Não útil' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    first.unmount();
    render(<ContextualAssistantTab />);
    expect(screen.getByRole('button', { name: 'Não útil' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const markdown = formatConversationMarkdown({
      surface: 'crm',
      messages: [{ id: 1, role: 'assistant', content: 'R.', feedback: 'nao_util' }],
    });
    expect(markdown).toContain('_Avaliação: não útil_');
  });

  it('não arrasta a rolagem de quem lê o histórico nem rouba o foco de outro controle', async () => {
    let resolveAsk: (
      value: Awaited<ReturnType<typeof copilotoIaApi.askContextualAssistant>>,
    ) => void = () => undefined;
    askMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAsk = resolve;
        }),
    );
    render(<ContextualAssistantTab />);
    const box = screen.getByLabelText('Mensagem para o copiloto comercial');
    const log = screen.getByRole('log');
    Object.defineProperty(log, 'scrollHeight', { value: 1000, configurable: true });
    Object.defineProperty(log, 'clientHeight', { value: 200, configurable: true });
    fireEvent.change(box, { target: { value: 'Pergunta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(screen.getByText('Copiloto consultando os dados permitidos…')).toHaveAttribute(
      'role',
      'status',
    );
    expect(screen.getByRole('button', { name: 'Exportar conversa' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Copiar conversa' })).toBeDisabled();
    // Durante o envio: sobe para ler o histórico e vai para outro controle.
    log.scrollTop = 0;
    fireEvent.scroll(log);
    const surface = screen.getByLabelText('Buscar no histórico');
    surface.focus();
    resolveAsk({
      answer: 'Resposta sintética.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 10, promptTokens: 7, completionTokens: 3 },
      context: { surface: 'crm' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });
    await waitFor(() => expect(screen.getByText('Resposta sintética.')).toBeInTheDocument());
    expect(log.scrollTop).toBe(0);
    expect(document.activeElement).toBe(surface);
  });

  it('oferece acompanhamentos da superfície após a resposta e envia ao clicar', async () => {
    askMock.mockResolvedValue({
      answer: 'Resposta sintética.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 10, promptTokens: 7, completionTokens: 3 },
      context: { surface: 'pipeline' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'pipeline',
        messages: [{ id: 1, role: 'assistant', content: 'Funil sintético.' }],
      }),
    );
    render(<ContextualAssistantTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Quais negócios exigem ação ainda hoje?' }));
    await waitFor(() => expect(screen.getByText('Resposta sintética.')).toBeInTheDocument());
    expect(askMock).toHaveBeenCalledWith({
      message: 'Quais negócios exigem ação ainda hoje?',
      history: [{ role: 'assistant', content: 'Funil sintético.' }],
      context: { surface: 'pipeline' },
    });
  });

  it('busca no histórico sem depender de acento e mostra a contagem', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [
          { id: 1, role: 'user', content: 'Como está a negociação sintética?' },
          { id: 2, role: 'assistant', content: 'A agenda sintética está livre.' },
        ],
      }),
    );
    render(<ContextualAssistantTab />);
    const search = screen.getByLabelText('Buscar no histórico');
    fireEvent.change(search, { target: { value: 'negociacao' } });
    expect(document.querySelector('mark')?.textContent).toBe('negociação');
    expect(screen.queryByText(/agenda sintética/)).not.toBeInTheDocument();
    expect(screen.getByText('1 de 2 mensagens')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'inexistente' } });
    expect(screen.getByText(/Nenhuma mensagem desta conversa/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }));
    expect(search).toHaveValue('');
    expect(screen.getByText(/agenda sintética/)).toBeInTheDocument();
  });

  it('rascunho sobrevive à remontagem na sessão; inválido é descartado', () => {
    const first = render(<ContextualAssistantTab />);
    fireEvent.change(screen.getByLabelText('Mensagem para o copiloto comercial'), {
      target: { value: 'Rascunho sintético em andamento' },
    });
    first.unmount();
    const second = render(<ContextualAssistantTab />);
    expect(screen.getByLabelText('Mensagem para o copiloto comercial')).toHaveValue(
      'Rascunho sintético em andamento',
    );
    second.unmount();
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({ surface: 'crm', messages: [], draft: 42 }),
    );
    render(<ContextualAssistantTab />);
    expect(screen.getByLabelText('Mensagem para o copiloto comercial')).toHaveValue('');
  });

  it('Ctrl+Shift+K foca a busca sem vazar para a Command Palette; Esc limpa', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [{ id: 1, role: 'assistant', content: 'Leitura sintética.' }],
      }),
    );
    const paletteSpy = vi.fn();
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: simula o listener do shell
      <div onKeyDown={paletteSpy}>
        <ContextualAssistantTab />
      </div>,
    );
    const box = screen.getByLabelText('Mensagem para o copiloto comercial');
    box.focus();
    // Ctrl+K puro continua da Command Palette: não foca a busca nem é barrado.
    fireEvent.keyDown(box, { key: 'k', ctrlKey: true });
    expect(paletteSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(box);
    paletteSpy.mockClear();
    fireEvent.keyDown(box, { key: 'K', ctrlKey: true, shiftKey: true });
    expect(paletteSpy).not.toHaveBeenCalled();
    const search = screen.getByLabelText('Buscar no histórico');
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: 'leitura' } });
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search).toHaveValue('');
  });

  it('destaca o termo buscado no texto original, com acento', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [
          {
            id: 1,
            role: 'assistant',
            content: 'A negociação sintética avançou; outra negociação aguarda.',
          },
        ],
      }),
    );
    render(<ContextualAssistantTab />);
    fireEvent.change(screen.getByLabelText('Buscar no histórico'), {
      target: { value: 'negociacao' },
    });
    const marks = document.querySelectorAll('mark');
    expect(marks).toHaveLength(2);
    expect(marks[0]?.textContent).toBe('negociação');
  });

  it('mostra modelo e tokens da resposta; metadado inválido é descartado', async () => {
    askMock.mockResolvedValue({
      answer: 'Resposta sintética.',
      model: 'modelo-sintetico',
      usage: { totalTokens: 42, promptTokens: 30, completionTokens: 12 },
      context: { surface: 'crm' },
      autonomy: {
        reads: 'automatic',
        drafts: 'draft_only',
        externalWrites: 'human_approval_required',
        blocked: ['financial', 'delete', 'permission'],
      },
    });
    const first = render(<ContextualAssistantTab />);
    fireEvent.change(screen.getByLabelText('Mensagem para o copiloto comercial'), {
      target: { value: 'Pergunta' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() =>
      expect(screen.getByText('modelo-sintetico · 42 tokens')).toBeInTheDocument(),
    );
    first.unmount();
    render(<ContextualAssistantTab />);
    expect(screen.getByText('modelo-sintetico · 42 tokens')).toBeInTheDocument();
  });

  it('soma os tokens das respostas no cabeçalho da conversa', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [
          { id: 1, role: 'assistant', content: 'Um.', meta: { model: 'm', totalTokens: 40 } },
          { id: 2, role: 'user', content: 'Dois?' },
          { id: 3, role: 'assistant', content: 'Três.', meta: { model: 'm', totalTokens: 2 } },
        ],
      }),
    );
    render(<ContextualAssistantTab />);
    expect(
      screen.getByText(
        '42 tokens nesta conversa · média de 21 por resposta · 2 respostas com metadado · maior 40 · menor 2 · amplitude 38 · mediana 21 · desvio 19 · variância 361 · CV 90% · erro padrão 13 · margem ±25 · intervalo 0–46 · largura 46 · IQR 19 · Q1 12 · Q3 31 · P90 36 · P10 6 · P95 38 · P5 4 · P90-P10 30 · P95-P5 34 · P75 31 · P25 12 · P75-P25 19 · P80 32 · P20 10 · P80-P20 22 · P85 34 · P15 8 · P85-P15 26 · P65 27 · P35 15 · P65-P35 12 · P70 29 · P30 13 · P70-P30 16 · P60 25 · P40 17 · P60-P40 8 · P55 23 · P45 19 · P55-P45 4 · P52 22 · P48 20 · P52-P48 2 · P51 21 · P49 21',
      ),
    ).toBeInTheDocument();
  });

  it('mostra o horário da mensagem guardado na sessão', () => {
    const at = new Date(2026, 11, 13, 9, 5).getTime();
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [{ id: 1, role: 'user', content: 'Pergunta antiga.', at }],
      }),
    );
    render(<ContextualAssistantTab />);
    expect(screen.getByText('09:05')).toBeInTheDocument();
  });

  it('copia a conversa inteira em Markdown', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [{ id: 1, role: 'user', content: 'Pergunta sintética.' }],
      }),
    );
    render(<ContextualAssistantTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Copiar conversa' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Conversa copiada' })).toBeInTheDocument(),
    );
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Pergunta sintética.'));
  });

  it('resume as avaliações da conversa no cabeçalho', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [
          { id: 1, role: 'assistant', content: 'Um.', feedback: 'util' },
          { id: 2, role: 'assistant', content: 'Dois.', feedback: 'util' },
          { id: 3, role: 'assistant', content: 'Três.', feedback: 'nao_util' },
        ],
      }),
    );
    render(<ContextualAssistantTab />);
    expect(screen.getByText('3 avaliadas · 2 úteis · 1 não úteis · 67% úteis')).toBeInTheDocument();
  });

  it('conta perguntas e respostas no cabeçalho', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [
          { id: 1, role: 'user', content: 'Um?' },
          { id: 2, role: 'assistant', content: 'Dois.' },
          { id: 3, role: 'user', content: 'Três?' },
        ],
      }),
    );
    render(<ContextualAssistantTab />);
    expect(screen.getByText('3 mensagens · 2 perguntas · 1 respostas')).toBeInTheDocument();
  });

  it('mostra a duração entre a primeira e a última mensagem', () => {
    const start = new Date(2026, 11, 13, 9, 0).getTime();
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [
          { id: 1, role: 'user', content: 'Um?', at: start },
          { id: 2, role: 'assistant', content: 'Dois.', at: start + 75 * 60_000 },
        ],
      }),
    );
    render(<ContextualAssistantTab />);
    expect(screen.getByText('1h15 de conversa · 2 mensagens datadas')).toBeInTheDocument();
  });

  it('lista os modelos únicos usados na conversa', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [
          { id: 1, role: 'assistant', content: 'Um.', meta: { model: 'modelo-a', totalTokens: 1 } },
          {
            id: 2,
            role: 'assistant',
            content: 'Dois.',
            meta: { model: 'modelo-b', totalTokens: 1 },
          },
          {
            id: 3,
            role: 'assistant',
            content: 'Três.',
            meta: { model: 'modelo-a', totalTokens: 1 },
          },
        ],
      }),
    );
    render(<ContextualAssistantTab />);
    expect(screen.getByText('Modelos (2): modelo-a, modelo-b')).toBeInTheDocument();
  });

  it('soma os caracteres das mensagens no cabeçalho', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [
          { id: 1, role: 'user', content: 'abc' },
          { id: 2, role: 'assistant', content: 'defgh' },
        ],
      }),
    );
    render(<ContextualAssistantTab />);
    expect(
      screen.getByText(
        '8 caracteres · 2 palavras na conversa · leitura de ~1 min · média de 4 caracteres por mensagem · média de 1 palavras por mensagem · maior mensagem: 5 caracteres · menor mensagem: 3 caracteres · maior mensagem em palavras: 1 palavras · menor mensagem em palavras: 1 palavras',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'maior resposta: 5 caracteres · menor resposta: 5 caracteres · média: 5 caracteres por resposta · total das respostas: 5 caracteres · palavras das respostas: 1 · média de palavras: 1 por resposta · maior resposta em palavras: 1 · menor resposta em palavras: 1',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'maior pergunta: 3 caracteres · menor pergunta: 3 caracteres · média: 3 caracteres por pergunta · total das perguntas: 3 caracteres · palavras das perguntas: 1 · média de palavras: 1 por pergunta · maior pergunta em palavras: 1 · menor pergunta em palavras: 1',
      ),
    ).toBeInTheDocument();
  });

  it('não mostra separador de leitura quando não há palavras', () => {
    window.sessionStorage.setItem(
      '@birthhub:copiloto-contextual:geral',
      JSON.stringify({
        surface: 'crm',
        messages: [{ id: 1, role: 'assistant', content: '   ' }],
      }),
    );
    render(<ContextualAssistantTab />);
    expect(
      screen.getByText(
        '3 caracteres · 0 palavras na conversa · média de 3 caracteres por mensagem · média de 0 palavras por mensagem · maior mensagem: 3 caracteres · menor mensagem: 3 caracteres · maior mensagem em palavras: 0 palavras · menor mensagem em palavras: 0 palavras',
      ),
    ).toBeInTheDocument();
  });
});
