import { DynamicStructuredTool } from '@langchain/core/tools';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AiToolRegistry } from '../../../../lib/ai/tools/executor.js';
import { getTenantId } from '../../../../lib/async-context.js';
import type { ToolExecutionContext } from '../../../../lib/voice-runtime/ToolEngine.js';
import { getAllUniversalTools } from '../capabilityToolRegistry.js';
import {
  adaptCatalogTool,
  CATALOG_TOOL_POLICIES,
  deriveToolContextFromSession,
  registerGatewayCatalogTools,
  resolveCatalogPolicy,
} from '../catalogAutonomy.js';

function ctx(overrides: Partial<ToolExecutionContext> = {}): ToolExecutionContext {
  return {
    tenantId: 'org-1',
    allowedTools: [],
    grantedPermissions: [
      'tools:read:crm',
      'tools:read:pipeline',
      'tools:read:agenda',
      'tools:read:metrics',
      'tools:write:internal',
      'tools:draft',
      'tools:approval-required',
    ],
    ...overrides,
  };
}

function fakeTool(name: string, func = vi.fn(async () => 'ok')) {
  return new DynamicStructuredTool({
    name,
    description: `tool ${name}`,
    schema: z.object({
      action: z.string().optional(),
      organizationId: z.string().optional(),
      leadId: z.string().optional(),
    }),
    func,
  });
}

describe('Matriz de autonomia Ada 72 — classificação do catálogo', () => {
  it('toda tool do catálogo real está classificada (nenhuma fora do mapa)', () => {
    const catalogNames = getAllUniversalTools()
      .map((t) => t.name)
      .sort();
    expect(Object.keys(CATALOG_TOOL_POLICIES).sort()).toEqual(catalogNames);
    expect(catalogNames.length).toBe(29);
  });

  it('leitura automática, rascunho, aprovação e bloqueio conforme a matriz', () => {
    expect(resolveCatalogPolicy('search_leads', {}).autonomy).toBe('automatic');
    expect(resolveCatalogPolicy('pipeline_management', {}).autonomy).toBe('automatic');
    expect(resolveCatalogPolicy('forecast', {}).autonomy).toBe('automatic');
    expect(resolveCatalogPolicy('generate_proposal', {}).autonomy).toBe('draft_only');
    expect(resolveCatalogPolicy('generate_cold_email_copy', {}).autonomy).toBe('draft_only');
    expect(resolveCatalogPolicy('update_lead_qualification', {})).toMatchObject({
      autonomy: 'approval_required',
      execution: 'propose_only',
    });
    expect(
      resolveCatalogPolicy('universal_messaging_hub', { action: 'read_messages' }).autonomy,
    ).toBe('automatic');
    expect(
      resolveCatalogPolicy('universal_messaging_hub', { action: 'send_or_propose_message' }),
    ).toMatchObject({ autonomy: 'approval_required', execution: 'blocked_until_approval' });
    expect(
      resolveCatalogPolicy('universal_meetings_hub', { action: 'list_upcoming' }).autonomy,
    ).toBe('automatic');
    expect(
      resolveCatalogPolicy('universal_meetings_hub', { action: 'schedule_meeting' }).autonomy,
    ).toBe('approval_required');
    expect(resolveCatalogPolicy('multi_crm_sync', { action: 'delete' }).autonomy).toBe('blocked');
    expect(resolveCatalogPolicy('ferramenta_financeira_inexistente', {}).autonomy).toBe('blocked');
    expect(
      resolveCatalogPolicy('universal_messaging_hub', { action: 'acao_inventada' }).autonomy,
    ).toBe('blocked');
  });
});

describe('Adaptador do catálogo para o gateway', () => {
  it('organização vem do servidor: organizationId do modelo é descartado', async () => {
    const seen: Array<{ orgArg?: string; tenantCtx?: string }> = [];
    const tool = fakeTool(
      'search_leads',
      vi.fn(async (args: { organizationId?: string }) => {
        seen.push({ orgArg: args.organizationId, tenantCtx: getTenantId() });
        return 'ok';
      }),
    );
    const adapted = adaptCatalogTool(tool);
    // organizationId não é anunciado ao modelo
    expect(
      (adapted.parameters.properties as Record<string, unknown>).organizationId,
    ).toBeUndefined();
    await adapted.execute({ organizationId: 'org-de-outro-tenant' }, ctx());
    expect(seen).toEqual([{ orgArg: 'org-1', tenantCtx: 'org-1' }]);
  });

  it('RBAC: sem a permissão da ação, não executa', async () => {
    const func = vi.fn(async () => 'ok');
    const adapted = adaptCatalogTool(fakeTool('search_leads', func));
    await expect(adapted.execute({}, ctx({ grantedPermissions: [] }))).rejects.toThrow(
      /tools:read:crm/,
    );
    expect(func).not.toHaveBeenCalled();
  });

  it('aprovação humana: envio não executa e devolve approval_required', async () => {
    const func = vi.fn(async () => 'enviado');
    const adapted = adaptCatalogTool(fakeTool('universal_messaging_hub', func));
    const out = await adapted.execute(
      { action: 'send_or_propose_message', leadId: 'lead-1' },
      ctx(),
    );
    expect(func).not.toHaveBeenCalled();
    expect(out).toMatchObject({ status: 'approval_required', tool: 'universal_messaging_hub' });
  });

  it('bloqueada: delete em multi_crm_sync não executa', async () => {
    const func = vi.fn(async () => 'apagado');
    const adapted = adaptCatalogTool(fakeTool('multi_crm_sync', func));
    const out = await adapted.execute({ action: 'delete' }, ctx());
    expect(func).not.toHaveBeenCalled();
    expect(out).toMatchObject({ status: 'blocked' });
  });

  it('idempotência: mesma escrita repetida não reexecuta', async () => {
    const func = vi.fn(async () => ({ pendingActionId: 'p1' }));
    const adapted = adaptCatalogTool(fakeTool('update_lead_qualification', func));
    const first = await adapted.execute({ leadId: 'lead-9' }, ctx());
    const second = await adapted.execute({ leadId: 'lead-9' }, ctx());
    expect(func).toHaveBeenCalledOnce();
    expect(second).toEqual(first);
  });

  it('registra o catálogo inteiro no registry e lista só o permitido', async () => {
    const registry = new AiToolRegistry();
    const names = registerGatewayCatalogTools(registry);
    expect(names.length).toBe(29);
    // idempotente
    expect(registerGatewayCatalogTools(registry)).toEqual(names);
    const listed = await registry.listToolsForModel(
      ctx({
        allowedTools: ['search_leads', 'forecast', 'generate_proposal'],
        grantedPermissions: ['tools:read:crm', 'tools:read:metrics'],
      }),
    );
    // generate_proposal exige tools:draft — não anunciada sem a permissão
    expect(listed.map((t) => t.name).sort()).toEqual(['forecast', 'search_leads']);
  });
});

describe('deriveToolContextFromSession (bootstrap + RBAC no servidor)', () => {
  it('VISUALIZADOR só recebe tools de leitura automática', () => {
    const ctx = deriveToolContextFromSession({ organizationId: 'org-1', role: 'VISUALIZADOR' });
    expect(ctx.tenantId).toBe('org-1');
    expect(ctx.allowedTools).toContain('search_leads');
    expect(ctx.allowedTools).toContain('forecast');
    expect(ctx.allowedTools).not.toContain('generate_proposal');
    expect(ctx.allowedTools).not.toContain('cadence');
    // multi-ação com leitura na base é anunciada; create_* segue barrado por ação sem write:internal
    expect(ctx.allowedTools).toContain('universal_tasks_and_notes');
    expect(ctx.grantedPermissions).not.toContain('tools:draft');
  });

  it('SDR/CLOSER/GESTOR/ADMIN podem rascunhar, escrever interno e propor aprovação', () => {
    for (const role of ['SDR', 'CLOSER', 'GESTOR', 'ADMIN']) {
      const ctx = deriveToolContextFromSession({ organizationId: 'org-1', role });
      expect(ctx.allowedTools).toContain('generate_proposal');
      expect(ctx.allowedTools).toContain('universal_tasks_and_notes');
      expect(ctx.allowedTools).toContain('cadence');
      expect(ctx.allowedTools).toHaveLength(29);
    }
  });

  it('papel desconhecido ou sem organização nasce vazio (fail-closed)', () => {
    expect(deriveToolContextFromSession({ organizationId: 'org-1', role: 'UNVERIFIED' })).toEqual({
      tenantId: 'org-1',
      allowedTools: [],
      grantedPermissions: [],
    });
    expect(deriveToolContextFromSession({ role: 'ADMIN' }).allowedTools).toEqual([]);
    expect(deriveToolContextFromSession({}).allowedTools).toEqual([]);
  });
});

describe('Sonar908 — caminhos de falha do adaptador', () => {
  it('tool desconhecida e ação não mapeada resolvem blocked', () => {
    expect(resolveCatalogPolicy('tool_inexistente', {}).autonomy).toBe('blocked');
    expect(resolveCatalogPolicy('multi_crm_sync', { action: 'acao_inventada' }).autonomy).toBe(
      'blocked',
    );
    expect(resolveCatalogPolicy('multi_crm_sync', {}).autonomy).toBe('blocked');
  });

  it('sem organização no contexto não executa', async () => {
    const func = vi.fn(async () => 'ok');
    const adapted = adaptCatalogTool(fakeTool('search_leads', func));
    await expect(adapted.execute({}, ctx({ tenantId: '  ' }))).rejects.toThrow(
      /organization context/,
    );
    expect(func).not.toHaveBeenCalled();
  });

  it('rate limit por organização+tool bloqueia após o teto da autonomia', async () => {
    const func = vi.fn(async () => 'ok');
    const adapted = adaptCatalogTool(fakeTool('search_leads', func));
    const c = ctx({ tenantId: 'org-rate-sonar908' });
    for (let i = 0; i < 60; i++) await adapted.execute({}, c);
    await expect(adapted.execute({}, c)).rejects.toThrow(/rate limit exceeded/);
    expect(func).toHaveBeenCalledTimes(60);
  });
});
