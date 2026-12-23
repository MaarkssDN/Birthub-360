import { describe, expect, it } from 'vitest';
import {
  churnAnalysisTool,
  competitorAnalysisTool,
  crossSellTool,
  proposalTool,
} from '../advancedCommercialTools.js';
import { cadenceTool, forecastTool, pipelineManagementTool } from '../commercialTools.js';
import { companyDiscoveryTool, paidDiscoveryAuthorized } from '../companyDiscoveryTool.js';
import { multiCrmSyncTool, slackNotificationTool } from '../integrationTools.js';
import { leadEnrichmentTool } from '../leadEnrichmentTool.js';

/**
 * P0 tools/tenant (Ada MSG-0267 / Clara MSG-0283): o tenant NUNCA vem dos argumentos
 * da LLM. Schema exposto ao modelo sem organizationId/organizacaoId e, sem contexto
 * autenticado, a tool falha fechado sem consultar nem enviar nada.
 */
const TEN_TOOLS = [
  slackNotificationTool,
  multiCrmSyncTool,
  pipelineManagementTool,
  forecastTool,
  cadenceTool,
  proposalTool,
  competitorAnalysisTool,
  crossSellTool,
  churnAnalysisTool,
  leadEnrichmentTool,
];

describe('tools/tenant fail-closed', () => {
  it('nenhum schema das 10 tools expõe organizationId/organizacaoId ao modelo', () => {
    for (const t of TEN_TOOLS) {
      const shape = (t.schema as { shape?: Record<string, unknown> }).shape ?? {};
      expect(Object.keys(shape)).not.toContain('organizationId');
      expect(Object.keys(shape)).not.toContain('organizacaoId');
    }
  });

  it('sem contexto, slack/competitor/discovery falham fechado', async () => {
    const slack = await slackNotificationTool.invoke({ channel: '#x', message: 'oi' });
    expect(String(slack)).toContain('Contexto de organização ausente');

    const competitor = await competitorAnalysisTool.invoke({ segmento: 'saas' });
    expect(String(competitor)).toContain('Contexto de organização ausente');

    const discovery = await companyDiscoveryTool.invoke({ segmento: 'saas', localizacao: 'Brasil' });
    expect(String(discovery)).toContain('Contexto de organização ausente');
  });
});

describe('companyDiscoveryTool — custo fail-closed', () => {
  it('providers pagos desligados por padrão; só opt-in explícito do operador', () => {
    expect(paidDiscoveryAuthorized({})).toBe(false);
    expect(paidDiscoveryAuthorized({ AI_DISCOVERY_PAID_PROVIDERS: '1' })).toBe(false);
    expect(paidDiscoveryAuthorized({ AI_DISCOVERY_PAID_PROVIDERS: 'true' })).toBe(true);
  });
});
