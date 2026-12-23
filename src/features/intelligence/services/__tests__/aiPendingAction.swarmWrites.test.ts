import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * DEM-20261211-011 — escritas diretas do enxame passam a exigir aprovação humana.
 *
 * Para cada ferramenta de escrita de risco: (1) a chamada da IA só cria uma `AIPendingAction` e não
 * grava o efeito; (2) o executor (`executeAction`) grava o efeito depois da aprovação, refazendo o
 * filtro por organização; (3) alvo de outro tenant não recebe nada, nem na proposta nem na execução;
 * (4) payload inválido ou tipo desconhecido nunca devolvem sucesso falso.
 */

const m = vi.hoisted(() => ({
  pendingCreate: vi.fn(),
  pendingFindUnique: vi.fn(),
  pendingUpdate: vi.fn(),
  leadFindFirst: vi.fn(),
  leadUpdateMany: vi.fn(),
  companyFindFirst: vi.fn(),
  contactFindFirst: vi.fn(),
  noteCreate: vi.fn(),
  activityCreate: vi.fn(),
  promptCreate: vi.fn(),
  assertPiiExternalConsent: vi.fn(),
  generateEmailDraft: vi.fn(),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    aIPendingAction: {
      create: m.pendingCreate,
      findUnique: m.pendingFindUnique,
      update: m.pendingUpdate,
    },
    lead: { findFirst: m.leadFindFirst, updateMany: m.leadUpdateMany },
    company: { findFirst: m.companyFindFirst },
    contact: { findFirst: m.contactFindFirst },
    note: { create: m.noteCreate },
    activity: { create: m.activityCreate },
    prompt: { create: m.promptCreate },
  },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../../../../shared/di/container.js', () => ({
  container: { resolve: () => undefined },
}));

vi.mock('../guardrails.service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../guardrails.service.js')>()),
  assertPiiExternalConsent: m.assertPiiExternalConsent,
}));

vi.mock('../../../../lib/ai/features.js', () => ({
  generateEmailDraft: m.generateEmailDraft,
}));

import { requestContext } from '../../../../lib/async-context.js';
import { copywriterTool } from '../../tools/copywriterTool.js';
import { updateLeadQualificationTool } from '../../tools/crmTools.js';
import { universalTasksAndNotesTool } from '../../tools/universalTasksAndNotesTool.js';
import { executeAction, executeAndRecord } from '../aiPendingAction.service.js';

const ORG = 'org-a';
const inTenant = <T>(fn: () => Promise<T>, tenantId: string = ORG) =>
  requestContext.run({ tenantId }, fn);

beforeEach(() => {
  vi.clearAllMocks();
  m.pendingCreate.mockResolvedValue({ id: 'pending-1' });
  m.pendingFindUnique.mockResolvedValue(null);
  m.leadFindFirst.mockResolvedValue({ id: 'lead-1', company: null, contact: null });
  m.leadUpdateMany.mockResolvedValue({ count: 1 });
  m.companyFindFirst.mockResolvedValue({ id: 'co-1' });
  m.contactFindFirst.mockResolvedValue({ id: 'ct-1' });
  m.noteCreate.mockResolvedValue({ id: 'note-1' });
  m.activityCreate.mockResolvedValue({ id: 'act-1' });
  m.promptCreate.mockResolvedValue({ id: 'prompt-1' });
  m.assertPiiExternalConsent.mockResolvedValue(undefined);
  m.generateEmailDraft.mockResolvedValue('Assunto: Oi\n\nCorpo real gerado.');
});

describe('update_lead_qualification (escrita de risco: score/status do funil)', () => {
  const args = { leadId: 'lead-1', score: 82, summary: 'ICP forte', status: 'Qualificacao_SDR' };

  it('ferramenta só propõe: cria AIPendingAction do tenant e NÃO altera o Lead', async () => {
    const out = await inTenant(() => updateLeadQualificationTool.invoke(args));

    expect(String(out)).toContain('aguardando aprovação humana');
    expect(m.leadUpdateMany).not.toHaveBeenCalled();
    expect(m.pendingCreate).toHaveBeenCalledTimes(1);
    const data = m.pendingCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      organizationId: ORG,
      entity: 'Lead',
      action: 'update_lead_qualification',
      payload: args,
    });
    expect(m.leadFindFirst.mock.calls[0][0].where).toEqual({ id: 'lead-1', organizationId: ORG });
  });

  it('lead de outro tenant: erro e nenhuma proposta', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    const out = await inTenant(() => updateLeadQualificationTool.invoke(args), 'org-b');

    expect(String(out)).toContain('não encontrado');
    expect(m.pendingCreate).not.toHaveBeenCalled();
  });

  it('sem tenant no contexto: erro e nenhuma proposta', async () => {
    const out = await updateLeadQualificationTool.invoke(args);
    expect(String(out)).toContain('contexto de organização ausente');
    expect(m.pendingCreate).not.toHaveBeenCalled();
  });

  it('retentativa da mesma proposta (P2002) devolve a ação já existente', async () => {
    m.pendingCreate.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    m.pendingFindUnique.mockResolvedValue({ id: 'pending-existente' });
    const out = await inTenant(() => updateLeadQualificationTool.invoke(args));
    expect(String(out)).toContain('aguardando aprovação humana');
  });

  it('falha ao registrar a proposta: erro, nunca sucesso falso', async () => {
    m.pendingCreate.mockRejectedValue(new Error('db down'));
    const out = await inTenant(() => updateLeadQualificationTool.invoke(args));
    expect(String(out)).toMatch(/^Erro/);
  });

  it('P2002 sem a linha existente (corrida com expurgo): erro, nunca sucesso falso', async () => {
    m.pendingCreate.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    m.pendingFindUnique.mockResolvedValue(null);
    const out = await inTenant(() => updateLeadQualificationTool.invoke(args));
    expect(String(out)).toBe('Erro ao registrar a proposta de qualificação: unique');
    expect(m.pendingFindUnique.mock.calls[0][0].where).toEqual({
      organizationId_idempotencyKey: {
        organizationId: ORG,
        idempotencyKey: m.pendingCreate.mock.calls[0][0].data.idempotencyKey,
      },
    });
  });

  it('falha não-Error ao registrar a proposta vira texto', async () => {
    m.pendingCreate.mockRejectedValue('conexão perdida');
    const out = await inTenant(() => updateLeadQualificationTool.invoke(args));
    expect(String(out)).toBe('Erro ao registrar a proposta de qualificação: conexão perdida');
  });

  it('exceção ao conferir o lead: erro de proposta e nada registrado', async () => {
    m.leadFindFirst.mockRejectedValue(new Error('timeout'));
    const out = await inTenant(() => updateLeadQualificationTool.invoke(args));
    expect(String(out)).toBe('Erro ao propor qualificação: timeout');
    expect(m.pendingCreate).not.toHaveBeenCalled();
  });

  it('exceção não-Error ao conferir o lead vira texto', async () => {
    m.leadFindFirst.mockRejectedValue('falhou');
    const out = await inTenant(() => updateLeadQualificationTool.invoke(args));
    expect(String(out)).toBe('Erro ao propor qualificação: falhou');
  });

  it('a chave de idempotência inclui ação, hash do payload e janela de 30 min', async () => {
    await inTenant(() => updateLeadQualificationTool.invoke(args));
    expect(m.pendingCreate.mock.calls[0][0].data.idempotencyKey).toMatch(
      /^swarm:update_lead_qualification:[0-9a-f]{32}:\d+$/,
    );
  });

  it('executor aprovado: grava score/status filtrando pela organização da ação', async () => {
    const result = await executeAction({
      id: 'pa-1',
      action: 'update_lead_qualification',
      organizationId: ORG,
      payload: args,
    });

    expect(result).toEqual({ sent: true });
    const call = m.leadUpdateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'lead-1', organizationId: ORG });
    expect(call.data.score).toBe(82);
    expect(call.data.qualification).toMatchObject({ score: 82, summary: 'ICP forte' });
  });

  it('executor: lead inexistente no tenant da ação → target_not_found (nada gravado)', async () => {
    m.leadUpdateMany.mockResolvedValue({ count: 0 });
    const result = await executeAction({
      id: 'pa-1',
      action: 'update_lead_qualification',
      organizationId: 'org-b',
      payload: args,
    });
    expect(result).toEqual({ sent: false, reason: 'target_not_found' });
  });

  it('executeAndRecord: alvo sumido registra erro legível e não marca como executada', async () => {
    m.leadUpdateMany.mockResolvedValue({ count: 0 });
    m.pendingUpdate.mockResolvedValue({});
    const result = await executeAndRecord({
      id: 'pa-1',
      action: 'update_lead_qualification',
      organizationId: ORG,
      payload: args,
    });
    expect(result).toEqual({ sent: false, reason: 'target_not_found' });
    const call = m.pendingUpdate.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'pa-1' });
    expect(call.data.executed).toBeUndefined();
    expect(call.data.executionError).toBe(
      'Registro alvo (lead, empresa ou contato) não existe mais nesta organização — nada foi gravado.',
    );
  });

  it('executeAndRecord: qualificação aprovada marca a ação como executada', async () => {
    m.pendingUpdate.mockResolvedValue({});
    const result = await executeAndRecord({
      id: 'pa-1',
      action: 'update_lead_qualification',
      organizationId: ORG,
      payload: args,
    });
    expect(result).toEqual({ sent: true });
    expect(m.pendingUpdate.mock.calls[0][0].data).toMatchObject({
      executed: true,
      executionError: null,
    });
  });

  it('executor: status mapeado para o enum Prisma na gravação aprovada', async () => {
    await executeAction({
      id: 'pa-1',
      action: 'update_lead_qualification',
      organizationId: ORG,
      payload: { ...args, status: 'Lead_Desqualificado' },
    });
    expect(m.leadUpdateMany.mock.calls[0][0].data.status).toBe('Lead_Desqualificado');
  });

  it.each([
    ['score fora de 0..100', { ...args, score: 150 }],
    ['status desconhecido', { ...args, status: 'Ganho' }],
    ['sem summary', { ...args, summary: '' }],
    ['score negativo', { ...args, score: -1 }],
    ['score não numérico', { ...args, score: '80' }],
    ['score infinito', { ...args, score: Number.POSITIVE_INFINITY }],
    ['sem leadId', { ...args, leadId: '' }],
    ['sem status', { ...args, status: undefined }],
  ])('executor: payload inválido (%s) → unsupported_action sem gravar', async (_c, payload) => {
    const result = await executeAction({
      id: 'pa-1',
      action: 'update_lead_qualification',
      organizationId: ORG,
      payload,
    });
    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(m.leadUpdateMany).not.toHaveBeenCalled();
  });

  it('executor: ação sem organização → unsupported_action', async () => {
    const result = await executeAction({
      id: 'pa-1',
      action: 'update_lead_qualification',
      organizationId: null,
      payload: args,
    } as never);
    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(m.leadUpdateMany).not.toHaveBeenCalled();
  });
});

describe('save_prompt (escrita de risco: Prompt aprovado reutilizado por agentes)', () => {
  it('executor aprovado: cria o Prompt da organização da ação com o conteúdo aprovado', async () => {
    const result = await executeAction({
      id: 'pa-2',
      action: 'save_prompt',
      organizationId: ORG,
      payload: {
        name: 'Script CFO',
        category: 'cold_call_script',
        tags: ['cold_call_script', 'swarm-generated', 42],
        content: 'Roteiro aprovado.',
      },
    });

    expect(result).toEqual({ sent: true });
    const data = m.promptCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      organizationId: ORG,
      name: 'Script CFO',
      category: 'cold_call_script',
      approved: true,
      tags: ['cold_call_script', 'swarm-generated'],
    });
    expect(data.history[0].content).toBe('Roteiro aprovado.');
  });

  it('executor: tags ausentes viram lista vazia e textos são aparados', async () => {
    const result = await executeAction({
      id: 'pa-2',
      action: 'save_prompt',
      organizationId: ORG,
      payload: { name: '  Pitch  ', category: ' pitch ', content: 'Texto' },
    });
    expect(result).toEqual({ sent: true });
    expect(m.promptCreate.mock.calls[0][0].data).toMatchObject({
      name: 'Pitch',
      category: 'pitch',
      tags: [],
    });
  });

  it('executor: ação sem organização → unsupported_action, nenhum Prompt criado', async () => {
    const result = await executeAction({
      id: 'pa-2',
      action: 'save_prompt',
      organizationId: null,
      payload: { name: 'X', category: 'pitch', content: 'Texto' },
    } as never);
    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(m.promptCreate).not.toHaveBeenCalled();
  });

  it('executor: sem conteúdo → unsupported_action, nenhum Prompt criado', async () => {
    const result = await executeAction({
      id: 'pa-2',
      action: 'save_prompt',
      organizationId: ORG,
      payload: { name: 'X', category: 'pitch', content: '   ' },
    });
    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(m.promptCreate).not.toHaveBeenCalled();
  });
});

describe('universal_tasks_and_notes (escrita de risco: CRM + plataformas externas do tenant)', () => {
  it('create_note pela ferramenta só propõe — nenhuma Note gravada', async () => {
    const out = await inTenant(() =>
      universalTasksAndNotesTool.invoke({
        action: 'create_note',
        platform: 'internal',
        leadId: 'lead-1',
        description: 'Cliente pediu proposta até sexta.',
      }),
    );

    const parsed = JSON.parse(String(out));
    expect(parsed).toMatchObject({ success: true, status: 'pending_human_approval' });
    expect(m.noteCreate).not.toHaveBeenCalled();
    expect(m.pendingCreate.mock.calls[0][0].data).toMatchObject({
      organizationId: ORG,
      entity: 'Note',
      action: 'universal_tasks_and_notes',
      riskLevel: 'medium',
    });
  });

  it('create_task com sincronização externa é proposta como risco alto', async () => {
    await inTenant(() =>
      universalTasksAndNotesTool.invoke({ action: 'create_task', platform: 'trello', title: 'X' }),
    );
    expect(m.activityCreate).not.toHaveBeenCalled();
    expect(m.pendingCreate.mock.calls[0][0].data).toMatchObject({
      entity: 'Activity',
      riskLevel: 'high',
    });
  });

  it('create_note com lead de outro tenant: erro e nenhuma proposta', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    const out = await inTenant(
      () =>
        universalTasksAndNotesTool.invoke({
          action: 'create_note',
          leadId: 'lead-de-a',
          description: 'x',
        }),
      'org-b',
    );
    expect(JSON.parse(String(out)).error).toContain('não encontrado');
    expect(m.leadFindFirst.mock.calls[0][0].where).toEqual({
      id: 'lead-de-a',
      organizationId: 'org-b',
    });
    expect(m.pendingCreate).not.toHaveBeenCalled();
  });

  it('create_note sem vínculo: erro cedo, nenhuma proposta', async () => {
    const out = await inTenant(() =>
      universalTasksAndNotesTool.invoke({ action: 'create_note', description: 'x' }),
    );
    expect(JSON.parse(String(out)).error).toBeTruthy();
    expect(m.pendingCreate).not.toHaveBeenCalled();
  });

  it('executor aprovado: grava a Note no lead do tenant da ação', async () => {
    const result = await executeAction({
      id: 'pa-3',
      action: 'universal_tasks_and_notes',
      organizationId: ORG,
      payload: {
        action: 'create_note',
        platform: 'internal',
        leadId: 'lead-1',
        description: 'Nota',
      },
    });
    expect(result).toEqual({ sent: true });
    expect(m.noteCreate.mock.calls[0][0].data).toMatchObject({ leadId: 'lead-1', content: 'Nota' });
  });

  it('executor: lead que não é do tenant da ação → target_not_found e nada gravado', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    const result = await executeAction({
      id: 'pa-3',
      action: 'universal_tasks_and_notes',
      organizationId: 'org-b',
      payload: { action: 'create_note', leadId: 'lead-de-a', description: 'Nota' },
    });
    expect(result).toEqual({ sent: false, reason: 'target_not_found' });
    expect(m.noteCreate).not.toHaveBeenCalled();
  });

  it('executor: ação sem organização → unsupported_action e nada gravado', async () => {
    const result = await executeAction({
      id: 'pa-3',
      action: 'universal_tasks_and_notes',
      organizationId: null,
      payload: { action: 'create_note', leadId: 'lead-1', description: 'Nota' },
    } as never);
    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(m.leadFindFirst).not.toHaveBeenCalled();
    expect(m.noteCreate).not.toHaveBeenCalled();
  });

  it('executor: payload fora do schema → unsupported_action', async () => {
    const result = await executeAction({
      id: 'pa-3',
      action: 'universal_tasks_and_notes',
      organizationId: ORG,
      payload: { action: 'delete_all' },
    });
    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
  });

  it('executor: falha na gravação aprovada → send_failed (sem sucesso falso)', async () => {
    m.noteCreate.mockRejectedValue(new Error('db down'));
    const result = await executeAction({
      id: 'pa-3',
      action: 'universal_tasks_and_notes',
      organizationId: ORG,
      payload: { action: 'create_note', leadId: 'lead-1', description: 'Nota' },
    });
    expect(result).toEqual({ sent: false, reason: 'send_failed' });
  });

  it('executor aprovado: create_task interna grava a Activity na organização da ação', async () => {
    const result = await executeAction({
      id: 'pa-4',
      action: 'universal_tasks_and_notes',
      organizationId: ORG,
      payload: { action: 'create_task', platform: 'internal', leadId: 'lead-1', title: 'Ligar' },
    });
    expect(result).toEqual({ sent: true });
    expect(m.activityCreate.mock.calls[0][0].data).toMatchObject({
      organizationId: ORG,
      leadId: 'lead-1',
    });
  });

  it('executor: leitura (list_tasks) não é ação aprovável → unsupported_action', async () => {
    const result = await executeAction({
      id: 'pa-3',
      action: 'universal_tasks_and_notes',
      organizationId: ORG,
      payload: { action: 'list_tasks' },
    });
    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
  });
});

describe('generate_cold_email_copy (nota no histórico do Lead passa por aprovação)', () => {
  const args = {
    leadId: 'lead-1',
    targetRole: 'CFO',
    icpPainPoint: 'custo de frete',
    tone: 'Consultivo' as const,
  };

  it('devolve o rascunho e só propõe a nota (universal_tasks_and_notes/create_note)', async () => {
    const out = await inTenant(() => copywriterTool.invoke(args));

    expect(String(out)).toContain('Corpo real gerado.');
    expect(String(out)).toContain('aguarda aprovação humana');
    expect(m.noteCreate).not.toHaveBeenCalled();
    const data = m.pendingCreate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      organizationId: ORG,
      entity: 'Note',
      action: 'universal_tasks_and_notes',
    });
    expect(data.payload).toMatchObject({
      action: 'create_note',
      platform: 'internal',
      leadId: 'lead-1',
    });
    expect(data.payload.description).toContain('Corpo real gerado.');
  });

  it('lead de outro tenant: erro, nada gerado nem proposto', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    const out = await inTenant(() => copywriterTool.invoke(args), 'org-b');

    expect(String(out)).toContain('não encontrado');
    expect(m.generateEmailDraft).not.toHaveBeenCalled();
    expect(m.pendingCreate).not.toHaveBeenCalled();
    expect(m.noteCreate).not.toHaveBeenCalled();
  });

  it('falha ao registrar a proposta: avisa que não foi registrada (sem sucesso falso)', async () => {
    m.pendingCreate.mockRejectedValue(new Error('db down'));
    const out = await inTenant(() => copywriterTool.invoke(args));
    expect(String(out)).toContain('NÃO foi possível registrar');
    expect(m.noteCreate).not.toHaveBeenCalled();
  });
});

describe('tipo desconhecido', () => {
  it('continua sem sucesso falso', async () => {
    const result = await executeAction({
      id: 'pa-x',
      action: 'delete_everything',
      organizationId: ORG,
      payload: {},
    });
    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
  });
});

describe('start_cadence (FIX-LEADS-TENANT-6)', () => {
  it('lead estrangeiro/soft-deletado: nenhuma Note gravada', async () => {
    m.leadUpdateMany.mockResolvedValue({ count: 0 });

    const result = await executeAction({
      id: 'pending-1',
      action: 'start_cadence',
      payload: { leadId: 'lead-estrangeiro', cadenceType: 'outbound' },
      organizationId: ORG,
    } as never);

    expect(result).toEqual({ sent: false, reason: 'target_not_found' });
    expect(m.leadUpdateMany).toHaveBeenCalledWith({
      where: { id: 'lead-estrangeiro', organizationId: ORG, deletedAt: null },
      data: { status: 'Cadencia_Iniciada' },
    });
    expect(m.noteCreate).not.toHaveBeenCalled();
  });
describe('start_cadence (FIX-AUTORIZACAO-3-20261215)', () => {
  it('lead de outro tenant (updateMany count 0): não grava Note na timeline alheia', async () => {
      id: 'pa-cad-1',
      payload: { leadId: 'lead-de-outro-tenant', cadenceType: 'outbound' },
    expect(result).toEqual({ sent: false, reason: 'lead_not_in_tenant' });
  it('lead do próprio tenant: inicia cadência e grava Note', async () => {
      id: 'pa-cad-2',
      payload: { leadId: 'lead-1', cadenceType: 'outbound' },
    expect(result).toEqual({ sent: true });
    expect(m.noteCreate).toHaveBeenCalledTimes(1);
});
