import { createHash } from 'node:crypto';
import type { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import {
  type AiToolDefinition,
  type AiToolRegistry,
  aiToolRegistry,
} from '../../../lib/ai/tools/executor.js';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import type { ToolExecutionContext } from '../../../lib/voice-runtime/ToolEngine.js';
import { getAllUniversalTools } from './capabilityToolRegistry.js';

/**
 * Matriz de autonomia de Marcelo (2026-12-13) aplicada ao catálogo real de
 * ferramentas do enxame (`capabilityToolRegistry`, 29 tools).
 *
 * - `automatic`: leitura (leads/contatos/empresas, pipeline, agenda,
 *   métricas/relatórios) — executa direto, sempre escopada à organização.
 * - `automatic_audited`: tarefa/nota interna — executa com auditoria. Hoje
 *   `universal_tasks_and_notes` create_* ainda PROPÕE (DEM-20261211-011,
 *   mais restritivo que a matriz); ver `execution: 'propose_only'`.
 * - `draft_only`: proposta/mensagem/documento — só rascunho, nunca envio.
 * - `approval_required`: dado cadastral, estágio, e-mail/WhatsApp, ligação,
 *   agendamento externo — efeito só após aprovação humana. Quando a tool já
 *   só propõe (`propose_only`), invocar = registrar a proposta pendente;
 *   quando executaria o efeito (`blocked_until_approval`), o adaptador NÃO
 *   invoca a tool e devolve `approval_required` estruturado.
 * - `blocked`: financeiro, exclusão, permissão — nenhuma tool do catálogo
 *   atual cai aqui; tool desconhecida (fora do mapa) é bloqueada por padrão.
 *
 * Ressalvas G4 Silas (Fatia 1): R1 — mutação exige confirmação + permissão
 * por organização (esta matriz + RBAC abaixo); R2 — tokens de tool call já
 * entram no usage do gateway (rodadas somadas em chat-model.ts).
 */
export type ToolAutonomy =
  | 'automatic'
  | 'automatic_audited'
  | 'draft_only'
  | 'approval_required'
  | 'blocked';

export type ToolExecutionMode = 'direct' | 'propose_only' | 'blocked_until_approval';

export interface CatalogToolPolicy {
  autonomy: ToolAutonomy;
  execution: ToolExecutionMode;
  /** Permissão RBAC base exigida em `ctx.grantedPermissions` p/ anunciar. */
  permission: string;
  /** Autonomia por valor de `args.action`, quando a tool mistura ações. */
  actions?: Record<
    string,
    { autonomy: ToolAutonomy; execution: ToolExecutionMode; permission: string }
  >;
  /** Capacidade da matriz de Marcelo que esta tool atende. */
  capability: string;
}

const READ_CRM = 'tools:read:crm';
const READ_PIPELINE = 'tools:read:pipeline';
const READ_AGENDA = 'tools:read:agenda';
const READ_METRICS = 'tools:read:metrics';
const WRITE_INTERNAL = 'tools:write:internal';
const DRAFT = 'tools:draft';
const APPROVAL = 'tools:approval-required';

const read = (permission: string, capability: string): CatalogToolPolicy => ({
  autonomy: 'automatic',
  execution: 'direct',
  permission,
  capability,
});
const draft = (capability: string): CatalogToolPolicy => ({
  autonomy: 'draft_only',
  execution: 'direct',
  permission: DRAFT,
  capability,
});
const approvalPropose = (capability: string): CatalogToolPolicy => ({
  autonomy: 'approval_required',
  execution: 'propose_only',
  permission: APPROVAL,
  capability,
});
const approvalBlocked = (capability: string): CatalogToolPolicy => ({
  autonomy: 'approval_required',
  execution: 'blocked_until_approval',
  permission: APPROVAL,
  capability,
});

/** Classificação de TODAS as tools do catálogo; ausência aqui = bloqueada. */
export const CATALOG_TOOL_POLICIES: Record<string, CatalogToolPolicy> = {
  // Consultar leads, contatos e empresas — automática
  search_leads: read(READ_CRM, 'Consultar leads, contatos e empresas'),
  get_lead_context: read(READ_CRM, 'Consultar leads, contatos e empresas'),
  summarize_lead_history: read(READ_CRM, 'Consultar leads, contatos e empresas'),
  cnpj_lookup: read(READ_CRM, 'Consultar leads, contatos e empresas'),
  company_discovery: read(READ_CRM, 'Consultar leads, contatos e empresas'),
  market_research: read(READ_METRICS, 'Consultar métricas e relatórios'),
  // Consultar pipeline e oportunidades — automática
  pipeline_management: read(READ_PIPELINE, 'Consultar pipeline e oportunidades'),
  check_deal_health: read(READ_PIPELINE, 'Consultar pipeline e oportunidades'),
  inspect_contract_readiness: read(READ_PIPELINE, 'Consultar pipeline e oportunidades'),
  // Consultar métricas e relatórios — automática
  forecast: read(READ_METRICS, 'Consultar métricas e relatórios'),
  competitor_analysis: read(READ_METRICS, 'Consultar métricas e relatórios'),
  cross_sell_analysis: read(READ_METRICS, 'Consultar métricas e relatórios'),
  churn_analysis: read(READ_METRICS, 'Consultar métricas e relatórios'),
  search_playbook: read(READ_METRICS, 'Consultar métricas e relatórios'),
  get_objection_battlecard: read(READ_METRICS, 'Consultar métricas e relatórios'),
  universal_email_intelligence: read(READ_CRM, 'Consultar leads, contatos e empresas'),
  // Preparar propostas e mensagens — somente rascunho
  generate_proposal: draft('Preparar propostas e mensagens'),
  generate_cold_email_copy: draft('Preparar propostas e mensagens'),
  script_and_prompt_factory: draft('Preparar propostas e mensagens'),
  universal_office_suite: draft('Preparar propostas e mensagens'),
  // Aprovação humana — tool já só propõe (AIPendingAction)
  update_lead_qualification: approvalPropose('Alterar dados cadastrais'),
  cadence: approvalPropose('Enviar e-mails ou WhatsApp'),
  // Aprovação humana — tool executaria o efeito; adaptador não invoca
  promote_and_enrich_lead: approvalBlocked('Alterar dados cadastrais'),
  lead_enrichment: approvalBlocked('Alterar dados cadastrais'),
  universal_notifications_dispatcher: approvalBlocked('Enviar e-mails ou WhatsApp'),
  // Tools multi-ação: autonomia por ação
  universal_messaging_hub: {
    autonomy: 'automatic',
    execution: 'direct',
    permission: READ_CRM,
    capability: 'Consultar leads, contatos e empresas / Enviar e-mails ou WhatsApp',
    actions: {
      read_messages: { autonomy: 'automatic', execution: 'direct', permission: READ_CRM },
      send_or_propose_message: {
        autonomy: 'approval_required',
        execution: 'blocked_until_approval',
        permission: APPROVAL,
      },
    },
  },
  universal_meetings_hub: {
    autonomy: 'automatic',
    execution: 'direct',
    permission: READ_AGENDA,
    capability: 'Consultar agenda e disponibilidade / Confirmar agendamentos externos',
    actions: {
      get_booking_links: { autonomy: 'automatic', execution: 'direct', permission: READ_AGENDA },
      list_upcoming: { autonomy: 'automatic', execution: 'direct', permission: READ_AGENDA },
      synthesize_transcript: {
        autonomy: 'automatic_audited',
        execution: 'direct',
        permission: WRITE_INTERNAL,
      },
      schedule_meeting: {
        autonomy: 'approval_required',
        execution: 'blocked_until_approval',
        permission: APPROVAL,
      },
    },
  },
  universal_tasks_and_notes: {
    autonomy: 'automatic',
    execution: 'direct',
    permission: READ_CRM,
    capability: 'Criar tarefas internas / Adicionar notas internas',
    actions: {
      list_tasks: { autonomy: 'automatic', execution: 'direct', permission: READ_CRM },
      list_notes: { autonomy: 'automatic', execution: 'direct', permission: READ_CRM },
      list_platforms: { autonomy: 'automatic', execution: 'direct', permission: READ_CRM },
      // Matriz autoriza automática e auditada p/ interno, mas a tool atual
      // propõe p/ aprovação (DEM-011) e sincroniza externo: mantém o mais
      // restritivo até o executor separar interno×externo.
      create_task: {
        autonomy: 'approval_required',
        execution: 'propose_only',
        permission: WRITE_INTERNAL,
      },
      create_note: {
        autonomy: 'approval_required',
        execution: 'propose_only',
        permission: WRITE_INTERNAL,
      },
    },
  },
  multi_crm_sync: {
    autonomy: 'automatic',
    execution: 'direct',
    permission: READ_CRM,
    capability: 'Consultar leads, contatos e empresas / Alterar estágio de negociação',
    actions: {
      list_connections: { autonomy: 'automatic', execution: 'direct', permission: READ_CRM },
      create: {
        autonomy: 'approval_required',
        execution: 'blocked_until_approval',
        permission: APPROVAL,
      },
      update: {
        autonomy: 'approval_required',
        execution: 'blocked_until_approval',
        permission: APPROVAL,
      },
      // Excluir registros: bloqueada nesta fatia (matriz de Marcelo).
      delete: {
        autonomy: 'blocked',
        execution: 'blocked_until_approval',
        permission: APPROVAL,
      },
    },
  },
};

export interface ResolvedToolPolicy {
  autonomy: ToolAutonomy;
  execution: ToolExecutionMode;
  permission: string;
  capability: string;
}

/** Resolve a política da tool/ação; desconhecida ou ação não mapeada = blocked. */
export function resolveCatalogPolicy(
  toolName: string,
  args: Record<string, unknown>,
): ResolvedToolPolicy {
  const policy = CATALOG_TOOL_POLICIES[toolName];
  if (!policy) {
    return {
      autonomy: 'blocked',
      execution: 'blocked_until_approval',
      permission: APPROVAL,
      capability: 'Fora do catálogo classificado',
    };
  }
  if (policy.actions) {
    const action = typeof args.action === 'string' ? args.action : undefined;
    const actionPolicy = action ? policy.actions[action] : undefined;
    if (!actionPolicy) {
      return {
        autonomy: 'blocked',
        execution: 'blocked_until_approval',
        permission: APPROVAL,
        capability: policy.capability,
      };
    }
    return { ...actionPolicy, capability: policy.capability };
  }
  return {
    autonomy: policy.autonomy,
    execution: policy.execution,
    permission: policy.permission,
    capability: policy.capability,
  };
}

/** Limites de execução por organização+tool (janela de 1 min, em memória). */
const RATE_LIMITS: Record<ToolAutonomy, number> = {
  automatic: 60,
  automatic_audited: 20,
  draft_only: 20,
  approval_required: 20,
  blocked: 0,
};
const rateBuckets = new Map<string, { windowStart: number; count: number }>();

function assertRateLimit(tenantId: string, toolName: string, autonomy: ToolAutonomy): void {
  const limit = RATE_LIMITS[autonomy];
  const key = `${tenantId}:${toolName}`;
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.windowStart >= 60_000) {
    rateBuckets.set(key, { windowStart: now, count: 1 });
    return;
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    throw new Error(`Tool '${toolName}' rate limit exceeded for this organization`);
  }
}

/**
 * Idempotência de escrita/rascunho/proposta: mesma organização+tool+args
 * dentro de 30 min devolve o resultado anterior sem reexecutar (em memória;
 * propostas AIPendingAction já têm idempotência própria no banco).
 */
const IDEMPOTENCY_TTL_MS = 30 * 60 * 1000;
const idempotencyCache = new Map<string, { at: number; result: unknown }>();

function idempotencyKey(tenantId: string, toolName: string, args: Record<string, unknown>): string {
  const digest = createHash('sha256')
    .update(JSON.stringify(args, Object.keys(args).sort()))
    .digest('hex')
    .slice(0, 32);
  return `${tenantId}:${toolName}:${digest}`;
}

function auditToolExecution(event: {
  tenantId: string;
  tool: string;
  action?: string;
  autonomy: ToolAutonomy;
  outcome: 'executed' | 'proposed' | 'approval_required' | 'blocked' | 'duplicate';
}): void {
  // Auditoria sem payload: nunca args/result (PII) no log.
  logger.info({ ...event }, '[Ada72] tool catalog execution');
}

/** JSON Schema anunciado ao modelo, sem `organizationId` (vem do servidor). */
function advertisedParameters(tool: DynamicStructuredTool): Record<string, unknown> {
  try {
    const schema = z.toJSONSchema(tool.schema as z.ZodType) as Record<string, unknown>;
    const {
      organizationId: _org,
      tenantId: _tenant,
      ...properties
    } = (schema.properties as Record<string, unknown>) ?? {};
    const required = Array.isArray(schema.required)
      ? schema.required.filter((f) => f !== 'organizationId' && f !== 'tenantId')
      : schema.required;
    return { ...schema, properties, required };
  } catch {
    return { type: 'object', properties: {} };
  }
}

/**
 * Adapta uma tool do catálogo LangChain para a camada Ada (gateway):
 * schema zod validado, organização SEMPRE do contexto do servidor
 * (`ctx.tenantId` — argumento do modelo é descartado/sobreposto), RBAC por
 * permissão, autonomia da matriz, idempotência, auditoria e rate limit.
 */
export function adaptCatalogTool(tool: DynamicStructuredTool): AiToolDefinition {
  const policy = CATALOG_TOOL_POLICIES[tool.name];
  return {
    name: tool.name,
    description: tool.description,
    parameters: advertisedParameters(tool),
    argsSchema: tool.schema as z.ZodType,
    requiredPermission: policy?.permission ?? APPROVAL,
    execute: async (args, ctx: ToolExecutionContext) => {
      const resolved = resolveCatalogPolicy(tool.name, args);
      const action = typeof args.action === 'string' ? args.action : undefined;

      if (!ctx.tenantId?.trim()) {
        throw new Error(`Tool '${tool.name}' requires an organization context`);
      }
      if (!ctx.grantedPermissions.includes(resolved.permission)) {
        auditToolExecution({
          tenantId: ctx.tenantId,
          tool: tool.name,
          action,
          autonomy: resolved.autonomy,
          outcome: 'blocked',
        });
        throw new Error(
          `Tool '${tool.name}' requires permission '${resolved.permission}', which this session does not hold`,
        );
      }
      if (resolved.autonomy === 'blocked') {
        auditToolExecution({
          tenantId: ctx.tenantId,
          tool: tool.name,
          action,
          autonomy: resolved.autonomy,
          outcome: 'blocked',
        });
        return {
          status: 'blocked',
          tool: tool.name,
          capability: resolved.capability,
          message: 'Operação bloqueada nesta fatia; nenhuma execução foi feita.',
        };
      }
      if (resolved.execution === 'blocked_until_approval') {
        auditToolExecution({
          tenantId: ctx.tenantId,
          tool: tool.name,
          action,
          autonomy: resolved.autonomy,
          outcome: 'approval_required',
        });
        return {
          status: 'approval_required',
          tool: tool.name,
          capability: resolved.capability,
          message: 'Ação exige aprovação humana antes de executar; nenhuma execução foi feita.',
        };
      }

      assertRateLimit(ctx.tenantId, tool.name, resolved.autonomy);

      const isWrite = resolved.autonomy !== 'automatic';
      const key = isWrite ? idempotencyKey(ctx.tenantId, tool.name, args) : undefined;
      if (key) {
        const cached = idempotencyCache.get(key);
        if (cached && Date.now() - cached.at < IDEMPOTENCY_TTL_MS) {
          auditToolExecution({
            tenantId: ctx.tenantId,
            tool: tool.name,
            action,
            autonomy: resolved.autonomy,
            outcome: 'duplicate',
          });
          return cached.result;
        }
      }

      // Organização do servidor, nunca do modelo: descarta o que veio nos
      // args e fixa o tenant da sessão no AsyncLocalStorage (as tools leem
      // `getTenantId()`) e no argumento explícito quando o schema o aceita.
      const { organizationId: _ignoredOrg, tenantId: _ignoredTenant, ...rest } = args;
      const scopedArgs = { ...rest, organizationId: ctx.tenantId };
      const result = await requestContext.run({ tenantId: ctx.tenantId }, async () =>
        tool.invoke(scopedArgs as never),
      );

      if (key) idempotencyCache.set(key, { at: Date.now(), result });
      auditToolExecution({
        tenantId: ctx.tenantId,
        tool: tool.name,
        action,
        autonomy: resolved.autonomy,
        outcome: resolved.execution === 'propose_only' ? 'proposed' : 'executed',
      });
      return result;
    },
  };
}

const registeredRegistries = new WeakSet<AiToolRegistry>();

/**
 * Registra o catálogo classificado na camada Ada (gateway). Idempotente por
 * registry. Chamado no bootstrap do servidor (src/bootstrap/appServices.ts);
 * quem chama o gateway deriva `toolContext` da sessão/RBAC no servidor via
 * `deriveToolContextFromSession` — nunca do cliente/LLM.
 */
export function registerGatewayCatalogTools(registry: AiToolRegistry = aiToolRegistry): string[] {
  const tools = getAllUniversalTools();
  if (registeredRegistries.has(registry)) return tools.map((t) => t.name);
  for (const tool of tools) {
    registry.register(adaptCatalogTool(tool));
  }
  registeredRegistries.add(registry);
  return tools.map((t) => t.name);
}

/**
 * Permissões de tool por papel canônico (src/lib/auth/authorization.ts).
 * VISUALIZADOR só lê; SDR/CLOSER leem, escrevem interno, rascunham e podem
 * PROPOR ações que exigem aprovação humana (a permissão não executa o
 * efeito — quem executa é o fluxo de aprovação); GESTOR/ADMIN idem, sem
 * permissão extra nesta fatia (financeiro/exclusão/permissão seguem
 * bloqueados para todos). Papel desconhecido = nenhuma permissão.
 */
const READ_PERMISSIONS = [
  'tools:read:crm',
  'tools:read:pipeline',
  'tools:read:agenda',
  'tools:read:metrics',
] as const;

export const TOOL_PERMISSIONS_BY_ROLE: Record<string, readonly string[]> = {
  VISUALIZADOR: READ_PERMISSIONS,
  SDR: [...READ_PERMISSIONS, 'tools:write:internal', 'tools:draft', 'tools:approval-required'],
  CLOSER: [...READ_PERMISSIONS, 'tools:write:internal', 'tools:draft', 'tools:approval-required'],
  GESTOR: [...READ_PERMISSIONS, 'tools:write:internal', 'tools:draft', 'tools:approval-required'],
  ADMIN: [...READ_PERMISSIONS, 'tools:write:internal', 'tools:draft', 'tools:approval-required'],
};

/**
 * Deriva o `toolContext` do gateway a partir da sessão autenticada no
 * servidor (organização + papel vindos de `authenticateToken`, nunca do
 * corpo da requisição nem do modelo). `allowedTools` só inclui tools cuja
 * permissão base o papel possui; a execução continua revalidando permissão
 * por ação, autonomia e organização no adaptador/engine. Sem organização
 * ou papel desconhecido, o contexto nasce vazio (fail-closed: nada é
 * anunciado ao modelo).
 */
export function deriveToolContextFromSession(session: {
  organizationId?: string | null;
  role?: string | null;
}): ToolExecutionContext {
  const grantedPermissions = [...(TOOL_PERMISSIONS_BY_ROLE[session.role ?? ''] ?? [])];
  const allowedTools = session.organizationId
    ? Object.entries(CATALOG_TOOL_POLICIES)
        .filter(([, policy]) => grantedPermissions.includes(policy.permission))
        .map(([name]) => name)
    : [];
  return {
    tenantId: session.organizationId ?? '',
    allowedTools,
    grantedPermissions,
  };
}
