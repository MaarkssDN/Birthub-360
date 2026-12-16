import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * DEM-20261211-011 — `universal_tasks_and_notes`:
 *  - a ferramenta só PROPÕE `create_task`/`create_note` (AIPendingAction) e responde `list_*` direto;
 *  - `runApprovedTasksAndNotes` (chamado pelo executor depois da aprovação humana) grava no CRM e
 *    sincroniza com Trello / Monday / Bitrix24 / ClickUp / Asana / Notion do tenant;
 *  - vínculos (lead/empresa/contato) são sempre conferidos contra a organização, na proposta e na
 *    execução.
 */

const m = vi.hoisted(() => ({
  pendingCreate: vi.fn(),
  pendingFindUnique: vi.fn(),
  leadFindFirst: vi.fn(),
  companyFindFirst: vi.fn(),
  contactFindFirst: vi.fn(),
  noteCreate: vi.fn(),
  noteFindMany: vi.fn(),
  activityCreate: vi.fn(),
  activityFindMany: vi.fn(),
  lookup: vi.fn(),
  getStatus: vi.fn(),
  listStatus: vi.fn(),
  getBitrixSettings: vi.fn(),
  assertSafeExternalUrl: vi.fn(),
  safeFetch: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    aIPendingAction: { create: m.pendingCreate, findUnique: m.pendingFindUnique },
    lead: { findFirst: m.leadFindFirst },
    company: { findFirst: m.companyFindFirst },
    contact: { findFirst: m.contactFindFirst },
    note: { create: m.noteCreate, findMany: m.noteFindMany },
    activity: { create: m.activityCreate, findMany: m.activityFindMany },
  },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../../../lib/integrations/integrationSettings.repository.js', () => ({
  integrationSettingsRepository: {
    lookup: m.lookup,
    getStatus: m.getStatus,
    listStatus: m.listStatus,
  },
}));

vi.mock('../../../integrations/bitrix/service/settings.js', () => ({
  getBitrixSettings: m.getBitrixSettings,
}));

vi.mock('../../../../shared/security/urlGuard.js', () => ({
  assertSafeExternalUrl: m.assertSafeExternalUrl,
  safeFetch: m.safeFetch,
}));

import { requestContext } from '../../../../lib/async-context.js';
import {
  findForeignTarget,
  isTasksAndNotesWrite,
  runApprovedTasksAndNotes,
  universalTasksAndNotesSchema,
  universalTasksAndNotesTool,
} from '../universalTasksAndNotesTool.js';

const ORG = 'org-a';
const inTenant = <T>(fn: () => Promise<T>, tenantId: string = ORG) =>
  requestContext.run({ tenantId }, fn);
const approved = async (input: Record<string, unknown>) =>
  JSON.parse(await runApprovedTasksAndNotes(ORG, universalTasksAndNotesSchema.parse(input)));
const invoke = async (input: Record<string, unknown>, tenantId: string = ORG) =>
  JSON.parse(String(await inTenant(() => universalTasksAndNotesTool.invoke(input), tenantId)));

const jsonResponse = (body: unknown, init: { ok?: boolean; status?: number } = {}) => ({
  ok: init.ok ?? true,
  status: init.status ?? 200,
  json: vi.fn().mockResolvedValue(body),
});

const configured = (values: Record<string, string>) => ({ state: 'configured', values });
const unreadable = (message: string) => ({ state: 'unreadable', fields: ['apiKey'], message });

function providerStatus(
  fields: Record<string, 'set' | 'unset' | 'unreadable'>,
  extra: { configured?: boolean; unreadable?: boolean } = {},
) {
  return {
    configured: extra.configured ?? true,
    unreadable: extra.unreadable ?? false,
    fields,
    masked: {},
    publicFields: {},
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', m.fetch);
  m.pendingCreate.mockResolvedValue({ id: 'pending-1' });
  m.pendingFindUnique.mockResolvedValue(null);
  m.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
  m.companyFindFirst.mockResolvedValue({ id: 'co-1' });
  m.contactFindFirst.mockResolvedValue({ id: 'ct-1' });
  m.noteCreate.mockResolvedValue({ id: 'note-1' });
  m.noteFindMany.mockResolvedValue([{ id: 'note-1' }]);
  m.activityCreate.mockResolvedValue({ id: 'act-1' });
  m.activityFindMany.mockResolvedValue([{ id: 'act-1' }, { id: 'act-2' }]);
  m.lookup.mockResolvedValue({ state: 'unconfigured' });
  m.getStatus.mockResolvedValue(providerStatus({}, { configured: false }));
  m.getBitrixSettings.mockResolvedValue({ webhookUrl: null, ambiguousConnections: false });
  m.assertSafeExternalUrl.mockResolvedValue(undefined);
  m.fetch.mockResolvedValue(jsonResponse({}));
  m.safeFetch.mockResolvedValue(jsonResponse({}));
});

describe('isTasksAndNotesWrite / findForeignTarget', () => {
  it('só create_task e create_note são escritas aprováveis', () => {
    expect(isTasksAndNotesWrite('create_task')).toBe(true);
    expect(isTasksAndNotesWrite('create_note')).toBe(true);
    expect(isTasksAndNotesWrite('list_tasks')).toBe(false);
    expect(isTasksAndNotesWrite('list_notes')).toBe(false);
    expect(isTasksAndNotesWrite('list_platforms')).toBe(false);
  });

  it('sem vínculos não consulta nada e devolve null', async () => {
    expect(await findForeignTarget(ORG, {})).toBeNull();
    expect(m.leadFindFirst).not.toHaveBeenCalled();
  });

  it('empresa de outro tenant é apontada, filtrando pela organização', async () => {
    m.companyFindFirst.mockResolvedValue(null);
    expect(await findForeignTarget(ORG, { companyId: 'co-x' })).toBe('Empresa co-x');
    expect(m.companyFindFirst.mock.calls[0][0].where).toEqual({
      id: 'co-x',
      organizationId: ORG,
      deletedAt: null,
    });
  });

  it('contato de outro tenant é apontado, filtrando pela organização', async () => {
    m.contactFindFirst.mockResolvedValue(null);
    expect(await findForeignTarget(ORG, { contactId: 'ct-x' })).toBe('Contato ct-x');
    expect(m.contactFindFirst.mock.calls[0][0].where).toEqual({
      id: 'ct-x',
      organizationId: ORG,
      deletedAt: null,
    });
  });

  it('todos os vínculos do tenant: null', async () => {
    expect(
      await findForeignTarget(ORG, { leadId: 'lead-1', companyId: 'co-1', contactId: 'ct-1' }),
    ).toBeNull();
  });
});

describe('ferramenta: proposta (nada gravado antes da aprovação)', () => {
  it('sem tenant no contexto: erro e nenhuma consulta', async () => {
    const out = JSON.parse(
      String(await universalTasksAndNotesTool.invoke({ action: 'list_tasks' })),
    );
    expect(out.error).toContain('tenant');
    expect(m.activityFindMany).not.toHaveBeenCalled();
  });

  it('create_note sem texto: erro cedo, nenhuma proposta', async () => {
    const out = await invoke({ action: 'create_note', leadId: 'lead-1', title: '   ' });
    expect(out.error).toContain('title ou description');
    expect(m.pendingCreate).not.toHaveBeenCalled();
  });

  it('create_task com empresa de outro tenant: erro e nenhuma proposta', async () => {
    m.companyFindFirst.mockResolvedValue(null);
    const out = await invoke({ action: 'create_task', companyId: 'co-de-b', title: 'X' });
    expect(out.error).toBe('Empresa co-de-b não encontrado nesta organização.');
    expect(m.pendingCreate).not.toHaveBeenCalled();
  });

  it('create_task interna: proposta de risco médio com o payload normalizado do schema', async () => {
    const out = await invoke({ action: 'create_task', leadId: 'lead-1', title: 'Ligar amanhã' });
    expect(out).toMatchObject({
      success: true,
      status: 'pending_human_approval',
      pendingActionId: 'pending-1',
    });
    const data = m.pendingCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      organizationId: ORG,
      entity: 'Activity',
      action: 'universal_tasks_and_notes',
      riskLevel: 'medium',
      payload: {
        action: 'create_task',
        platform: 'internal',
        priority: 'normal',
        leadId: 'lead-1',
        title: 'Ligar amanhã',
      },
    });
    expect(m.activityCreate).not.toHaveBeenCalled();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it('falha ao registrar a proposta: erro com detalhes, nunca sucesso', async () => {
    m.pendingCreate.mockRejectedValue(new Error('db down'));
    const out = await invoke({ action: 'create_task', title: 'X' });
    expect(out).toEqual({
      error: 'Falha ao registrar a proposta para aprovação humana.',
      details: 'db down',
    });
  });

  it('exceção ao conferir o vínculo: erro tratado, sem proposta', async () => {
    m.leadFindFirst.mockRejectedValue(new Error('timeout'));
    const out = await invoke({ action: 'create_note', leadId: 'lead-1', description: 'x' });
    expect(out).toEqual({ error: 'Falha ao processar tarefa ou anotação.', details: 'timeout' });
    expect(m.pendingCreate).not.toHaveBeenCalled();
  });

  it('exceção não-Error ao conferir o vínculo vira texto', async () => {
    m.leadFindFirst.mockRejectedValue('boom');
    const out = await invoke({ action: 'create_task', leadId: 'lead-1' });
    expect(out.details).toBe('boom');
  });
});

describe('ferramenta: leituras continuam diretas', () => {
  it('list_tasks filtra pela organização e pelos vínculos informados', async () => {
    const out = await invoke({
      action: 'list_tasks',
      leadId: 'lead-1',
      companyId: 'co-1',
      contactId: 'ct-1',
    });
    expect(out).toMatchObject({ success: true, total: 2 });
    expect(m.activityFindMany.mock.calls[0][0].where).toEqual({
      organizationId: ORG,
      leadId: 'lead-1',
      companyId: 'co-1',
      contactId: 'ct-1',
    });
    expect(m.pendingCreate).not.toHaveBeenCalled();
  });

  it('list_tasks sem vínculo: só a organização no filtro', async () => {
    await invoke({ action: 'list_tasks' });
    expect(m.activityFindMany.mock.calls[0][0].where).toEqual({ organizationId: ORG });
  });

  it.each([
    [{ leadId: 'lead-1' }, { leadId: 'lead-1' }],
    [{ companyId: 'co-1' }, { companyId: 'co-1' }],
    [{ contactId: 'ct-1' }, { contactId: 'ct-1' }],
    [{}, {}],
  ])('list_notes usa o vínculo mais específico (%j)', async (args, where) => {
    const out = await invoke({ action: 'list_notes', ...args });
    expect(out).toMatchObject({ success: true, total: 1 });
    expect(m.noteFindMany.mock.calls[0][0].where).toEqual(where);
  });

  it('list_platforms: só estado por plataforma, ilegível sinalizado', async () => {
    const off = providerStatus({ apiKey: 'unset' }, { configured: false });
    m.listStatus.mockResolvedValue({
      trello: providerStatus({ apiKey: 'set', token: 'set' }),
      monday: providerStatus({ apiKey: 'unreadable' }, { configured: false, unreadable: true }),
      clickup: off,
      asana: providerStatus({ accessToken: 'set' }),
      notion: off,
    });
    m.getBitrixSettings.mockResolvedValue({ webhookUrl: 'https://portal.bitrix24.com/rest/1/x' });

    const out = await invoke({ action: 'list_platforms' });
    expect(out.plataformasSuportadas).toMatchObject({
      internalCrm: { ativo: true },
      trello: { conectado: true },
      monday: { conectado: false, ilegivel: true },
      bitrix24Tasks: { conectado: true },
      clickup: { conectado: false },
      asana: { conectado: true },
      notion: { conectado: false },
    });
    expect(out.plataformasSuportadas.trello.ilegivel).toBeUndefined();
  });

  it('erro na leitura: JSON de erro (não lança)', async () => {
    m.activityFindMany.mockRejectedValue(new Error('db down'));
    const out = await invoke({ action: 'list_tasks' });
    expect(out).toEqual({ error: 'Falha ao processar tarefa ou anotação.', details: 'db down' });
  });

  it('erro não-Error na leitura vira texto', async () => {
    m.noteFindMany.mockRejectedValue('falhou');
    const out = await invoke({ action: 'list_notes' });
    expect(out.details).toBe('falhou');
  });
});

describe('runApprovedTasksAndNotes: guarda do executor', () => {
  it('leitura não é aprovável: recusa sem consultar nada', async () => {
    const out = await approved({ action: 'list_notes' });
    expect(out.error).toBe('Ação list_notes não é uma escrita aprovável.');
    expect(m.noteFindMany).not.toHaveBeenCalled();
  });

  it('contato de outro tenant na execução: targetNotFound e nada gravado', async () => {
    m.contactFindFirst.mockResolvedValue(null);
    const out = await approved({ action: 'create_note', contactId: 'ct-b', description: 'x' });
    expect(out).toEqual({
      error: 'Contato ct-b não encontrado nesta organização.',
      targetNotFound: true,
    });
    expect(m.noteCreate).not.toHaveBeenCalled();
  });
});

describe('runApprovedTasksAndNotes: create_note aprovada', () => {
  it('título + descrição viram conteúdo com cabeçalho; vínculo na empresa', async () => {
    const out = await approved({
      action: 'create_note',
      companyId: 'co-1',
      title: 'Reunião',
      description: 'Pediu proposta',
    });
    expect(out).toMatchObject({
      success: true,
      noteId: 'note-1',
      targetType: 'company',
      targetId: 'co-1',
      externalSync: null,
    });
    expect(m.noteCreate.mock.calls[0][0].data).toEqual({
      content: '### Reunião\nPediu proposta',
      author: 'Swarm AI Agent',
      companyId: 'co-1',
    });
  });

  it('só título, vínculo no contato', async () => {
    const out = await approved({ action: 'create_note', contactId: 'ct-1', title: 'Só título' });
    expect(out).toMatchObject({ targetType: 'contact', targetId: 'ct-1' });
    expect(m.noteCreate.mock.calls[0][0].data).toMatchObject({
      content: 'Só título',
      contactId: 'ct-1',
    });
  });

  it('sem vínculo grava na organização (alvo = org)', async () => {
    const out = await approved({ action: 'create_note', description: 'Geral' });
    expect(out).toMatchObject({ targetType: 'organization', targetId: ORG });
  });

  it('sem texto: erro e nada gravado', async () => {
    const out = await approved({ action: 'create_note', leadId: 'lead-1', description: '  ' });
    expect(out.error).toContain('title ou description');
    expect(m.noteCreate).not.toHaveBeenCalled();
  });

  it('notion configurado: cria a página com a chave e a página-pai do tenant', async () => {
    m.lookup.mockResolvedValue(configured({ apiKey: ' notion-key ', parentPageId: ' page-1 ' }));
    m.fetch.mockResolvedValue(jsonResponse({}, { ok: true, status: 200 }));

    const out = await approved({
      action: 'create_note',
      platform: 'notion',
      leadId: 'lead-1',
      title: 'Ata',
      description: 'Conteúdo',
    });

    expect(out.externalSync).toEqual({ platform: 'notion', status: 200, ok: true });
    const [url, init] = m.fetch.mock.calls[0];
    expect(url).toBe('https://api.notion.com/v1/pages');
    expect(init.headers.Authorization).toBe('Bearer notion-key');
    const body = JSON.parse(init.body);
    expect(body.parent).toEqual({ page_id: 'page-1' });
    expect(body.properties.title[0].text.content).toBe('Ata');
    expect(JSON.stringify(out)).not.toContain('notion-key');
  });

  it('notion via "all" com página-pai informada e sem título usa o título padrão', async () => {
    m.lookup.mockResolvedValue(configured({ apiKey: 'k' }));
    await approved({
      action: 'create_note',
      platform: 'all',
      leadId: 'lead-1',
      description: 'x',
      boardOrListId: 'page-explicita',
    });
    const body = JSON.parse(m.fetch.mock.calls[0][1].body);
    expect(body.parent).toEqual({ page_id: 'page-explicita' });
    expect(body.properties.title[0].text.content).toBe('Nota Criada pelo Swarm BirthHub 360');
  });

  it('notion sem página-pai: grava só no CRM, sem chamada externa', async () => {
    m.lookup.mockResolvedValue(configured({ apiKey: 'k' }));
    const out = await approved({
      action: 'create_note',
      platform: 'notion',
      leadId: 'lead-1',
      description: 'x',
    });
    expect(out.externalSync).toBeNull();
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it('notion ilegível: pede reconfiguração e não chama a API', async () => {
    m.lookup.mockResolvedValue(unreadable('Credenciais do Notion ilegíveis'));
    const out = await approved({
      action: 'create_note',
      platform: 'notion',
      leadId: 'lead-1',
      description: 'x',
    });
    expect(out.externalSync).toMatchObject({
      platform: 'notion',
      status: 'reconfiguration_required',
    });
    expect(m.fetch).not.toHaveBeenCalled();
    expect(m.noteCreate).toHaveBeenCalledTimes(1);
  });
});

describe('runApprovedTasksAndNotes: create_task aprovada', () => {
  it('interna com lead: grava a Activity na organização com a data informada', async () => {
    const out = await approved({
      action: 'create_task',
      leadId: 'lead-1',
      title: 'Ligar',
      description: 'Confirmar volume',
      dueDate: '2026-12-20T14:00:00Z',
    });
    expect(out).toMatchObject({
      success: true,
      internalActivityId: 'act-1',
      title: 'Ligar',
      externalSync: {},
    });
    const data = m.activityCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      organizationId: ORG,
      type: 'Tarefa',
      leadId: 'lead-1',
      observations: 'Ligar - Confirmar volume',
    });
    expect(data.date.toISOString()).toBe('2026-12-20T14:00:00.000Z');
  });

  it('data inválida cai em "agora" na Activity', async () => {
    const before = Date.now();
    await approved({ action: 'create_task', leadId: 'lead-1', dueDate: 'não-é-data' });
    const data = m.activityCreate.mock.calls[0][0].data;
    expect(data.date.getTime()).toBeGreaterThanOrEqual(before);
    expect(data.observations).toBe('Tarefa comercial gerada pelo Swarm');
  });

  it('sem lead: nenhuma Activity, título vem da descrição', async () => {
    const out = await approved({ action: 'create_task', description: 'Revisar contrato' });
    expect(out).toMatchObject({ internalActivityId: null, title: 'Revisar contrato' });
    expect(m.activityCreate).not.toHaveBeenCalled();
  });

  it('trello configurado: cria o card na lista padrão do tenant', async () => {
    m.lookup.mockResolvedValue(
      configured({ apiKey: 'trello-key-1', token: 'trello-token-1', defaultListId: ' list-1 ' }),
    );
    m.fetch.mockResolvedValue(jsonResponse({ id: 'card-1', shortUrl: 'https://trello.com/c/1' }));

    const out = await approved({
      action: 'create_task',
      platform: 'trello',
      title: 'Card',
      description: 'Detalhe',
      dueDate: '2026-12-20T14:00:00Z',
    });

    expect(out.externalSync.trello).toEqual({
      ok: true,
      status: 200,
      cardId: 'card-1',
      url: 'https://trello.com/c/1',
    });
    const url = new URL(m.fetch.mock.calls[0][0]);
    expect(url.hostname).toBe('api.trello.com');
    expect(url.searchParams.get('idList')).toBe('list-1');
    expect(url.searchParams.get('desc')).toBe('Detalhe');
    expect(url.searchParams.get('due')).toBe('2026-12-20T14:00:00.000Z');
    expect(url.searchParams.get('token')).toBe('trello-token-1');
    expect(JSON.stringify(out)).not.toContain('trello-token-1');
    expect(JSON.stringify(out)).not.toContain('trello-key-1');
  });

  it('trello com resposta sem JSON e data inválida: ids nulos, sem "due"', async () => {
    m.lookup.mockResolvedValue(configured({ apiKey: 'tk', token: 'tt' }));
    m.fetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: vi.fn().mockRejectedValue(new Error('not json')),
    });

    const out = await approved({
      action: 'create_task',
      platform: 'trello',
      title: 'Card',
      boardOrListId: 'list-x',
      dueDate: 'inválida',
    });

    expect(out.externalSync.trello).toEqual({ ok: false, status: 500, cardId: null, url: null });
    const url = new URL(m.fetch.mock.calls[0][0]);
    expect(url.searchParams.get('idList')).toBe('list-x');
    expect(url.searchParams.has('due')).toBe(false);
    expect(url.searchParams.has('desc')).toBe(false);
  });

  it('trello sem credenciais: aviso e nenhuma chamada externa', async () => {
    const out = await approved({ action: 'create_task', platform: 'trello', title: 'X' });
    expect(out.externalSync.trello.ok).toBe(false);
    expect(out.externalSync.trello.warning).toContain('Trello');
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it('monday configurado: cria o item no board do tenant', async () => {
    m.lookup.mockResolvedValue(configured({ apiKey: 'mk', boardId: ' 123 ' }));
    m.fetch.mockResolvedValue(jsonResponse({ data: { create_item: { id: 'item-9' } } }));

    const out = await approved({ action: 'create_task', platform: 'monday', title: 'Item' });

    expect(out.externalSync.monday).toEqual({ ok: true, itemId: 'item-9' });
    const [url, init] = m.fetch.mock.calls[0];
    expect(url).toBe('https://api.monday.com/v2');
    expect(init.headers.Authorization).toBe('mk');
    expect(JSON.parse(init.body).variables).toEqual({ boardId: '123', itemName: 'Item' });
  });

  it('monday com resposta sem JSON: itemId nulo', async () => {
    m.lookup.mockResolvedValue(configured({ apiKey: 'mk' }));
    m.fetch.mockResolvedValue({ ok: false, status: 401, json: vi.fn().mockRejectedValue('x') });
    const out = await approved({
      action: 'create_task',
      platform: 'monday',
      title: 'Item',
      boardOrListId: 'board-x',
    });
    expect(out.externalSync.monday).toEqual({ ok: false, itemId: null });
  });

  it('monday ilegível: reconfiguração, sem chamada', async () => {
    m.lookup.mockResolvedValue(unreadable('Credenciais do Monday ilegíveis'));
    const out = await approved({ action: 'create_task', platform: 'monday', title: 'X' });
    expect(out.externalSync.monday.status).toBe('reconfiguration_required');
    expect(m.fetch).not.toHaveBeenCalled();
  });

  it('monday sem credenciais: aviso', async () => {
    const out = await approved({ action: 'create_task', platform: 'monday', title: 'X' });
    expect(out.externalSync.monday.warning).toContain('Monday.com');
  });

  it('bitrix: valida a URL e cria a task com prioridade alta', async () => {
    m.getBitrixSettings.mockResolvedValue({ webhookUrl: 'https://portal.bitrix24.com/rest/1/x' });
    m.safeFetch.mockResolvedValue(jsonResponse({ result: { task: { id: 'bx-7' } } }));

    const out = await approved({
      action: 'create_task',
      platform: 'bitrix',
      title: 'Task',
      priority: 'urgent',
    });

    expect(out.externalSync.bitrix).toEqual({ ok: true, taskId: 'bx-7' });
    const endpoint = 'https://portal.bitrix24.com/rest/1/x/tasks.task.add.json';
    expect(m.assertSafeExternalUrl).toHaveBeenCalledWith(endpoint);
    const [url, init] = m.safeFetch.mock.calls[0];
    expect(url).toBe(endpoint);
    expect(JSON.parse(init.body).fields).toMatchObject({
      TITLE: 'Task',
      DESCRIPTION: '',
      PRIORITY: '2',
    });
  });

  it('bitrix com barra final e prioridade normal; resposta sem JSON', async () => {
    m.getBitrixSettings.mockResolvedValue({ webhookUrl: 'https://portal.bitrix24.com/rest/1/x/' });
    m.safeFetch.mockResolvedValue({ ok: false, status: 400, json: vi.fn().mockRejectedValue('x') });

    const out = await approved({
      action: 'create_task',
      platform: 'bitrix',
      title: 'Task',
      description: 'Desc',
    });

    expect(out.externalSync.bitrix).toEqual({ ok: false, taskId: null });
    const [url, init] = m.safeFetch.mock.calls[0];
    expect(url).toBe('https://portal.bitrix24.com/rest/1/x/tasks.task.add.json');
    expect(JSON.parse(init.body).fields).toMatchObject({ DESCRIPTION: 'Desc', PRIORITY: '1' });
  });

  it('bitrix com mais de um portal: recusa por ambiguidade, sem chamada', async () => {
    m.getBitrixSettings.mockResolvedValue({ webhookUrl: null, ambiguousConnections: true });
    const out = await approved({ action: 'create_task', platform: 'bitrix', title: 'X' });
    expect(out.externalSync.bitrix.ok).toBe(false);
    expect(out.externalSync.bitrix.warning).toContain('ambiguidade');
    expect(m.safeFetch).not.toHaveBeenCalled();
  });

  it('bitrix sem webhook: nada sincronizado', async () => {
    const out = await approved({ action: 'create_task', platform: 'bitrix', title: 'X' });
    expect(out.externalSync.bitrix).toBeUndefined();
  });

  it('URL do bitrix recusada pelo guard: erro tratado, sem chamada', async () => {
    m.getBitrixSettings.mockResolvedValue({ webhookUrl: 'http://10.0.0.1/rest' });
    m.assertSafeExternalUrl.mockRejectedValue(new Error('URL interna bloqueada'));
    const out = await approved({ action: 'create_task', platform: 'bitrix', title: 'X' });
    expect(out).toEqual({
      error: 'Falha ao processar tarefa ou anotação.',
      details: 'URL interna bloqueada',
    });
    expect(m.safeFetch).not.toHaveBeenCalled();
  });

  it('clickup com apiKey: reporta configurado (só status, nunca o segredo)', async () => {
    m.getStatus.mockResolvedValue(providerStatus({ apiKey: 'set' }));
    const out = await approved({ action: 'create_task', platform: 'clickup', title: 'X' });
    expect(out.externalSync.clickup).toEqual({
      configured: true,
      message: 'Tarefa sincronizada com CLICKUP e registrada no CRM.',
    });
    expect(m.getStatus).toHaveBeenCalledWith(ORG, 'clickup');
  });

  it('asana sem token: orienta a configurar integration.asana', async () => {
    const out = await approved({ action: 'create_task', platform: 'asana', title: 'X' });
    expect(out.externalSync.asana.configured).toBe(false);
    expect(out.externalSync.asana.message).toContain('integration.asana');
  });

  it('asana ilegível: reconfiguração', async () => {
    m.getStatus.mockResolvedValue(
      providerStatus({ accessToken: 'unreadable' }, { configured: false, unreadable: true }),
    );
    const out = await approved({ action: 'create_task', platform: 'asana', title: 'X' });
    expect(out.externalSync.asana).toMatchObject({
      platform: 'asana',
      status: 'reconfiguration_required',
    });
  });

  it('"all" sem credenciais: só a Activity, sem avisos por plataforma', async () => {
    const out = await approved({ action: 'create_task', platform: 'all', leadId: 'lead-1' });
    expect(out.internalActivityId).toBe('act-1');
    expect(out.externalSync).toEqual({});
    expect(m.lookup).toHaveBeenCalledWith(ORG, 'trello');
    expect(m.lookup).toHaveBeenCalledWith(ORG, 'monday');
    expect(m.getBitrixSettings).toHaveBeenCalledWith(ORG);
  });
});
