import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Plano Diário — mutações (`completeDailyPlanItem`/`addDailyPlanItemNote`) e leitura de
 * comentários (`fetchDailyPlanItemNotes`). Cobre os furos apontados pelo Agente 06 (Gael,
 * handoffs `.agents/handoffs/onda-4/06-para-50-dailyplan-*.md`):
 *  - IDOR intra-tenant: `_userId` ignorado → qualquer autenticado completava/comentava item de
 *    outro usuário do mesmo org (Activity local sem filtro de `owner`; IDs Bitrix sequenciais
 *    sem checagem de RESPONSIBLE_ID/ASSIGNED_BY_ID/CREATED_BY).
 *  - `itemType` fora do enum caía no default e retornava `success:true` sem efeito.
 *  - Prefixo do `itemId` não era amarrado ao `itemType` (`BITRIX_TASK` + `bitrix_act_7`).
 *  - Comentários no Bitrix duplicavam a cada retry/clique (sem dedupe).
 *  - `entityType`/`entityId` livres permitiam ler/escrever timeline de qualquer entidade CRM.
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

const prismaMock = {
  user: { findUnique: vi.fn() },
  activity: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  lead: { findFirst: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../../../../../../src/lib/prisma.js', () => ({ prisma: prismaMock }));

vi.mock('../../../../../../src/lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import {
  addDailyPlanItemNote,
  completeDailyPlanItem,
} from '../../../../../../src/features/integrations/bitrix/service/dailyPlan.service';
import { fetchDailyPlanItemNotes } from '../../../../../../src/features/integrations/bitrix/service/dailyPlanNotes.service';

const ORG_ID = 'org-1';
const CONNECTION = { id: 'conn-1' };
const WEBHOOK = 'https://portal.bitrix24.com.br/rest/1/token/';

const USER_A = { id: 'user-a', email: 'ana@birthhub360.com.br', role: 'SDR' };
const USER_B = { id: 'user-b', email: 'bruno@birthhub360.com.br', role: 'SDR' };
const USER_ADMIN = { id: 'admin-1', email: 'admin@birthhub360.com.br', role: 'ADMIN' };

/** Bitrix user id resolvido para USER_A (dono dos itens "dele"). USER_B resolve para '20'. */
function mockBitrixUsers() {
  getBitrixUsers.mockResolvedValue([
    { id: '10', name: 'Ana Souza', email: 'ana@birthhub360.com.br' },
    { id: '20', name: 'Bruno Reis', email: 'bruno@birthhub360.com.br' },
  ]);
  resolveOwnBitrixUserId.mockImplementation(
    (_users: unknown, email: string) => (email === USER_A.email ? '10' : '20'),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listBitrixConnections.mockResolvedValue([CONNECTION]);
  getConnectionWebhookUrl.mockResolvedValue(WEBHOOK);
  mockBitrixUsers();
  prismaMock.user.findUnique.mockResolvedValue({ name: 'Ana Souza', bitrixUserId: null });
});

// ─── Validação de contrato (itemType/itemId) ─────────────────────────────────────────────

describe('completeDailyPlanItem — validação de itemType/itemId', () => {
  it('rejeita itemType fora do enum com 400 (antes retornava success:true sem efeito)', async () => {
    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'HACK' as never, 'bitrix_task_1'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(callBitrix).not.toHaveBeenCalled();
  });

  it('rejeita prefixo de itemId incompatível com o itemType (400)', async () => {
    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_TASK', 'bitrix_act_7'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(callBitrix).not.toHaveBeenCalled();
  });

  it('rejeita itemId sem o prefixo esperado', async () => {
    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_LEAD', '77'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(callBitrix).not.toHaveBeenCalled();
  });
});

// ─── LOCAL_ACTIVITY ─────────────────────────────────────────────────────────────────────

describe('completeDailyPlanItem — LOCAL_ACTIVITY ownership', () => {
  it('dono conclui a própria atividade local', async () => {
    prismaMock.activity.findFirst.mockResolvedValue({
      id: 'act-1',
      organizationId: ORG_ID,
      owner: USER_A.id,
    });
    prismaMock.activity.update.mockResolvedValue({});

    const result = await completeDailyPlanItem(ORG_ID, USER_A, 'LOCAL_ACTIVITY', 'local_act-1');

    expect(result.success).toBe(true);
    expect(prismaMock.activity.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'act-1', organizationId: ORG_ID }),
        data: { status: 'Concluida' },
      }),
    );
  });

  it('NÃO conclui atividade de outro usuário do mesmo org — 403 sem efeito', async () => {
    prismaMock.activity.findFirst.mockResolvedValue({
      id: 'act-9',
      organizationId: ORG_ID,
      owner: USER_B.id,
    });

    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'LOCAL_ACTIVITY', 'local_act-9'),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(prismaMock.activity.update).not.toHaveBeenCalled();
  });

  it('retorna 404 quando a atividade não existe na organização (sem vazar cross-tenant)', async () => {
    prismaMock.activity.findFirst.mockResolvedValue(null);

    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'LOCAL_ACTIVITY', 'local_act-x'),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.activity.update).not.toHaveBeenCalled();
  });

  it('ADMIN/GESTOR pode concluir atividade de outro usuário (mesma regra do hub-tasks)', async () => {
    prismaMock.activity.findFirst.mockResolvedValue({
      id: 'act-9',
      organizationId: ORG_ID,
      owner: USER_B.id,
    });
    prismaMock.activity.update.mockResolvedValue({});

    const result = await completeDailyPlanItem(ORG_ID, USER_ADMIN, 'LOCAL_ACTIVITY', 'local_act-9');

    expect(result.success).toBe(true);
    expect(prismaMock.activity.update).toHaveBeenCalled();
  });
});

// ─── BITRIX_TASK ─────────────────────────────────────────────────────────────────────────

function mockTaskGet(task: Record<string, unknown> | null) {
  callBitrix.mockImplementation((_url: string, method: string) => {
    if (method === 'tasks.task.get') {
      return Promise.resolve(task ? { result: { task } } : { result: {} });
    }
    return Promise.resolve({ result: {} });
  });
}

describe('completeDailyPlanItem — BITRIX_TASK ownership', () => {
  it('conclui tarefa da qual sou RESPONSIBLE_ID', async () => {
    mockTaskGet({ ID: 5, CREATED_BY: 20, RESPONSIBLE_ID: 10, STATUS: '2' });

    const result = await completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_TASK', 'bitrix_task_5');

    expect(result.success).toBe(true);
    expect(callBitrix).toHaveBeenCalledWith(WEBHOOK, 'tasks.task.complete', { taskId: '5' });
  });

  it('nega (403) tarefa de outro usuário — nem criador nem responsável sou eu', async () => {
    mockTaskGet({ ID: 777, CREATED_BY: 20, RESPONSIBLE_ID: 20, STATUS: '2' });

    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_TASK', 'bitrix_task_777'),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'tasks.task.complete',
      expect.anything(),
    );
  });

  it('ADMIN/GESTOR conclui tarefa de terceiro sem vínculo Bitrix próprio', async () => {
    resolveOwnBitrixUserId.mockReturnValue(null); // gestor sem mapa — não deve nem resolver
    mockTaskGet({ ID: 777, CREATED_BY: 20, RESPONSIBLE_ID: 30, STATUS: '2' });

    const result = await completeDailyPlanItem(ORG_ID, USER_ADMIN, 'BITRIX_TASK', 'bitrix_task_777');

    expect(result.success).toBe(true);
    expect(callBitrix).toHaveBeenCalledWith(WEBHOOK, 'tasks.task.complete', { taskId: '777' });
    expect(resolveOwnBitrixUserId).not.toHaveBeenCalled();
  });

  it('retorna 404 quando a tarefa não existe no portal', async () => {
    mockTaskGet(null);

    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_TASK', 'bitrix_task_999999'),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'tasks.task.complete',
      expect.anything(),
    );
  });
});

// ─── BITRIX_ACTIVITY ─────────────────────────────────────────────────────────────────────

describe('completeDailyPlanItem — BITRIX_ACTIVITY ownership', () => {
  function mockActivityGet(activity: Record<string, unknown> | null) {
    callBitrix.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.activity.get') {
        return Promise.resolve(activity ? { result: activity } : { result: {} });
      }
      return Promise.resolve({ result: {} });
    });
  }

  it('conclui atividade CRM da qual sou RESPONSIBLE_ID', async () => {
    mockActivityGet({ ID: 8, RESPONSIBLE_ID: 10, OWNER_TYPE_ID: 1, OWNER_ID: 55 });

    const result = await completeDailyPlanItem(
      ORG_ID,
      USER_A,
      'BITRIX_ACTIVITY',
      'bitrix_act_8',
    );

    expect(result.success).toBe(true);
    expect(callBitrix).toHaveBeenCalledWith(WEBHOOK, 'crm.activity.update', {
      id: '8',
      fields: { COMPLETED: 'Y' },
    });
  });

  it('nega (403) atividade de outro responsável', async () => {
    mockActivityGet({ ID: 8, RESPONSIBLE_ID: 20, OWNER_TYPE_ID: 1, OWNER_ID: 55 });

    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_ACTIVITY', 'bitrix_act_8'),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'crm.activity.update',
      expect.anything(),
    );
  });

  it('retorna 404 quando a atividade não existe', async () => {
    mockActivityGet(null);

    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_ACTIVITY', 'bitrix_act_404'),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

// ─── BITRIX_LEAD + idempotência de comentários ───────────────────────────────────────────

describe('completeDailyPlanItem — BITRIX_LEAD ownership e idempotência', () => {
  function mockLeadGet(lead: Record<string, unknown> | null, timelineComments: unknown[] = []) {
    callBitrix.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.lead.get') {
        return Promise.resolve(lead ? { result: lead } : { result: {} });
      }
      if (method === 'crm.timeline.comment.list') {
        return Promise.resolve({ result: timelineComments });
      }
      return Promise.resolve({ result: {} });
    });
  }

  it('registra comentário de contato em lead do qual sou ASSIGNED_BY_ID', async () => {
    mockLeadGet({ ID: 42, ASSIGNED_BY_ID: 10 });

    const result = await completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_LEAD', 'bitrix_lead_42');

    expect(result.success).toBe(true);
    expect(callBitrix).toHaveBeenCalledWith(
      WEBHOOK,
      'crm.timeline.comment.add',
      expect.objectContaining({
        fields: expect.objectContaining({ ENTITY_TYPE: 'lead', ENTITY_ID: '42' }),
      }),
    );
  });

  it('nega (403) lead atribuído a outro usuário', async () => {
    mockLeadGet({ ID: 42, ASSIGNED_BY_ID: 20 });

    await expect(
      completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_LEAD', 'bitrix_lead_42'),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'crm.timeline.comment.add',
      expect.anything(),
    );
  });

  it('NÃO duplica o comentário fixo de "contato realizado" em retry (idempotência)', async () => {
    // Primeira chamada: timeline vazia → adiciona. Segunda: comentário idêntico já existe → não adiciona.
    mockLeadGet(
      { ID: 42, ASSIGNED_BY_ID: 10 },
      [{ COMMENT: 'Contato diário realizado via Central Birth Hub 360.' }],
    );

    const result = await completeDailyPlanItem(ORG_ID, USER_A, 'BITRIX_LEAD', 'bitrix_lead_42');

    expect(result.success).toBe(true);
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'crm.timeline.comment.add',
      expect.anything(),
    );
  });
});

// ─── addDailyPlanItemNote ────────────────────────────────────────────────────────────────

describe('addDailyPlanItemNote — ownership e entidade CRM', () => {
  it('rejeita itemType inválido com 400', async () => {
    await expect(
      addDailyPlanItemNote(ORG_ID, USER_A, 'HACK' as never, 'bitrix_task_1', 'obs'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(callBitrix).not.toHaveBeenCalled();
  });

  it('rejeita prefixo incompatível com itemType', async () => {
    await expect(
      addDailyPlanItemNote(ORG_ID, USER_A, 'BITRIX_TASK', 'bitrix_lead_9', 'obs'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(callBitrix).not.toHaveBeenCalled();
  });

  it('nota em tarefa alheia → 403, sem task.commentitem.add', async () => {
    callBitrix.mockImplementation((_url: string, method: string) => {
      if (method === 'tasks.task.get') {
        return Promise.resolve({
          result: { task: { ID: 5, CREATED_BY: 20, RESPONSIBLE_ID: 20 } },
        });
      }
      return Promise.resolve({ result: {} });
    });

    await expect(
      addDailyPlanItemNote(ORG_ID, USER_A, 'BITRIX_TASK', 'bitrix_task_5', 'liguei'),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'task.commentitem.add',
      expect.anything(),
    );
  });

  it('BITRIX_ACTIVITY sem entidade CRM vinculada → 400 (não aceita entityId livre do cliente)', async () => {
    callBitrix.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.activity.get') {
        return Promise.resolve({
          result: { ID: 8, RESPONSIBLE_ID: 10, OWNER_TYPE_ID: 0, OWNER_ID: 0 },
        });
      }
      return Promise.resolve({ result: {} });
    });

    await expect(
      addDailyPlanItemNote(ORG_ID, USER_A, 'BITRIX_ACTIVITY', 'bitrix_act_8', 'obs', 'lead', '999'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'crm.timeline.comment.add',
      expect.anything(),
    );
  });

  it('BITRIX_ACTIVITY posta o comentário na entidade CRM REAL vinculada (não na entityId do cliente)', async () => {
    callBitrix.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.activity.get') {
        return Promise.resolve({
          result: { ID: 8, RESPONSIBLE_ID: 10, OWNER_TYPE_ID: 2, OWNER_ID: 77 },
        });
      }
      if (method === 'crm.timeline.comment.list') return Promise.resolve({ result: [] });
      return Promise.resolve({ result: {} });
    });

    // Cliente tenta desviar para outro lead — deve ser ignorado/rejeitado; comentário vai para deal 77.
    await addDailyPlanItemNote(
      ORG_ID,
      USER_A,
      'BITRIX_ACTIVITY',
      'bitrix_act_8',
      'obs importante',
      'lead',
      '999',
    );

    expect(callBitrix).toHaveBeenCalledWith(
      WEBHOOK,
      'crm.timeline.comment.add',
      expect.objectContaining({
        fields: expect.objectContaining({ ENTITY_TYPE: 'deal', ENTITY_ID: '77' }),
      }),
    );
  });

  it('entityType fora do enum CRM → 400', async () => {
    await expect(
      addDailyPlanItemNote(
        ORG_ID,
        USER_A,
        'BITRIX_LEAD',
        'bitrix_lead_1',
        'obs',
        'invoice' as never,
        '1',
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('não duplica nota idêntica já existente na timeline (idempotência)', async () => {
    callBitrix.mockImplementation((_url: string, method: string) => {
      if (method === 'crm.lead.get') {
        return Promise.resolve({ result: { ID: 42, ASSIGNED_BY_ID: 10 } });
      }
      if (method === 'crm.timeline.comment.list') {
        return Promise.resolve({ result: [{ COMMENT: 'mesma nota' }] });
      }
      return Promise.resolve({ result: {} });
    });

    const result = await addDailyPlanItemNote(
      ORG_ID,
      USER_A,
      'BITRIX_LEAD',
      'bitrix_lead_42',
      'mesma nota',
    );

    expect(result.success).toBe(true);
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'crm.timeline.comment.add',
      expect.anything(),
    );
  });
});

// ─── fetchDailyPlanItemNotes (GET /daily-plan/notes) ──────────────────────────────────────

describe('fetchDailyPlanItemNotes — authz', () => {
  it('rejeita leitura de comentários de tarefa alheia (403)', async () => {
    callBitrix.mockImplementation((_url: string, method: string) => {
      if (method === 'tasks.task.get') {
        return Promise.resolve({
          result: { task: { ID: 5, CREATED_BY: 20, RESPONSIBLE_ID: 20 } },
        });
      }
      return Promise.resolve({ result: {} });
    });

    await expect(
      fetchDailyPlanItemNotes(ORG_ID, USER_A, 'BITRIX_TASK', 'bitrix_task_5'),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(callBitrix).not.toHaveBeenCalledWith(
      expect.any(String),
      'task.commentitem.getlist',
      expect.anything(),
    );
  });

  it('lê comentários da própria tarefa', async () => {
    callBitrix.mockImplementation((_url: string, method: string) => {
      if (method === 'tasks.task.get') {
        return Promise.resolve({
          result: { task: { ID: 5, CREATED_BY: 10, RESPONSIBLE_ID: 10 } },
        });
      }
      if (method === 'task.commentitem.getlist') {
        return Promise.resolve({
          result: [{ AUTHOR_NAME: 'Ana', POST_MESSAGE: 'ok', POST_DATE: '2026-11-20T10:00:00' }],
        });
      }
      return Promise.resolve({ result: {} });
    });

    const notes = await fetchDailyPlanItemNotes(ORG_ID, USER_A, 'BITRIX_TASK', 'bitrix_task_5');

    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('ok');
  });
});
