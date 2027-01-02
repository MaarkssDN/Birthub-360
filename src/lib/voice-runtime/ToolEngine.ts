import { observability } from './Observability.js';

// Raised whenever a tool call is refused for scope reasons — kept distinct from "tool not found"
// or the tool's own execution errors so callers (and observability consumers) can tell "the
// agent tried to overreach" apart from "the agent asked for something that doesn't exist" or
// "the tool itself broke".
export class ToolPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolPermissionError';
  }
}

/** Registro conflitante: mesmo nome, implementação/permissão diferente da já registrada. */
export class ToolRegistrationConflictError extends Error {
  constructor(toolName: string) {
    super(
      `Tool '${toolName}' já registrada com implementação ou permissão diferente; ` +
        'registro duplicado não sobrescreve a tool existente.',
    );
    this.name = 'ToolRegistrationConflictError';
  }
}

/**
 * Bloqueador B-08: Timeout rígido individual (máx 15s) em todas as tools de agentes de runtime.
 * Garante que uma tool externa travada ou lenta seja abortada com exceção sem congelar o enxame.
 */
export const MAX_RUNTIME_TOOL_TIMEOUT_MS = 15000;

export class ToolTimeoutError extends Error {
  public readonly toolName: string;
  public readonly timeoutMs: number;

  constructor(toolName: string, timeoutMs: number = MAX_RUNTIME_TOOL_TIMEOUT_MS) {
    super(`Tool '${toolName}' execution timed out after ${timeoutMs}ms`);
    this.name = 'ToolTimeoutError';
    this.toolName = toolName;
    this.timeoutMs = timeoutMs;
  }
}

export interface ToolExecutionContext {
  tenantId: string;
  // Tool names this specific agent/session is explicitly allowed to call — normally derived
  // from the agent's own configuration (AgentConfiguration.tools). A voice agent must never be
  // able to invoke a tool just because *some* tenant registered it platform-wide; every call is
  // scoped to what this tenant/agent actually opted into.
  allowedTools: string[];
  // Elevated capabilities explicitly granted to this tenant/session (e.g. 'tools:admin'). Most
  // voice-agent sessions hold none of these — only administrative/back-office callers do.
  grantedPermissions: string[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  // A tool that touches administrative/cross-tenant capability (billing, tenant management,
  // bulk export, etc.) declares the permission it requires here. Tools with no special
  // requirement are available to any tenant that has explicitly enabled them (see
  // ToolExecutionContext.allowedTools) — undefined/omitted means "no extra permission beyond
  // being enabled for this tenant".
  requiredPermission?: string;
  execute: (args: Record<string, unknown>, ctx: ToolExecutionContext) => Promise<unknown>;
}

export class ToolExecutionEngine {
  private registeredTools: Map<string, ToolDefinition> = new Map();

  public registerTool(tool: ToolDefinition) {
    if (!tool.name?.trim()) {
      throw new Error('Tool sem nome não pode ser registrada.');
    }
    const existing = this.registeredTools.get(tool.name);
    if (existing) {
      // Re-registro idempotente da MESMA implementação (ex.: hot reload/import
      // repetido) é no-op; trocar implementação ou rebaixar requiredPermission
      // pelo mesmo nome é conflito explícito — nunca sobrescrita silenciosa,
      // que permitiria substituir uma tool restrita por uma sem permissão.
      if (
        existing.execute !== tool.execute ||
        existing.requiredPermission !== tool.requiredPermission
      ) {
        throw new ToolRegistrationConflictError(tool.name);
      }
      return;
    }
    this.registeredTools.set(tool.name, tool);
  }

  public async executeTool(
    sessionId: string,
    toolName: string,
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,
    timeoutMs: number = MAX_RUNTIME_TOOL_TIMEOUT_MS,
  ): Promise<unknown> {
    const tool = this.registeredTools.get(toolName);
    if (!tool) {
      throw new Error(`Tool ${toolName} not found`);
    }

    // Tenant scope: the tool must be explicitly enabled for this tenant/agent — being globally
    // registered on the platform is not authorization. This is the "um agente de voz não deve
    // conseguir chamar uma ferramenta administrativa fora do que o tenant autorizou" requirement
    // (AGENTS.md, Onda 2, Agente 04).
    if (!ctx.allowedTools.includes(toolName)) {
      observability.logEvent(sessionId, 'TOOL_EXECUTION_DENIED', {
        tool: toolName,
        tenantId: ctx.tenantId,
        reason: 'tool_not_enabled_for_tenant',
      });
      throw new ToolPermissionError(`Tool ${toolName} is not enabled for tenant ${ctx.tenantId}`);
    }

    // Permission scope: an administrative-capability tool additionally requires an explicitly
    // granted permission, independent of whether the tool name is in allowedTools.
    if (tool.requiredPermission && !ctx.grantedPermissions.includes(tool.requiredPermission)) {
      observability.logEvent(sessionId, 'TOOL_EXECUTION_DENIED', {
        tool: toolName,
        tenantId: ctx.tenantId,
        reason: 'missing_permission',
        requiredPermission: tool.requiredPermission,
      });
      throw new ToolPermissionError(
        `Tool ${toolName} requires permission '${tool.requiredPermission}', which tenant ${ctx.tenantId} does not hold for this session`,
      );
    }

    observability.startSpan(`tool-${sessionId}`);
    observability.logEvent(sessionId, 'TOOL_EXECUTION_STARTED', {
      tool: toolName,
      args,
      tenantId: ctx.tenantId,
    });

    const effectiveTimeoutMs = Math.min(timeoutMs, MAX_RUNTIME_TOOL_TIMEOUT_MS);
    let timer: NodeJS.Timeout | undefined;

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new ToolTimeoutError(toolName, effectiveTimeoutMs));
        }, effectiveTimeoutMs);
      });

      const result = await Promise.race([tool.execute(args, ctx), timeoutPromise]);

      observability.endSpan(`tool-${sessionId}`, sessionId, 'TOOL_EXECUTION_COMPLETED', {
        tool: toolName,
        result,
      });
      return result;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      const isTimeout = error instanceof ToolTimeoutError;
      observability.endSpan(
        `tool-${sessionId}`,
        sessionId,
        isTimeout ? 'TOOL_EXECUTION_TIMEOUT' : 'TOOL_EXECUTION_FAILED',
        {
          tool: toolName,
          error: message,
          timeout: isTimeout,
        },
      );
      throw error;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  public getAvailableTools(
    ctx: Pick<ToolExecutionContext, 'allowedTools'> &
      Partial<Pick<ToolExecutionContext, 'grantedPermissions'>>,
  ): Array<{ name: string; description: string; parameters: Record<string, unknown> }> {
    // Fail-closed: sem contexto de tenant/agente, nenhuma tool é anunciada —
    // o catálogo completo (incl. tools admin) nunca vaza por omissão de ctx.
    if (!ctx || !Array.isArray(ctx.allowedTools)) return [];
    const tools = Array.from(this.registeredTools.values())
      // Only what that tenant/agent may actually invoke — never advertise a
      // tool as "available" that executeTool would then refuse.
      .filter((t) => {
        if (!ctx.allowedTools.includes(t.name)) return false;
        if (t.requiredPermission) {
          return ctx.grantedPermissions?.includes(t.requiredPermission) ?? false;
        }
        return true;
      });

    return tools.map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));
  }
}

export const toolEngine = new ToolExecutionEngine();
