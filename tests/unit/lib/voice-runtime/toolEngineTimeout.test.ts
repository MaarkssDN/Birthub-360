import { describe, expect, it, vi } from 'vitest';
import { observability } from '../../../../src/lib/voice-runtime/Observability.js';
import {
  MAX_RUNTIME_TOOL_TIMEOUT_MS,
  type ToolDefinition,
  ToolAbortedError,
  type ToolExecutionContext,
  ToolExecutionEngine,
  ToolPermissionError,
  ToolTimeoutError,
} from '../../../../src/lib/voice-runtime/ToolEngine.js';
import { observability } from '../../../../src/lib/voice-runtime/Observability.js';

describe('ToolEngine Runtime Timeout & B-08 Compliance', () => {
  const defaultCtx: ToolExecutionContext = {
    tenantId: 'tenant-123',
    allowedTools: ['fastTool', 'stalledTool', 'dynamicTool'],
    grantedPermissions: [],
  };

  it('completes quickly when tool finishes well within timeout', async () => {
    const engine = new ToolExecutionEngine();
    const fastTool: ToolDefinition = {
      name: 'fastTool',
      description: 'Executes quickly',
      parameters: {},
      execute: async (args) => ({ status: 'success', value: args.input }),
    };

    engine.registerTool(fastTool);

    const result = await engine.executeTool('session-1', 'fastTool', { input: 'hello' }, defaultCtx);
    expect(result).toEqual({ status: 'success', value: 'hello' });
  });

  it('aborts with ToolTimeoutError when tool execution exceeds timeout limit', async () => {
    const engine = new ToolExecutionEngine();
    const stalledTool: ToolDefinition = {
      name: 'stalledTool',
      description: 'Hangs indefinitely simulating an unresponsive external service',
      parameters: {},
      execute: () => new Promise((resolve) => setTimeout(resolve, 500)),
    };

    engine.registerTool(stalledTool);

    // Call with a small timeout (50ms) to verify prompt abort
    await expect(
      engine.executeTool('session-2', 'stalledTool', {}, defaultCtx, 50),
    ).rejects.toThrow(ToolTimeoutError);

    try {
      await engine.executeTool('session-2', 'stalledTool', {}, defaultCtx, 50);
    } catch (error) {
      expect(error).toBeInstanceOf(ToolTimeoutError);
      const timeoutErr = error as ToolTimeoutError;
      expect(timeoutErr.toolName).toBe('stalledTool');
      expect(timeoutErr.timeoutMs).toBe(50);
      expect(timeoutErr.message).toContain("Tool 'stalledTool' execution timed out after 50ms");
    }
  });

  it('propagates timeout as AbortSignal to a cooperative tool', async () => {
    const engine = new ToolExecutionEngine();
    let observedSignal: AbortSignal | undefined;
    engine.registerTool({
      name: 'cooperativeTool',
      description: 'Waits for abort',
      parameters: {},
      execute: (_args, ctx) =>
        new Promise((_resolve, reject) => {
          observedSignal = ctx.signal;
          ctx.signal?.addEventListener('abort', () => reject(ctx.signal?.reason), {
            once: true,
          });
        }),
    });

    await expect(
      engine.executeTool(
        'session-abort-timeout',
        'cooperativeTool',
        {},
        { ...defaultCtx, allowedTools: ['cooperativeTool'] },
        30,
      ),
    ).rejects.toThrow(ToolTimeoutError);
    expect(observedSignal?.aborted).toBe(true);
    expect(observedSignal?.reason).toBeInstanceOf(ToolTimeoutError);
  });

  it('caller abort abandons a non-cooperative tool without waiting for timeout', async () => {
    const engine = new ToolExecutionEngine();
    const caller = new AbortController();
    let started = false;
    engine.registerTool({
      name: 'deafTool',
      description: 'Ignores signal',
      parameters: {},
      execute: () => {
        started = true;
        return new Promise((resolve) => setTimeout(() => resolve({ late: true }), 500));
      },
    });

    const pending = engine.executeTool(
      'session-abort-caller',
      'deafTool',
      {},
      { ...defaultCtx, allowedTools: ['deafTool'], signal: caller.signal },
      5000,
    );
    const assertion = expect(pending).rejects.toThrow(ToolAbortedError);
    await vi.waitFor(() => expect(started).toBe(true));
    caller.abort();
    await assertion;
  });

  it('already-aborted caller signal fails fast without executing the tool', async () => {
    const engine = new ToolExecutionEngine();
    const execute = vi.fn(async () => ({ ok: true }));
    engine.registerTool({
      name: 'neverTool',
      description: 'Must not run',
      parameters: {},
      execute,
    });
    const caller = new AbortController();
    caller.abort();

    await expect(
      engine.executeTool('session-abort-pre', 'neverTool', {}, {
        ...defaultCtx,
        allowedTools: ['neverTool'],
        signal: caller.signal,
      }),
    ).rejects.toThrow(ToolAbortedError);
    expect(execute).not.toHaveBeenCalled();
  });

  it('enforces maximum runtime timeout boundary of 15 seconds (MAX_RUNTIME_TOOL_TIMEOUT_MS)', () => {
    expect(MAX_RUNTIME_TOOL_TIMEOUT_MS).toBe(15000);
  });

  it('filters tools by requiredPermission in getAvailableTools (B-08)', () => {
    const engine = new ToolExecutionEngine();
    engine.registerTool({
      name: 'publicTool',
      description: 'No special permission',
      parameters: {},
      execute: async () => ({ ok: true }),
    });
    engine.registerTool({
      name: 'adminTool',
      description: 'Requires tools:admin',
      parameters: {},
      requiredPermission: 'tools:admin',
      execute: async () => ({ ok: true }),
    });

    const withoutPerm = engine.getAvailableTools({
      allowedTools: ['publicTool', 'adminTool'],
      grantedPermissions: [],
    });
    expect(withoutPerm.map((t) => t.name)).toEqual(['publicTool']);

    const withPerm = engine.getAvailableTools({
      allowedTools: ['publicTool', 'adminTool'],
      grantedPermissions: ['tools:admin'],
    });
    expect(withPerm.map((t) => t.name)).toEqual(['publicTool', 'adminTool']);

    // Fail-closed: sem contexto, nenhuma tool é anunciada (catálogo não vaza).
    const allCatalog = engine.getAvailableTools(
      undefined as unknown as { allowedTools: string[] },
    );
    expect(allCatalog).toEqual([]);
  });

  it('registra tenant somente do contexto confiável em started/completed, ignorando args da LLM (B2-04)', async () => {
    const engine = new ToolExecutionEngine();
    const execute = vi.fn(async () => ({ ok: true }));
    engine.registerTool({
      name: 'fastTool',
      description: 'Executes quickly',
      parameters: {},
      execute,
    });

    await engine.executeTool(
      'session-b2-04-completed',
      'fastTool',
      { tenantId: 'tenant-forjado', organizationId: 'org-forjada' },
      defaultCtx,
    );

    const events = observability.getEvents('session-b2-04-completed');
    expect(events.map((event) => event.type)).toEqual([
      'TOOL_EXECUTION_STARTED',
      'TOOL_EXECUTION_COMPLETED',
    ]);
    expect(events.every((event) => event.payload.tenantId === 'tenant-123')).toBe(true);
    expect(execute).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      tenantId: 'tenant-123',
    }));
  });

  it('registra tenant do contexto em failed e timeout (B2-04)', async () => {
    const engine = new ToolExecutionEngine();
    engine.registerTool({
      name: 'fastTool',
      description: 'Fails',
      parameters: {},
      execute: async () => {
        throw new Error('falha controlada');
      },
    });
    engine.registerTool({
      name: 'stalledTool',
      description: 'Hangs',
      parameters: {},
      execute: () => new Promise((resolve) => setTimeout(resolve, 500)),
    });

    await expect(
      engine.executeTool(
        'session-b2-04-failed',
        'fastTool',
        { organizationId: 'org-forjada' },
        defaultCtx,
      ),
    ).rejects.toThrow('falha controlada');
    await expect(
      engine.executeTool(
        'session-b2-04-timeout',
        'stalledTool',
        { tenantId: 'tenant-forjado' },
        defaultCtx,
        10,
      ),
    ).rejects.toThrow(ToolTimeoutError);

    expect(
      observability
        .getEvents('session-b2-04-failed')
        .find((event) => event.type === 'TOOL_EXECUTION_FAILED')?.payload.tenantId,
    ).toBe('tenant-123');
    expect(
      observability
        .getEvents('session-b2-04-timeout')
        .find((event) => event.type === 'TOOL_EXECUTION_TIMEOUT')?.payload.tenantId,
    ).toBe('tenant-123');
  });

  it.each(['', '   '])(
    'rejeita tenant vazio/espaços (%j) antes de executar e sem evento tenantless (B2-05)',
    async (tenantId) => {
      const engine = new ToolExecutionEngine();
      const execute = vi.fn(async () => ({ ok: true }));
      engine.registerTool({
        name: 'fastTool',
        description: 'Executes quickly',
        parameters: {},
        execute,
      });
      const sessionId = `session-b2-05-${tenantId.length}`;

      await expect(
        engine.executeTool(sessionId, 'fastTool', { organizationId: 'org-forjada' }, {
          ...defaultCtx,
          tenantId,
        }),
      ).rejects.toThrow(ToolPermissionError);

      expect(execute).not.toHaveBeenCalled();
      expect(observability.getEvents(sessionId)).toEqual([]);
    },
  );
  // FIX-REGRESSOES-ORDEM-20261215 (Ester 108): o timeout precisa cancelar o trabalho,
  // não só a espera — antes, o efeito colateral concluía depois do ToolTimeoutError.
  it('aborts the tool signal on timeout so cooperative side effects stop', async () => {
    let sideEffectLanded = false;
    let abortReason: unknown;
      description: 'Cooperative slow tool',
      execute: (_args, ctx) =>
        new Promise((_resolve, reject) => {
          const timer = setTimeout(() => {
            sideEffectLanded = true;
          }, 200);
          ctx.signal?.addEventListener(
            'abort',
            () => {
              abortReason = ctx.signal?.reason;
              clearTimeout(timer);
              reject(ctx.signal?.reason);
            },
            { once: true },
          );
      engine.executeTool('session-abort', 'stalledTool', {}, defaultCtx, 50),
    // Give the original 200ms side effect every chance to land if it were not cancelled.
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(sideEffectLanded).toBe(false);
    expect(abortReason).toBeInstanceOf(ToolTimeoutError);
  it('propagates caller abort and refuses to start when already aborted', async () => {
    let executions = 0;
      description: 'Counts executions',
        executions += 1;
        return { ok: true };
    const controller = new AbortController();
    controller.abort(new Error('session torn down'));
      engine.executeTool('session-caller-abort', 'fastTool', {}, {
        ...defaultCtx,
        signal: controller.signal,
      }),
    ).rejects.toThrow('session torn down');
    expect(executions).toBe(0);
  it('keeps raw args/result out of observability payloads', async () => {
      description: 'Returns sensitive data',
      execute: async () => ({ token: 'result-secret-value' }),
    const sessionId = 'session-redaction-ester';
      sessionId,
      { apiKey: 'arg-secret-value', leadId: 'lead-1' },
    const events = observability.getEvents(sessionId);
    const serialized = JSON.stringify(events);
    expect(serialized).not.toContain('arg-secret-value');
    expect(serialized).not.toContain('result-secret-value');
    const started = events.find((e) => e.type === 'TOOL_EXECUTION_STARTED');
    expect(started?.payload.argKeys).toEqual(['apiKey', 'leadId']);
    const completed = events.find((e) => e.type === 'TOOL_EXECUTION_COMPLETED');
    expect(completed?.payload.resultType).toBe('object');
  // Frente 3: chamadas concorrentes na mesma sessão não podem compartilhar span —
  // antes a segunda sobrescrevia a primeira e um evento de conclusão se perdia.
  it('records completion for concurrent calls in the same session', async () => {
      description: 'Slow-ish tool',
      execute: async (args) => {
        await new Promise((resolve) => setTimeout(resolve, Number(args.delayMs)));
        return { delayMs: args.delayMs };
    const sessionId = 'session-concurrent-ester';
    const [a, b] = await Promise.all([
      engine.executeTool(sessionId, 'fastTool', { delayMs: 60 }, defaultCtx),
      engine.executeTool(sessionId, 'fastTool', { delayMs: 10 }, defaultCtx),
    expect(a).toEqual({ delayMs: 60 });
    expect(b).toEqual({ delayMs: 10 });
    const completed = observability
      .getEvents(sessionId)
      .filter((e) => e.type === 'TOOL_EXECUTION_COMPLETED');
    expect(completed).toHaveLength(2);
    for (const event of completed) expect(typeof event.payload.latency).toBe('number');
  it('retains only minimized tool metadata, never raw args, result or error secrets', async () => {
    const sessionId = `tool-observability-${crypto.randomUUID()}`;
      name: 'secretTool',
      execute: async () => ({ token: 'result-secret', nested: { cpf: '123.456.789-00' } }),
      name: 'failingSecretTool',
      description: 'Fails with sensitive data',
        throw new Error('upstream rejected error-secret');
      'secretTool',
      { password: 'arg-secret', query: 'private query' },
      { ...defaultCtx, allowedTools: ['secretTool', 'failingSecretTool'] },
        sessionId,
        'failingSecretTool',
        { apiKey: 'arg-secret-2' },
        { ...defaultCtx, allowedTools: ['secretTool', 'failingSecretTool'] },
    ).rejects.toThrow('upstream rejected error-secret');
      'TOOL_EXECUTION_FAILED',
    expect(events[0]?.payload).toMatchObject({
      tool: 'secretTool',
      argKeys: ['password', 'query'],
      argCount: 2,
    expect(events[1]?.payload).toMatchObject({
      tool: 'secretTool',
      resultType: 'object',
      resultKeys: ['nested', 'token'],
    expect(events[3]?.payload).toMatchObject({
      tool: 'failingSecretTool',
      errorName: 'Error',
      timeout: false,
    expect(JSON.stringify(events)).not.toContain('arg-secret');
    expect(JSON.stringify(events)).not.toContain('private query');
    expect(JSON.stringify(events)).not.toContain('result-secret');
    expect(JSON.stringify(events)).not.toContain('123.456.789-00');
    expect(JSON.stringify(events)).not.toContain('error-secret');
});
