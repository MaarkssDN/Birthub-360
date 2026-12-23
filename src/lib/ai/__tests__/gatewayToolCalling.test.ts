import { HumanMessage } from '@langchain/core/messages';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('../../prisma.js', () => ({
  prisma: {
    aILog: {
      create: vi.fn(),
    },
  },
}));

vi.mock('../../logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import { requestContext } from '../../async-context.js';
import { logger } from '../../logger.js';
import { toolEngine } from '../../voice-runtime/ToolEngine.js';
import * as budgetModule from '../budget.js';
import { MAX_TOOL_ROUNDS } from '../gateway/chat-model.js';
import { __resetLatencyCacheForTests } from '../gateway/dynamic-routing.js';
import {
  DEFAULT_GATEWAY_DEADLINE_MS,
  MAX_GATEWAY_DEADLINE_MS,
  resolveGatewayDeadlineMs,
} from '../gateway/http-client.js';
import { __resetCircuitBreakerForTests, getAiModel } from '../gateway.js';
import { registerAiTool } from '../tools/executor.js';
import { toolRegistry } from '../tools/registry.js';

function toolCallResponse(name: string, args: string, id = 'call_1'): Response {
  return jsonResponse({
    model: 'litellm/local',
    choices: [
      {
        message: {
          content: null,
          tool_calls: [{ id, type: 'function', function: { name, arguments: args } }],
        },
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  });
}

function finalResponse(content: string): Response {
  return jsonResponse({
    model: 'litellm/local',
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('B-08 — Gateway tool calling ponta a ponta com registry unificado', () => {
  beforeEach(async () => {
    vi.stubEnv('GROQ_API_KEY', undefined);
    vi.stubEnv('OPENAI_API_KEY', undefined);
    vi.stubEnv('OPENROUTER_API_KEY', undefined);
    vi.stubEnv('CLOUDFLARE_API_TOKEN', undefined);
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', undefined);
    vi.stubEnv('VLLM_API_URL', undefined);
    vi.stubEnv('OLLAMA_BASE_URL', undefined);
    vi.stubEnv('LITELLM_URL', 'http://litellm.test/v1/');
    vi.stubEnv('LITELLM_KEY', 'test-litellm-key');
    vi.spyOn(budgetModule, 'assertAiBudgetNotExceeded').mockResolvedValue();
    await __resetCircuitBreakerForTests();
    __resetLatencyCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    __resetLatencyCacheForTests();
  });

  it('unifica toolRegistry com toolEngine (zero split-brain)', () => {
    expect(toolRegistry).toBe(toolEngine);
  });

  it('anuncia tool real no gateway, executa tool_calls e retorna resposta final após rodada tool -> assistant', async () => {
    const executeSpy = vi.fn(async (args: Record<string, unknown>) => ({
      leadId: args.leadId,
      score: 92,
      tier: 'hot',
    }));

    toolRegistry.registerTool({
      name: 'b08_lookup_lead_score',
      description: 'Consulta o score atualizado de um lead.',
      parameters: {
        type: 'object',
        properties: { leadId: { type: 'string' } },
        required: ['leadId'],
      },
      execute: executeSpy,
    });

    toolRegistry.registerTool({
      name: 'b08_admin_export',
      description: 'Exportação administrativa restrita.',
      parameters: { type: 'object', properties: {} },
      requiredPermission: 'tools:admin',
      execute: vi.fn(async () => ({ exported: true })),
    });

    const capturedPayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async (_url, init) => {
        capturedPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse({
          model: 'litellm/local',
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: 'call_b08_1',
                    type: 'function',
                    function: {
                      name: 'b08_lookup_lead_score',
                      arguments: JSON.stringify({ leadId: 'lead-42' }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
        });
      })
      .mockImplementationOnce(async (_url, init) => {
        capturedPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse({
          model: 'litellm/local',
          choices: [
            {
              message: {
                content: 'O lead lead-42 possui score 92 (tier hot).',
              },
            },
          ],
          usage: { prompt_tokens: 35, completion_tokens: 15, total_tokens: 50 },
        });
      });

    vi.stubGlobal('fetch', fetchMock);

    const model = getAiModel('local-llama3-fast', 0, 'b08:e2e', {
      sessionId: 'session-b08-e2e',
      toolContext: {
        tenantId: 'tenant-b08',
        allowedTools: ['b08_lookup_lead_score'],
        grantedPermissions: [],
      },
    });

    const result = await model.invoke([new HumanMessage('Qual o score do lead-42?')]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(executeSpy).toHaveBeenCalledWith(
      { leadId: 'lead-42' },
      expect.objectContaining({ tenantId: 'tenant-b08', allowedTools: ['b08_lookup_lead_score'] }),
    );

    // 1ª chamada: anuncia apenas a tool autorizada para o tenant, nunca b08_admin_export
    expect(capturedPayloads[0].tools).toEqual([
      {
        type: 'function',
        function: {
          name: 'b08_lookup_lead_score',
          description: 'Consulta o score atualizado de um lead.',
          parameters: {
            type: 'object',
            properties: { leadId: { type: 'string' } },
            required: ['leadId'],
          },
        },
      },
    ]);
    expect(capturedPayloads[0].tool_choice).toBe('auto');

    // 2ª chamada: inclui mensagem assistant com tool_calls + mensagem tool com tool_call_id e resultado
    const secondMessages = capturedPayloads[1].messages as Array<Record<string, unknown>>;
    expect(secondMessages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'assistant',
          content: null,
          tool_calls: expect.arrayContaining([expect.objectContaining({ id: 'call_b08_1' })]),
        }),
        expect.objectContaining({
          role: 'tool',
          tool_call_id: 'call_b08_1',
          name: 'b08_lookup_lead_score',
          content: JSON.stringify({ leadId: 'lead-42', score: 92, tier: 'hot' }),
        }),
      ]),
    );

    expect(result.content).toBe('O lead lead-42 possui score 92 (tier hot).');
    expect(result.response_metadata.tokenUsage).toEqual({
      promptTokens: 55,
      completionTokens: 25,
      totalTokens: 80,
    });
  });

  it('toolContext sem nenhuma tool disponível avisa explicitamente (não finge tool calling ligado)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          model: 'litellm/local',
          choices: [{ message: { content: 'resposta sem tools' } }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      ),
    );
    const model = getAiModel('local-llama3-fast', 0, 'h70:sem-tools', {
      toolContext: {
        tenantId: 'tenant-h70',
        allowedTools: ['tool_inexistente_h70'],
        grantedPermissions: [],
      },
    });
    const result = await model.invoke([new HumanMessage('oi')]);
    expect(result.content).toBe('resposta sem tools');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ agentContext: 'h70:sem-tools' }),
      expect.stringContaining('nenhuma tool disponível'),
    );
  });

  it('bloqueia execução se o modelo tentar invocar tool não autorizada para o tenant (fail-closed)', async () => {
    const adminSpy = vi.fn(async () => ({ leaked: true }));
    toolRegistry.registerTool({
      name: 'b08_forbidden_tool',
      description: 'Tool restrita.',
      parameters: { type: 'object', properties: {} },
      execute: adminSpy,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          model: 'litellm/local',
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: 'call_forbidden',
                    type: 'function',
                    function: { name: 'b08_forbidden_tool', arguments: '{}' },
                  },
                ],
              },
            },
          ],
        }),
      ),
    );

    const model = getAiModel('local-llama3-fast', 0, 'b08:authz', {
      sessionId: 'session-b08-deny',
      toolContext: {
        tenantId: 'tenant-b08',
        allowedTools: [],
        grantedPermissions: [],
      },
    });

    await expect(model.invoke([new HumanMessage('Execute tool restrita')])).rejects.toThrow(
      /not enabled for tenant/,
    );
    expect(adminSpy).not.toHaveBeenCalled();
  });

  it('aplica argsSchema no gateway: args inválidos não executam e voltam como erro recuperável', async () => {
    const executeSpy = vi.fn(async () => ({ ok: true }));
    registerAiTool({
      name: 'ada41_validated_tool',
      description: 'Tool com schema zod.',
      parameters: { type: 'object', properties: { leadId: { type: 'string' } } },
      argsSchema: z.object({ leadId: z.string().min(1) }),
      execute: executeSpy,
    });
    const payloads: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockImplementationOnce(async (_url, init) => {
          payloads.push(JSON.parse(String(init?.body)));
          return toolCallResponse('ada41_validated_tool', JSON.stringify({ leadId: 42 }));
        })
        .mockImplementationOnce(async (_url, init) => {
          payloads.push(JSON.parse(String(init?.body)));
          return finalResponse('Não consegui validar os argumentos.');
        }),
    );
    const model = getAiModel('local-llama3-fast', 0, 'ada41:schema', {
      toolContext: {
        tenantId: 'tenant-ada41',
        allowedTools: ['ada41_validated_tool'],
        grantedPermissions: [],
      },
    });
    const result = await model.invoke([new HumanMessage('Use a tool')]);
    expect(executeSpy).not.toHaveBeenCalled();
    const toolMsg = (payloads[1].messages as Array<Record<string, unknown>>).find(
      (m) => m.role === 'tool',
    );
    expect(String(toolMsg?.content)).toContain('error');
    expect(result.content).toBe('Não consegui validar os argumentos.');
  });

  it('não anuncia nem executa tool indisponível (isAvailable fail-closed)', async () => {
    const executeSpy = vi.fn(async () => ({ ok: true }));
    registerAiTool({
      name: 'ada41_unavailable_tool',
      description: 'Backend fora do ar.',
      parameters: { type: 'object', properties: {} },
      isAvailable: async () => false,
      execute: executeSpy,
    });
    const payloads: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockImplementationOnce(async (_url, init) => {
          payloads.push(JSON.parse(String(init?.body)));
          return toolCallResponse('ada41_unavailable_tool', '{}');
        })
        .mockImplementationOnce(async (_url, init) => {
          payloads.push(JSON.parse(String(init?.body)));
          return finalResponse('Tool indisponível no momento.');
        }),
    );
    const model = getAiModel('local-llama3-fast', 0, 'ada41:unavailable', {
      toolContext: {
        tenantId: 'tenant-ada41',
        allowedTools: ['ada41_unavailable_tool'],
        grantedPermissions: [],
      },
    });
    const result = await model.invoke([new HumanMessage('Use a tool')]);
    expect(payloads[0].tools).toBeUndefined();
    expect(executeSpy).not.toHaveBeenCalled();
    expect(result.content).toBe('Tool indisponível no momento.');
  });

  it('rejeita toolContext com tenant divergente do contexto autenticado', async () => {
    const fetchMock = vi.fn(async () => finalResponse('não deveria chamar'));
    vi.stubGlobal('fetch', fetchMock);
    const model = getAiModel('local-llama3-fast', 0, 'ada41:tenant', {
      toolContext: { tenantId: 'tenant-b', allowedTools: [], grantedPermissions: [] },
    });
    await expect(
      requestContext.run({ tenantId: 'tenant-a' }, () => model.invoke([new HumanMessage('oi')])),
    ).rejects.toThrow(/diverge do tenant autenticado/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('impõe teto duro de rodadas de tool calling mesmo com maxToolRounds abusivo', async () => {
    toolRegistry.registerTool({
      name: 'ada41_loop_tool',
      description: 'Tool de loop.',
      parameters: { type: 'object', properties: {} },
      execute: vi.fn(async () => ({ ok: true })),
    });
    const fetchMock = vi.fn(async () => toolCallResponse('ada41_loop_tool', '{}'));
    vi.stubGlobal('fetch', fetchMock);
    const model = getAiModel('local-llama3-fast', 0, 'ada41:loop', {
      maxToolRounds: 100,
      toolContext: {
        tenantId: 'tenant-ada41',
        allowedTools: ['ada41_loop_tool'],
        grantedPermissions: [],
      },
    });
    await expect(model.invoke([new HumanMessage('loop')])).rejects.toThrow(
      /Limite de rodadas de tool calling \(10\)/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(10);
  it('deadline global: conclui dentro do prazo e resolve default/clamps seguros', async () => {
    vi.stubEnv('AI_GATEWAY_DEADLINE_MS', undefined);
    expect(resolveGatewayDeadlineMs()).toBe(DEFAULT_GATEWAY_DEADLINE_MS);
    expect(resolveGatewayDeadlineMs(Number.NaN)).toBe(DEFAULT_GATEWAY_DEADLINE_MS);
    expect(resolveGatewayDeadlineMs(0)).toBe(DEFAULT_GATEWAY_DEADLINE_MS);
    expect(resolveGatewayDeadlineMs(Number.MAX_SAFE_INTEGER)).toBe(MAX_GATEWAY_DEADLINE_MS);
    vi.stubEnv('AI_GATEWAY_DEADLINE_MS', '999999999');
    expect(resolveGatewayDeadlineMs()).toBe(MAX_GATEWAY_DEADLINE_MS);
    vi.stubEnv('AI_GATEWAY_DEADLINE_MS', 'invalido');
    expect(resolveGatewayDeadlineMs()).toBe(DEFAULT_GATEWAY_DEADLINE_MS);
      vi.fn(async () =>
        jsonResponse({
          model: 'litellm/local',
          choices: [{ message: { content: 'dentro do prazo' } }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      ),
    const model = getAiModel('local-llama3-fast', 0, 'deadline:ok', { deadlineMs: 5_000 });
    await expect(model.invoke([new HumanMessage('oi')])).resolves.toMatchObject({
      content: 'dentro do prazo',
  it('deadline global: provider travado aborta com erro explícito, sem fallback infinito', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
    const model = getAiModel('local-llama3-fast', 0, 'deadline:provider', { deadlineMs: 25 });
    await expect(model.invoke([new HumanMessage('oi')])).rejects.toThrow(
      /Deadline global do gateway de IA excedido \(25ms\)/,
    expect(fetchMock).toHaveBeenCalledTimes(1);
  it('deadlineAt da rota já estourado rejeita 504 sem chamar provider (reparo não reinicia)', async () => {
    const fetchMock = vi.fn();
    const model = getAiModel('local-llama3-fast', 0, 'deadline:rota-estourada', {
      deadlineMs: 5_000,
      deadlineAt: Date.now() - 1,
    await expect(model.invoke([new HumanMessage('oi')])).rejects.toThrow(
      /Deadline global do gateway de IA excedido antes de iniciar nova chamada/,
  it('deadlineAt da rota limita a invocação ao restante, não ao deadlineMs pedido', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
    const model = getAiModel('local-llama3-fast', 0, 'deadline:rota-restante', {
      deadlineMs: 60_000,
      deadlineAt: Date.now() + 25,
    await expect(model.invoke([new HumanMessage('oi')])).rejects.toThrow(
      /Deadline global do gateway de IA excedido \(\d+ms\)/,
    expect(fetchMock).toHaveBeenCalledTimes(1);
  it('deadline global: tool travada estoura o prazo total e não inicia nova rodada', async () => {
    const executeSpy = vi.fn(async () => new Promise<never>(() => {}));
      name: 'deadline_hanging_tool',
      description: 'Tool que nunca retorna.',
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        model: 'litellm/local',
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'call_deadline_tool',
                  type: 'function',
                  function: { name: 'deadline_hanging_tool', arguments: '{}' },
                },
              ],
            },
          },
        ],
      }),
    const model = getAiModel('local-llama3-fast', 0, 'deadline:tool', {
      deadlineMs: 50,
      sessionId: 'session-deadline-tool',
        tenantId: 'tenant-deadline',
        allowedTools: ['deadline_hanging_tool'],
    await expect(model.invoke([new HumanMessage('execute')])).rejects.toThrow(
      /Deadline global do gateway de IA excedido \(50ms\)/,
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  it('signal do chamador chega à tool e aborta execução cooperativa', async () => {
    const executeSpy = vi.fn(
      async (_args: Record<string, unknown>, ctx: { signal?: AbortSignal }) =>
        new Promise((resolve) => {
          const done = () => resolve({ aborted: ctx.signal?.aborted ?? false });
          if (ctx.signal?.aborted) return done();
          ctx.signal?.addEventListener('abort', done, { once: true });
          setTimeout(done, 300);
      name: 'caller_signal_tool',
      description: 'Tool cooperativa.',
      execute: executeSpy as never,
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () =>
        jsonResponse({
          model: 'litellm/local',
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: 'call_signal',
                    type: 'function',
                    function: { name: 'caller_signal_tool', arguments: '{}' },
                  },
                ],
              },
            },
          ],
      )
      .mockImplementationOnce(async (_url, init) => {
        payloads.push(JSON.parse(String(init?.body)));
        return jsonResponse({
          model: 'litellm/local',
          choices: [{ message: { content: 'fim' } }],
        });
      });
    const controller = new AbortController();
    const model = getAiModel('local-llama3-fast', 0, 'signal:caller', {
      signal: controller.signal,
      sessionId: 'session-caller-signal',
        tenantId: 'tenant-signal',
        allowedTools: ['caller_signal_tool'],
    const pending = model.invoke([new HumanMessage('execute')]);
    await vi.waitFor(() => expect(executeSpy).toHaveBeenCalledTimes(1));
    controller.abort();
    // Engine rejeita com ToolAbortedError ao abortar o chamador: invoke não finge sucesso.
    await expect(pending).rejects.toThrow(/abort/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(payloads).toHaveLength(0);
  it('signal do chamador aborta fetch do provider em curso, sem sucesso nem fallback', async () => {
    let fetchSignal: AbortSignal | undefined;
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      fetchSignal = init?.signal ?? undefined;
      return new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(
          () =>
            resolve(
              jsonResponse({
                model: 'litellm/local',
                choices: [{ message: { content: 'tarde demais' } }],
              }),
            ),
          200,
        );
        fetchSignal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          },
          { once: true },
        );
      });
    const controller = new AbortController();
    const model = getAiModel('local-llama3-fast', 0, 'signal:provider', {
      signal: controller.signal,
      deadlineMs: 5_000,
    const pending = model.invoke([new HumanMessage('oi')]);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller.abort();
    await expect(pending).rejects.toThrow(/abort/i);
    expect(fetchSignal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  it('preserva teto MAX_TOOL_ROUNDS mesmo com maxToolRounds abusivo', async () => {
      name: 'deadline_rounds_tool',
      description: 'Tool de rodadas.',
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls++;
      return jsonResponse({
        model: 'litellm/local',
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: `call_round_${calls}`,
                  type: 'function',
                  function: { name: 'deadline_rounds_tool', arguments: '{}' },
                },
              ],
            },
          },
        ],
      });
    const model = getAiModel('local-llama3-fast', 0, 'deadline:rounds', {
      deadlineMs: 5_000,
      maxToolRounds: 999,
      sessionId: 'session-deadline-rounds',
        tenantId: 'tenant-deadline',
        allowedTools: ['deadline_rounds_tool'],
    await expect(model.invoke([new HumanMessage('execute')])).rejects.toThrow(
      new RegExp(`Limite de rodadas de tool calling \\(${MAX_TOOL_ROUNDS}\\) excedido`),
    expect(fetchMock).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS);
    expect(executeSpy).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS - 1);
  });
});
