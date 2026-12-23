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

export class ToolAbortedError extends Error {
  public readonly toolName: string;

  constructor(toolName: string) {
    super(`Tool '${toolName}' execution aborted by caller`);
    this.name = 'ToolAbortedError';
    this.toolName = toolName;
  }
}

export interface ToolExecutionContext {
  tenantId: string;
  // Caller cancellation (deadline/disconnect). The engine combines it with the
  // per-tool timeout into the signal handed to the tool: cooperative tools stop
  // on either, and the engine abandons non-cooperative ones on either instead
  // of waiting out the timeout after the caller already gave up.
  signal?: AbortSignal;
  // Tool names this specific agent/session is explicitly allowed to call — normally derived
  // from the agent's own configuration (AgentConfiguration.tools). A voice agent must never be
  // able to invoke a tool just because *some* tenant registered it platform-wide; every call is
  // scoped to what this tenant/agent actually opted into.
  allowedTools: string[];
  // Elevated capabilities explicitly granted to this tenant/session (e.g. 'tools:admin'). Most
  // voice-agent sessions hold none of these — only administrative/back-office callers do.
  grantedPermissions: string[];
  // Cancellation signal for this invocation. Callers may pass their own (session teardown,
  // request abort); the engine always hands the tool a signal that also fires on the B-08
  // timeout, so a cooperative tool can stop its side effects instead of completing them after
  // the caller already received ToolTimeoutError (FIX-REGRESSOES-ORDEM-20261215, Ester 108).
  // Optional and additive: tools that ignore it keep the previous behavior.
  signal?: AbortSignal;
}

const MAX_OBSERVABILITY_KEYS = 50;
const MAX_OBSERVABILITY_KEY_LENGTH = 80;

function observabilityKeys(value: Record<string, unknown>): string[] {
  return Object.keys(value)
    .sort()
    .slice(0, MAX_OBSERVABILITY_KEYS)
    .map((key) => key.slice(0, MAX_OBSERVABILITY_KEY_LENGTH));
}

function resultMetadata(result: unknown): Record<string, unknown> {
  if (Array.isArray(result)) {
    return { resultType: 'array', resultLength: result.length };
  }
  if (result !== null && typeof result === 'object') {
    const record = result as Record<string, unknown>;
    return {
      resultType: 'object',
      resultKeys: observabilityKeys(record),
      resultKeyCount: Object.keys(record).length,
    };
  }
  return {
    resultType: result === null ? 'null' : typeof result,
    ...(typeof result === 'string' ? { resultLength: result.length } : {}),
  };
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
    // Guarda anti-duplicado: registrar outra tool com o mesmo nome sobrescrevia a
    // anterior em silêncio (split-brain de comportamento). Re-registrar a MESMA
    // instância é idempotente (bootstrap/hot-reload); instância diferente lança.
    if (existing && existing !== tool) {
      throw new Error(`Tool '${tool.name}' já registrada; registro duplicado recusado`);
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
    // B2-05: tenant só pode vir do contexto confiável da sessão. Argumentos
    // produzidos pela LLM (tenantId/organizationId em args) nunca substituem
    // esse contexto; sem tenant válido, a tool não executa e nenhum evento
    // de auditoria tenantless é emitido.
    const tenantId = ctx.tenantId?.trim();
    if (!tenantId) {
      throw new ToolPermissionError(
        `Tool ${toolName} requires a non-empty tenantId from trusted execution context`,
      );
    }
    const executionContext: ToolExecutionContext = { ...ctx, tenantId };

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
        tenantId,
        reason: 'tool_not_enabled_for_tenant',
      });
      throw new ToolPermissionError(`Tool ${toolName} is not enabled for tenant ${tenantId}`);
    }

    // Permission scope: an administrative-capability tool additionally requires an explicitly
    // granted permission, independent of whether the tool name is in allowedTools.
    if (tool.requiredPermission && !ctx.grantedPermissions.includes(tool.requiredPermission)) {
      observability.logEvent(sessionId, 'TOOL_EXECUTION_DENIED', {
        tool: toolName,
        tenantId,
        reason: 'missing_permission',
        requiredPermission: tool.requiredPermission,
      });
      throw new ToolPermissionError(
        `Tool ${toolName} requires permission '${tool.requiredPermission}', which tenant ${tenantId} does not hold for this session`,
      );
    }

    // Fail fast on an already-cancelled invocation: never start a side effect the caller
    // has already abandoned.
    if (ctx.signal?.aborted) {
      throw ctx.signal.reason instanceof Error
        ? ctx.signal.reason
        : new Error(`Tool '${toolName}' execution aborted before start`);
    }

    // Unique span per invocation (frente 3): a fixed `tool-${sessionId}` id made
    // concurrent calls in the same session overwrite each other's span — the first
    // endSpan deleted it and the second completion/timeout event was silently lost.
    const spanId = `tool-${sessionId}-${crypto.randomUUID()}`;
    observability.startSpan(spanId);
    // Observability keeps only the shape of the call, never raw args/result: both can carry
    // PII or secrets from the LLM/lead data, and the in-memory event store has no TTL.
    observability.logEvent(sessionId, 'TOOL_EXECUTION_STARTED', {
      tool: toolName,
      args,
      tenantId,
      argKeys: Object.keys(args).sort(),
      observability.logEvent(sessionId, 'TOOL_EXECUTION_DENIED', {
        tool: toolName,
        tenantId: ctx.tenantId,
        reason: 'caller_aborted',
      });
      throw new ToolAbortedError(toolName);
      argKeys: observabilityKeys(args),
      argCount: Object.keys(args).length,
      tenantId: ctx.tenantId,
    });

    const effectiveTimeoutMs = Math.min(timeoutMs, MAX_RUNTIME_TOOL_TIMEOUT_MS);
    let timer: NodeJS.Timeout | undefined;
    const controller = new AbortController();
    const onCallerAbort = () => controller.abort(ctx.signal?.reason);
    const onCallerAbort = () => controller.abort(new ToolAbortedError(toolName));
    ctx.signal?.addEventListener('abort', onCallerAbort, { once: true });

    try {
      const abortPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutError = new ToolTimeoutError(toolName, effectiveTimeoutMs);
          // Cancel the underlying work, not just the wait: a cooperative tool observing
          // ctx.signal stops instead of landing its side effect after the timeout.
          controller.abort(timeoutError);
          reject(timeoutError);
          controller.abort(new ToolTimeoutError(toolName, effectiveTimeoutMs));
        }, effectiveTimeoutMs);
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {
          once: true,
        });
      });

      const result = await Promise.race([tool.execute(args, executionContext), timeoutPromise]);
      const result = await Promise.race([
        tool.execute(args, { ...ctx, signal: controller.signal }),
        timeoutPromise,
        abortPromise,
      ]);

      observability.endSpan(spanId, sessionId, 'TOOL_EXECUTION_COMPLETED', {
        tool: toolName,
        tenantId,
        result,
        resultType: Array.isArray(result) ? 'array' : result === null ? 'null' : typeof result,
        tenantId: ctx.tenantId,
        ...resultMetadata(result),
      });
      return result;
    } catch (error: unknown) {
      const isTimeout = error instanceof ToolTimeoutError;
      observability.endSpan(
        spanId,
        sessionId,
        isTimeout ? 'TOOL_EXECUTION_TIMEOUT' : 'TOOL_EXECUTION_FAILED',
        {
          tool: toolName,
          tenantId,
          error: message,
          tenantId: ctx.tenantId,
          // Error messages are producer-controlled and may echo secrets/PII.
          errorName: error instanceof Error ? error.name : typeof error,
          timeout: isTimeout,
          aborted: error instanceof ToolAbortedError,
        },
      );
      throw error;
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
      ctx.signal?.removeEventListener('abort', onCallerAbort);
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
