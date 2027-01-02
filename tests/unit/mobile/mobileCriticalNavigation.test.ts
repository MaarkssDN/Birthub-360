import { describe, expect, it } from 'vitest';
import {
  adaptInboxPayload,
  adaptPipelinePayload,
  adaptTasksPayload,
} from '../../../src/mobile/navigation/adapters.js';
import {
  MOBILE_CRITICAL_TABS,
  MOBILE_MIN_TOUCH_TARGET_PX,
  resolveMobileCriticalTab,
} from '../../../src/mobile/navigation/criticalTabs.js';

describe('N81 fiação mobile — abas/rotas (31 Noa)', () => {
  it('três abas apontam para as telas compactas da Alana e rotas reais da Navi', () => {
    expect(MOBILE_CRITICAL_TABS.map((tab) => [tab.id, tab.screenComponent, tab.apiPath])).toEqual([
      ['pipeline', 'PipelineCompact', '/api/leads'],
      ['tarefas', 'TasksCompact', '/api/activities'],
      ['inbox', 'InboxCompact', '/api/whatsapp/conversations'],
    ]);
    for (const tab of MOBILE_CRITICAL_TABS) {
      expect(tab.apiPath).not.toContain('/api/crm360');
      expect(tab.minTouchTargetPx).toBeGreaterThanOrEqual(44);
      expect(tab.routePath).toBe(`/app/${tab.routeSegment}`);
    }
    expect(MOBILE_MIN_TOUCH_TARGET_PX).toBe(44);
  });

  it('resolve aba ativa por pathname, com barra final e sub-rota; resto é null', () => {
    expect(resolveMobileCriticalTab('/app/mobile/pipeline')).toBe('pipeline');
    expect(resolveMobileCriticalTab('/app/mobile/tarefas/')).toBe('tarefas');
    expect(resolveMobileCriticalTab('/app/mobile/inbox/contato-1')).toBe('inbox');
    expect(resolveMobileCriticalTab('/app/crm')).toBeNull();
    expect(resolveMobileCriticalTab('/app/mobile')).toBeNull();
    expect(resolveMobileCriticalTab('')).toBeNull();
  });
});

describe('N81 adaptadores payload real → telas compactas', () => {
  it('pipeline: envelope paginado, valor ausente continua null, etapa do status', () => {
    const deals = adaptPipelinePayload({
      data: [
        {
          id: 'lead-1',
          title: 'Expansão',
          status: 'Proposta Enviada',
          amount: 12000,
          company: { tradeName: 'Empresa A' },
          lastInteraction: '2027-01-01T10:00:00.000Z',
        },
        { id: 'lead-2', title: null, status: 'Lead Recebido', amount: null, company: null },
        { title: 'sem id — descartado', status: 'Lead Recebido' },
      ],
      meta: { total: 3, page: 1, limit: 50, totalPages: 1 },
    });
    expect(deals).toHaveLength(2);
    expect(deals[0]).toMatchObject({
      id: 'lead-1',
      stageId: 'Proposta Enviada',
      stageLabel: 'Proposta Enviada',
      valueBrl: 12000,
      company: 'Empresa A',
    });
    expect(deals[1]?.valueBrl).toBeNull();
    expect(deals[1]?.title).toBe('Negócio sem título');
    expect(deals[1]?.lastInteractionAt).toBeNull();
  });

  it('tarefas: concluída/cancelada marcadas done; data+hora combinadas', () => {
    const tasks = adaptTasksPayload({
      data: [
        {
          id: 'act-1',
          type: 'Ligação',
          observations: 'Ligar para decisor',
          date: '2027-01-03',
          time: '09:30',
          status: 'Pendente',
          lead: { title: 'Negócio X' },
        },
        { id: 'act-2', type: 'E-mail', date: '2027-01-02', status: 'Concluída' },
        { id: 'act-3', type: 'Visita', date: null, status: 'Cancelada' },
      ],
    });
    expect(tasks[0]).toMatchObject({ dueAt: '2027-01-03T09:30', done: false, leadName: 'Negócio X' });
    expect(tasks[1]?.done).toBe(true);
    expect(tasks[2]?.done).toBe(true);
    expect(tasks[2]?.dueAt).toBeNull();
  });

  it('inbox: sem badge inventado; espera só em inbound; nome ausente é explícito', () => {
    const threads = adaptInboxPayload([
      {
        phoneE164: '+5500000000000',
        contactId: 'contact-1',
        contactName: 'Contato A',
        lastMessageBody: 'Pode me ligar?',
        lastMessageDirection: 'inbound',
        lastMessageAt: '2027-01-02T12:00:00.000Z',
      },
      {
        phoneE164: '+5500000000001',
        contactId: null,
        contactName: null,
        lastMessageBody: 'Proposta enviada',
        lastMessageDirection: 'outbound',
        lastMessageAt: '2027-01-02T12:00:00.000Z',
      },
    ]);
    expect(threads[0]?.unreadCount).toBeNull();
    expect(threads[0]?.waitingSince).toBe(Date.parse('2027-01-02T12:00:00.000Z'));
    expect(threads[1]?.contactName).toBe('Contato sem nome');
    expect(threads[1]?.waitingSince).toBeNull();
  });

  it('payload fora do formato lança erro explícito, nunca lista vazia fabricada', () => {
    expect(() => adaptPipelinePayload({ inesperado: true })).toThrow(/pipeline/);
    expect(() => adaptTasksPayload(null)).toThrow(/tarefas/);
    expect(() => adaptInboxPayload('erro')).toThrow(/caixa de entrada/);
    expect(adaptPipelinePayload({ data: [] })).toEqual([]);
  });
});
