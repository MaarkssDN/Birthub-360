import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PLAYBOOKS-40: os playbooks do ecossistema eram a fronteira que
 * faltava — id do playbook copiado (fullwidth/invisível) caía em 404
 * falso, tenant/usuário/lead na variante rodavam em contexto fantasma,
 * segmento/local só-invisível (truthy) vencia o padrão e evento inbound
 * com plataforma/tipo na variante caía na cadeia errada (WhatsApp virava
 * sequência de e-mail, Zoom virava Google Meet) ou criava tarefa/alerta
 * quebrado com assunto/conteúdo só-invisível. Id/plataforma/tipo casam o
 * domínio na forma limpa; assunto é rótulo; conteúdo/transcrição são texto
 * livre (grafia preservada, só invisível sai); obrigatório só-invisível é
 * erro visível sem disparar ferramenta.
 */
const contextMock = vi.fn();
vi.mock('../../../../lib/context.js', () => ({
  runWithContext: (ctx: unknown, fn: () => unknown) => {
    contextMock(ctx);
    return fn();
  },
}));

const toolInvoke = vi.fn(async () => JSON.stringify({ ok: true }));
function mockTool(name: string) {
  return { name, invoke: (input: unknown) => toolInvoke(name, input) };
}
vi.mock('../../tools/advancedCommercialTools.js', () => ({
  churnAnalysisTool: mockTool('analyze_churn_risk'),
  proposalTool: mockTool('proposal'),
}));
vi.mock('../../tools/commercialTools.js', () => ({
  forecastTool: mockTool('generate_sales_forecast'),
  pipelineManagementTool: mockTool('manage_pipeline'),
}));
vi.mock('../../tools/companyDiscoveryTool.js', () => ({
  companyDiscoveryTool: mockTool('company_discovery'),
}));
vi.mock('../../tools/integrationTools.js', () => ({
  multiCrmSyncTool: mockTool('sync_external_crm'),
}));
vi.mock('../../tools/promoteAndEnrichTool.js', () => ({
  promoteAndEnrichTool: mockTool('promote_and_enrich_lead'),
}));
vi.mock('../../tools/scriptAndPromptTool.js', () => ({
  scriptAndPromptTool: mockTool('script_and_prompt_factory'),
}));
vi.mock('../../tools/universalEmailTool.js', () => ({
  universalEmailTool: mockTool('universal_email_intelligence'),
}));
vi.mock('../../tools/universalMeetingsTool.js', () => ({
  universalMeetingsTool: mockTool('universal_meetings_hub'),
}));
vi.mock('../../tools/universalNotificationsTool.js', () => ({
  universalNotificationsTool: mockTool('universal_notifications_dispatcher'),
}));
vi.mock('../../tools/universalOfficeDocsTool.js', () => ({
  universalOfficeDocsTool: mockTool('universal_office_suite'),
}));
vi.mock('../../tools/universalTasksAndNotesTool.js', () => ({
  universalTasksAndNotesTool: mockTool('universal_tasks_and_notes'),
}));

import { ingestEcosystemEvent, runEcosystemPlaybook } from '../ecosystemPlaybooks.service.js';

beforeEach(() => {
  contextMock.mockReset();
  toolInvoke.mockClear();
});

describe('ecosystemPlaybooks cópia invisível/fullwidth (FIX-PLAYBOOKS-40)', () => {
  it('id do playbook copiado casa o domínio e tenant/lead rodam na forma limpa', async () => {
    const report = await runEcosystemPlaybook(
      'ｏｒｇ-１\ufeff',
      'ｕｓｅｒ-１\u200b',
      'ｉｎｂｏｕｎｄ＿ｅｍａｉｌ＿ｒａｄａｒ\u200b' as never,
      { leadId: 'ｌｅａｄ-１\u200b' },
    );

    expect(report.playbookId).toBe('inbound_email_radar');
    expect(contextMock).toHaveBeenCalledWith({ organizationId: 'org-1', userId: 'user-1' });
    expect(toolInvoke).toHaveBeenCalledWith(
      'universal_email_intelligence',
      expect.objectContaining({ leadId: 'lead-1' }),
    );
  });

  it('segmento/local só-invisível caem no padrão e variante casa a forma limpa', async () => {
    await runEcosystemPlaybook('org-1', 'user-1', 'b2b_discovery_to_cadence', {
      segment: '\u200b\ufeff',
      location: 'Ｃａｍｐｉｎａｓ， ＳＰ\u200b',
    });

    expect(toolInvoke).toHaveBeenCalledWith(
      'company_discovery',
      expect.objectContaining({ segment: 'Logística e Indústria', location: 'Campinas, SP' }),
    );
  });

  it('evento WhatsApp na variante dispara script de WhatsApp com identidade limpa', async () => {
    const report = await ingestEcosystemEvent('ｏｒｇ-１', 'user-1', {
      sourcePlatform: 'ｗｈａｔｓａｐｐ\u200b' as never,
      eventType: 'ｉｎｂｏｕｎｄ＿ｍｅｓｓａｇｅ' as never,
      sender: 'Ｍａｒｉａ\u200b Silva',
      subjectOrTitle: 'Ｐｒｅçｏ\u200b alto',
      content: 'Achei caro\u200b demais',
      leadId: 'ｌｅａｄ-１',
    });

    expect(report.sourcePlatform).toBe('whatsapp');
    expect(report.eventType).toBe('inbound_message');
    expect(toolInvoke).toHaveBeenCalledWith(
      'script_and_prompt_factory',
      expect.objectContaining({ artifactType: 'whatsapp_script', leadId: 'lead-1' }),
    );
    expect(toolInvoke).toHaveBeenCalledWith(
      'universal_tasks_and_notes',
      expect.objectContaining({ title: '[WHATSAPP] Responder: Preço alto' }),
    );
  });

  it('assunto/conteúdo só-invisível é erro visível sem disparar ferramenta', async () => {
    await expect(
      ingestEcosystemEvent('org-1', 'user-1', {
        sourcePlatform: 'zoom',
        eventType: 'meeting_completed',
        subjectOrTitle: '\u200b\ufeff',
        content: 'Transcrição real da reunião',
      }),
    ).rejects.toThrow();
    expect(toolInvoke).not.toHaveBeenCalled();
  });
});
