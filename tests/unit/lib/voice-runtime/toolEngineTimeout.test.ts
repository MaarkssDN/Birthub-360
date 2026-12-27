import { describe, expect, it, vi } from 'vitest';
import {
  MAX_RUNTIME_TOOL_TIMEOUT_MS,
  type ToolDefinition,
  type ToolExecutionContext,
  ToolExecutionEngine,
  ToolTimeoutError,
} from '../../../../src/lib/voice-runtime/ToolEngine.js';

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
    vi.useFakeTimers();
    try {
      const engine = new ToolExecutionEngine();
      const stalledTool: ToolDefinition = {
        name: 'stalledTool',
        description: 'Hangs indefinitely simulating an unresponsive external service',
        parameters: {},
        execute: () => new Promise((resolve) => setTimeout(resolve, 500)),
      };

      engine.registerTool(stalledTool);

      // Call with a small timeout (50ms) to verify prompt abort deterministically
      const firstCall = engine.executeTool('session-2', 'stalledTool', {}, defaultCtx, 50);
      const firstAssertion = expect(firstCall).rejects.toThrow(ToolTimeoutError);
      await vi.advanceTimersByTimeAsync(50);
      await firstAssertion;

      const secondCall = engine.executeTool('session-2', 'stalledTool', {}, defaultCtx, 50);
      const caughtPromise = secondCall.catch((error) => error);
      await vi.advanceTimersByTimeAsync(50);
      const error = await caughtPromise;
      expect(error).toBeInstanceOf(ToolTimeoutError);
      const timeoutErr = error as ToolTimeoutError;
      expect(timeoutErr.toolName).toBe('stalledTool');
      expect(timeoutErr.timeoutMs).toBe(50);
      expect(timeoutErr.message).toContain("Tool 'stalledTool' execution timed out after 50ms");
    } finally {
      vi.useRealTimers();
    }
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

    const allCatalog = engine.getAvailableTools();
    expect(allCatalog.map((t) => t.name)).toEqual(['publicTool', 'adminTool']);
  });
});
