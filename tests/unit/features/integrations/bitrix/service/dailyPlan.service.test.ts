import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Regressão do IDOR intra-portal no Plano Diário (missão POS3-50-DAILYPLAN-IDOR, handoff
 * 50-para-00-hubtasks-authz da onda 3): `POST /api/bitrix/daily-plan/complete` e `/note`
 * mutavam itens do Bitrix24 sem verificar se o item pertence ao usuário autenticado —
 * `itemId` é enumerável (IDs sequenciais do Bitrix), então qualquer usuário da organização
 * completava/alterava tarefa, atividade ou lead de qualquer colega. Mesmo padrão já
 * corrigido em `hubTasks.service.ts` (toggleHubTask): CREATED_BY/RESPONSIBLE_ID/ASSIGNED_BY_ID
 * precisam bater com o bitrixUserId do usuário logado, salvo ADMIN/GESTOR.
 *
 * Os mocks são as fronteiras do serviço: `client.js` (HTTP Bitrix), `connections.js`,
 * `deals.js`/`userMapping.js` (resolução do usuário Bitrix) e `prisma.js` (camada local).
 */

const callBitrix = vi.fn();
const getConnectionWebhookUrl = vi.fn();
vi.mock('../../../../../../src/features/integrations/bitrix/service/client.js', () => ({
  callBitrix: (...args: unknown[]) => callBitrix(...args),
  getConnectionWebhookUrl: (...args: unknown[]) => getConnectionWebhookUrl(...args),
}));

const listBitrixConnections = vi.fn();
vi.mock('../../../../../../src/features/integrations/bitrix/service/connections.js', () => ({
  listBitrixConnections: (...args: unknown[]) => listBitrixConnections(...args),
}));

const getBitrixUsers = vi.fn();
vi.mock('../../../../../../src/features/integrations/bitrix/service/deals.js', () => ({
  getBitrixUsers: (...args: unknown[]) => getBitrixUsers(...args),
}));

const resolveOwnBitrixUserId = vi.fn();
vi.mock('../../../../../../src/features/integrations/bitrix/service/userMapping.js', () => ({
  resolveOwnBitrixUserId: (...args: unknown[]) => resolveOwnBitrixUserId(...args),
}));

vi.mock('../../../../../../src/features/integrations/bitrix/service/dailyPlanEnrichment.service.js', () => ({
  crmEntityFromTaskLink: vi.fn(() => null),
  crmEntityTypeFromOwnerTypeId: vi.fn(() => undefined),
  resolveCrmEnrichment: vi.fn(async () => new Map()),
}));

const userFindFirst = vi.fn();
const userFindUnique = vi.fn();
const activityFindFirst = vi.fn();
const activityFindUnique = vi.fn();
const activityUpdate = vi.fn();
const activityCreate = vi.fn();
const leadFindFirst = vi.fn();

vi.mock('../../../../../../src/lib/prisma.js', () => ({
  prisma: {
    user: {
      findFirst: (...args: unknown[]) => userFindFirst(...args),
      findUnique: (...args: unknown[]) => userFindUnique(...args),
    },
    activity: {
      findFirst: (...args: unknown[]) => activityFindFirst(...args),
      findUnique: (...args: unknown[]) => activityFindUnique(...args),
      update: (...args: unknown[]) => activityUpdate(...args),
      create: (...args: unknown[]) => activityCreate(...args),
    },
    lead: {
      findFirst: (...args: unknown[]) => leadFindFirst(...args),
    },
  },
}));

vi.mock('../../../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import {
  addDailyPlanItemNote,
  completeDailyPlanItem,
  createDailyPlanActivity,
} from '../../../../../../src/features/integrations/bitrix/service/dailyPlan.service';
import { fetchDailyPlanItemNotes } from '../../../../../../src/features/integrations/bitrix/service/dailyPlanNotes.service';

const ORG_ID = 'org-1';
const CONNECTION = { id: 'conn-1' };
const WEBHOOK = 'https://portal.bitrix24.com.br/rest/1/token/';

/** Usuário comum da Central — resolve para o usuário Bitrix ID '10' (ver mocks abaixo). */
const USER = { id: 'user-1', email: 'vendedor@birthhub360.com.br', role: 'SDR' };
const USER_ADMIN = { id: 'admin-1', email: 'admin@birthhub360.com.br', role: 'ADMIN' };
/** Usuário da MESMA organização cujo item pertence a outro responsável Bitrix ('20'). */
const OTHER_BITRIX_USER = '20';

beforeEach(() => {
  vi.clearAllMocks();
  listBitrixConnections.mockResolvedValue([CONNECTION]);
  getConnectionWebhookUrl.mockResolvedValue(WEBHOOK);
  getBitrixUsers.mockResolvedValue([
    { id: '10', name: 'Vendedor Um', email: USER.email },
    { id: '20', name: 'Colega Dois', email: 'colega@birthhub360.com.br' },
  ]);
  resolveOwnBitrixUserId.mockReturnValue('10');
  // Usuário autenticado existe na org e tem vínculo/name para resolver o Bitrix.
  userFindFirst.mockResolvedValue({ name: 'Vendedor Um', bitrixUserId: null });
  userFindUnique.mockResolvedValue({ name: 'Vendedor Um', bitrixUserId: null });
});

/** Mock genérico: `tasks.task.get`/`crm.activity.get`/`crm.lead.get` devolvem a entidade pedida;
 * demais métodos retornam envelope vazio de sucesso. */
function mockBitrixGet(entity: Record<string, unknown> | null) {
  callBitrix.mockImplementation((_url: string, method: string) => {
    if (method === 'tasks.task.get') {
      return Promise.resolve(entity ? { result: { task: entity } } : { result: {} });
    }
    if (method === 'crm.activity.get') {
      return Promise.resolve(entity ? { result: entity } : { result: null });
    }
    if (method === 'crm.lead.get') {
      return Promise.resolve(entity ? { result: entity } : { result: null });
    }
    return Promise.resolve({ result: {} });
  });
}

describe('completeDailyPlanItem — autorização (IDOR)', () => {
  it('LOCAL_ACTIVITY: usuário conclui a própria atividade local', async () => {
    activityFindFirst.mockResolvedValue({ id: 'act-1', owner: 'user-1' });
    activityUpdate.mockResolvedValue({});

    const result = await completeDailyPlanItem(ORG_ID, USER, 'LOCAL_ACTIVITY', 'local_act-1');

    expect(result.success).toBe(true);
    expect(activityUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'act-1' }, data: { status: 'Concluida' } }),
    );
  });

  it('LOCAL_ACTIVITY: nega (403) concluir atividade de OUTRO usuário da mesma organização', async () => {
    activityFindFirst.mockResolvedValue({ id: 'act-2', owner: 'user-2' });

    await expect(
      completeDailyPlanItem(ORG_ID, USER, 'LOCAL_ACTIVITY', 'local_act-2'),
    ).rejects.toThrow('permissão');
    expect(activityUpdate).not.toHaveBeenCalled();
  });

  it('LOCAL_ACTIVITY: 404 quando a atividade não existe na organização', async () => {
    activityFindFirst.mockResolvedValue(null);

    await expect(
      completeDailyPlanItem(ORG_ID, USER, 'LOCAL_ACTIVITY', 'local_inexistente'),
    ).rejects.toThrow('não encontrada');
    expect(activityUpdate).not.toHaveBeenCalled();
  });

  it('BITRIX_TASK: usuário conclui tarefa da qual é RESPONSIBLE_ID', async () => {
    mockBitrixGet({ ID: '501', CREATED_BY: OTHER_BITRIX_USER, RESPONSIBLE_ID: '10', STATUS: '2' });

    await completeDailyPlanItem(ORG_ID, USER, 'BITRIX_TASK', 'bitrix_task_501');

    expect(callBitrix).toHaveBeenCalledWith(WEBHOOK, 'tasks.task.complete', { taskId: '501' });
  });

  it('BITRIX_TASK: usuário conclui tarefa que ele mesmo criou', async () => {
    mockBitrixGet({ ID: '502', CREATED_BY: '10', RESPONSIBLE_ID: OTHER_BITRIX_USER, STATUS: '2' });

    await completeDailyPlanItem(ORG_ID, USER, 'BITRIX_TASK', 'bitrix_task_502');

    expect(callBitrix).toHaveBeenCalledWith(WEBHOOK, 'tasks.task.complete', { taskId: '502' });
  });

  it('BITRIX_TASK: nega (403) concluir tarefa de OUTRO usuário — IDOR reproduzido', async () => {
    mockBitrixGet({ ID: '777', CREATED_BY: OTHER_BITRIX_USER, RESPONSIBLE_ID: OTHER_BITRIX_USER });

    await expect(
      completeDailyPlanItem(ORG_ID, USER, 'BITRIX_TASK', 'bitrix_task_777'),
    ).rejects.toThrow('permissão');
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'tasks.task.complete',
      expect.anything(),
    );
  });

  it('BITRIX_TASK: 404 quando a tarefa não existe no portal da organização', async () => {
    mockBitrixGet(null);

    await expect(
      completeDailyPlanItem(ORG_ID, USER, 'BITRIX_TASK', 'bitrix_task_999999'),
    ).rejects.toThrow('não encontrada');
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'tasks.task.complete',
      expect.anything(),
    );
  });

  it('BITRIX_ACTIVITY: nega (403) concluir atividade CRM de outro responsável', async () => {
    mockBitrixGet({ ID: '88', RESPONSIBLE_ID: OTHER_BITRIX_USER, COMPLETED: 'N' });

    await expect(
      completeDailyPlanItem(ORG_ID, USER, 'BITRIX_ACTIVITY', 'bitrix_act_88'),
    ).rejects.toThrow('permissão');
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'crm.activity.update',
      expect.anything(),
    );
  });

  it('BITRIX_ACTIVITY: usuário conclui atividade da qual é RESPONSIBLE_ID', async () => {
    mockBitrixGet({ ID: '89', RESPONSIBLE_ID: '10', COMPLETED: 'N' });

    await completeDailyPlanItem(ORG_ID, USER, 'BITRIX_ACTIVITY', 'bitrix_act_89');

    expect(callBitrix).toHaveBeenCalledWith(WEBHOOK, 'crm.activity.update', {
      id: '89',
      fields: { COMPLETED: 'Y' },
    });
  });

  it('BITRIX_LEAD: nega (403) "concluir" lead atribuído a outro usuário', async () => {
    mockBitrixGet({ ID: '44', ASSIGNED_BY_ID: OTHER_BITRIX_USER });

    await expect(
      completeDailyPlanItem(ORG_ID, USER, 'BITRIX_LEAD', 'bitrix_lead_44'),
    ).rejects.toThrow('permissão');
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'crm.timeline.comment.add',
      expect.anything(),
    );
  });

  it('ADMIN/GESTOR pode concluir item de outro usuário do portal', async () => {
    mockBitrixGet({ ID: '777', CREATED_BY: OTHER_BITRIX_USER, RESPONSIBLE_ID: OTHER_BITRIX_USER });

    await completeDailyPlanItem(ORG_ID, USER_ADMIN, 'BITRIX_TASK', 'bitrix_task_777');

    expect(callBitrix).toHaveBeenCalledWith(WEBHOOK, 'tasks.task.complete', { taskId: '777' });
  });
});

describe('addDailyPlanItemNote — autorização (IDOR)', () => {
  it('nega (403) adicionar nota em tarefa de outro usuário', async () => {
    mockBitrixGet({ ID: '777', CREATED_BY: OTHER_BITRIX_USER, RESPONSIBLE_ID: OTHER_BITRIX_USER });

    await expect(
      addDailyPlanItemNote(ORG_ID, USER, 'BITRIX_TASK', 'bitrix_task_777', 'obs do colega'),
    ).rejects.toThrow('permissão');
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'task.commentitem.add',
      expect.anything(),
    );
  });

  it('adiciona nota em tarefa própria', async () => {
    mockBitrixGet({ ID: '501', CREATED_BY: '10', RESPONSIBLE_ID: OTHER_BITRIX_USER });

    await addDailyPlanItemNote(ORG_ID, USER, 'BITRIX_TASK', 'bitrix_task_501', 'minha obs');

    expect(callBitrix).toHaveBeenCalledWith(WEBHOOK, 'task.commentitem.add', {
      taskId: '501',
      fields: { POST_MESSAGE: 'minha obs' },
    });
  });

  it('LOCAL_ACTIVITY: nega (403) anotar atividade de outro usuário', async () => {
    activityFindUnique.mockResolvedValue({ id: 'act-9', owner: 'user-2', observations: null });

    await expect(
      addDailyPlanItemNote(ORG_ID, USER, 'LOCAL_ACTIVITY', 'local_act-9', 'obs'),
    ).rejects.toThrow('permissão');
    expect(activityUpdate).not.toHaveBeenCalled();
  });

  it('rejeita entityType arbitrário fora da allowlist do timeline CRM', async () => {
    mockBitrixGet({ ID: '89', RESPONSIBLE_ID: '10' });

    await expect(
      addDailyPlanItemNote(
        ORG_ID,
        USER,
        'BITRIX_ACTIVITY',
        'bitrix_act_89',
        'obs',
        'invoice',
        '123',
      ),
    ).rejects.toThrow();
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'crm.timeline.comment.add',
      expect.anything(),
    );
  });
});

describe('fetchDailyPlanItemNotes — autorização (IDOR de leitura)', () => {
  it('nega (403) ler comentários de tarefa de outro usuário', async () => {
    mockBitrixGet({ ID: '777', CREATED_BY: OTHER_BITRIX_USER, RESPONSIBLE_ID: OTHER_BITRIX_USER });

    await expect(
      fetchDailyPlanItemNotes(ORG_ID, USER, 'BITRIX_TASK', 'bitrix_task_777'),
    ).rejects.toThrow('permissão');
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'task.commentitem.getlist',
      expect.anything(),
    );
  });

  it('devolve comentários de tarefa própria', async () => {
    mockBitrixGet({ ID: '501', CREATED_BY: '10', RESPONSIBLE_ID: '10' });
    callBitrix.mockImplementation((_url: string, method: string) => {
      if (method === 'tasks.task.get') {
        return Promise.resolve({
          result: { task: { ID: '501', CREATED_BY: '10', RESPONSIBLE_ID: '10' } },
        });
      }
      if (method === 'task.commentitem.getlist') {
        return Promise.resolve({
          result: [{ AUTHOR_NAME: 'Vendedor', POST_MESSAGE: 'feito', POST_DATE: '2026-01-01' }],
        });
      }
      return Promise.resolve({ result: {} });
    });

    const notes = await fetchDailyPlanItemNotes(ORG_ID, USER, 'BITRIX_TASK', 'bitrix_task_501');

    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('feito');
  });
});

describe('createDailyPlanActivity — tenancy do leadId', () => {
  it('rejeita leadId de outra organização (não vaza dados do lead no plano)', async () => {
    leadFindFirst.mockResolvedValue(null);

    await expect(
      createDailyPlanActivity(ORG_ID, USER.id, USER.email, {
        title: 'Ligação',
        channel: 'CALL',
        leadId: 'lead-de-outra-org',
      }),
    ).rejects.toThrow('não encontrad');
    expect(activityCreate).not.toHaveBeenCalled();
  });
});
