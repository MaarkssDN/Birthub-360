import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  ToolExecutionEngine,
  type ToolExecutionContext,
} from '../../../voice-runtime/ToolEngine.js';
import { registerStructuredTools } from '../bridge.js';
import { AiToolRegistry } from '../executor.js';

const ctx = (over: Partial<ToolExecutionContext> = {}): ToolExecutionContext => ({
  tenantId: 'tenant-c13',
  allowedTools: [],
  grantedPermissions: [],
  ...over,
});

describe('B-08/C13 — disponibilidade das ferramentas do Hub de IA', () => {
  it('instâncias sobre o mesmo engine compartilham metadados (sem split-brain)', async () => {
    const engine = new ToolExecutionEngine();
    const a = new AiToolRegistry(engine);
    const b = new AiToolRegistry(engine);
    a.register({
      name: 'sharedMeta',
      description: 'd',
      parameters: {},
      isAvailable: async () => false,
      execute: async () => 'nope',
    });
    // Antes: `b` não via o metadado de `a` e anunciava/executava sem pre-flight.
    expect(await b.listToolsForModel(ctx({ allowedTools: ['sharedMeta'] }))).toEqual([]);
    await expect(
      b.execute('s1', 'sharedMeta', {}, ctx({ allowedTools: ['sharedMeta'] })),
    ).rejects.toMatchObject({ name: 'ToolUnavailableError' });
  });

  it('tool registrada direto no engine aparece em listToolsForModel', async () => {
    const engine = new ToolExecutionEngine();
    engine.registerTool({
      name: 'engineOnly',
      description: 'registrada fora da camada de IA',
      parameters: { type: 'object', properties: {} },
      execute: async () => ({ ok: true }),
    });
    const registry = new AiToolRegistry(engine);
    const listed = await registry.listToolsForModel(ctx({ allowedTools: ['engineOnly'] }));
    expect(listed.map((t) => t.name)).toEqual(['engineOnly']);
    await expect(
      registry.execute('s2', 'engineOnly', {}, ctx({ allowedTools: ['engineOnly'] })),
    ).resolves.toEqual({ ok: true });
  });

  it('snapshot explica por que cada tool está inacessível', async () => {
    const engine = new ToolExecutionEngine();
    const registry = new AiToolRegistry(engine);
    registry.register({ name: 'ok', description: 'd', parameters: {}, execute: async () => 1 });
    registry.register({
      name: 'down',
      description: 'd',
      parameters: {},
      isAvailable: async () => false,
      execute: async () => 1,
    });
    registry.register({
      name: 'admin',
      description: 'd',
      parameters: {},
      requiredPermission: 'tools:admin',
      execute: async () => 1,
    });
    registry.register({ name: 'other', description: 'd', parameters: {}, execute: async () => 1 });
    const snap = await registry.getAvailabilitySnapshot(
      ctx({ allowedTools: ['ok', 'down', 'admin'] }),
    );
    expect(Object.fromEntries(snap.map((s) => [s.name, s.status]))).toEqual({
      ok: 'available',
      down: 'unavailable',
      admin: 'missing_permission',
      other: 'not_allowed',
    });
  });

  it('bridge registra tool estruturada com JSON Schema e validação de args', async () => {
    const engine = new ToolExecutionEngine();
    const registry = new AiToolRegistry(engine);
    const invoke = vi.fn(async (args: Record<string, unknown>) => `lead:${args.query}`);
    const names = registerStructuredTools(
      [
        {
          name: 'search_leads',
          description: 'Busca leads por nome',
          schema: z.object({ query: z.string().min(1) }),
          invoke,
        },
      ],
      {},
      registry,
    );
    expect(names).toEqual(['search_leads']);
    const listed = await registry.listToolsForModel(ctx({ allowedTools: ['search_leads'] }));
    expect(listed).toHaveLength(1);
    expect(listed[0]?.parameters).toMatchObject({
      type: 'object',
      properties: { query: { type: 'string' } },
    });
    await expect(
      registry.execute(
        's3',
        'search_leads',
        { query: 'acme' },
        ctx({ allowedTools: ['search_leads'] }),
      ),
    ).resolves.toBe('lead:acme');
    await expect(
      registry.execute(
        's3',
        'search_leads',
        { query: '' },
        ctx({ allowedTools: ['search_leads'] }),
      ),
    ).rejects.toMatchObject({ name: 'ToolInputValidationError' });
    expect(invoke).toHaveBeenCalledOnce();
  });

  it('bridge não autoriza: sem allowedTools a tool não é anunciada nem executada', async () => {
    const engine = new ToolExecutionEngine();
    const registry = new AiToolRegistry(engine);
    registerStructuredTools(
      [{ name: 'send_email', description: 'd', invoke: async () => 'sent' }],
      { requiredPermissionByName: { send_email: 'tools:write' } },
      registry,
    );
    expect(await registry.listToolsForModel(ctx({ allowedTools: ['send_email'] }))).toEqual([]);
    await expect(
      registry.execute('s4', 'send_email', {}, ctx({ allowedTools: ['send_email'] })),
    ).rejects.toMatchObject({ name: 'ToolPermissionError' });
  });
});
