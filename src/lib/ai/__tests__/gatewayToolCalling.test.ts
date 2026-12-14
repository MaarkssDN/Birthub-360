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

import { toolEngine } from '../../voice-runtime/ToolEngine.js';
import * as budgetModule from '../budget.js';
import { __resetLatencyCacheForTests } from '../gateway/dynamic-routing.js';
import { __resetCircuitBreakerForTests, getAiModel } from '../gateway.js';
import { registerAiTool } from '../tools/executor.js';
import { ToolTimeoutError, toolRegistry } from '../tools/registry.js';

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

  it('bloqueia execução se o modelo tentar invocar tool não autorizada para o tenant (fail-closed)', async () => {
    const adminSpy = vi.fn(async () => ({ leaked: true }));
    toolRegistry.registerTool({
      name: 'b08_forbidden_tool',
      description: 'Tool restrita.',
      parameters: { type: 'object', properties: {} },
      execute: adminSpy,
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
                    id: 'call_forbidden',
                    type: 'function',
                    function: { name: 'b08_forbidden_tool', arguments: '{}' },
                  },
                ],
              },
            },
          ],
        });
      })
      .mockImplementationOnce(async (_url, init) => {
        capturedPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse({
          model: 'litellm/local',
          choices: [{ message: { content: 'Não tenho acesso a essa ferramenta.' } }],
        });
      });
    vi.stubGlobal('fetch', fetchMock);

    const model = getAiModel('local-llama3-fast', 0, 'b08:authz', {
      sessionId: 'session-b08-deny',
      toolContext: {
        tenantId: 'tenant-b08',
        allowedTools: [],
        grantedPermissions: [],
      },
    });

    // Fail-closed: a tool NÃO executa; o erro tipado volta ao modelo como
    // mensagem role:'tool' (sem derrubar o invoke) e nada vaza na resposta.
    const result = await model.invoke([new HumanMessage('Execute tool restrita')]);
    expect(adminSpy).not.toHaveBeenCalled();
    expect(result.content).toBe('Não tenho acesso a essa ferramenta.');
    const secondMessages = capturedPayloads[1].messages as Array<Record<string, unknown>>;
    const toolMessage = secondMessages.find((m) => m.role === 'tool');
    expect(toolMessage).toMatchObject({
      tool_call_id: 'call_forbidden',
      name: 'b08_forbidden_tool',
    });
    expect(JSON.parse(String(toolMessage?.content))).toEqual({
      error: {
        code: 'tool_not_authorized',
        tool: 'b08_forbidden_tool',
        message: "Tool 'b08_forbidden_tool' is not authorized for this session.",
      },
    });
  });

  it('Fatia 1 Ada: não anuncia tool indisponível (isAvailable) nem executa args fora do argsSchema', async () => {
    const downSpy = vi.fn(async () => ({ ok: true }));
    registerAiTool({
      name: 'ada_downstream_down',
      description: 'Backend fora do ar.',
      parameters: { type: 'object', properties: {} },
      isAvailable: async () => false,
      execute: downSpy,
    });
    const strictSpy = vi.fn(async () => ({ ok: true }));
    registerAiTool({
      name: 'ada_strict_lookup',
      description: 'Lookup com schema estrito.',
      parameters: {
        type: 'object',
        properties: { leadId: { type: 'string' } },
        required: ['leadId'],
      },
      argsSchema: z.object({ leadId: z.string().min(1) }),
      execute: strictSpy,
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
                    id: 'call_strict_bad',
                    type: 'function',
                    function: {
                      name: 'ada_strict_lookup',
                      arguments: JSON.stringify({ leadId: 42 }),
                    },
                  },
                  {
                    id: 'call_down',
                    type: 'function',
                    function: { name: 'ada_downstream_down', arguments: '{}' },
                  },
                  {
                    id: 'call_bad_json',
                    type: 'function',
                    function: { name: 'ada_strict_lookup', arguments: '{leadId:' },
                  },
                ],
              },
            },
          ],
        });
      })
      .mockImplementationOnce(async (_url, init) => {
        capturedPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse({
          model: 'litellm/local',
          choices: [{ message: { content: 'Não consegui consultar agora.' } }],
        });
      });
    vi.stubGlobal('fetch', fetchMock);

    const model = getAiModel('local-llama3-fast', 0, 'ada:fatia1', {
      sessionId: 'session-ada-fatia1',
      toolContext: {
        tenantId: 'tenant-ada',
        allowedTools: ['ada_downstream_down', 'ada_strict_lookup'],
        grantedPermissions: [],
      },
    });

    const result = await model.invoke([new HumanMessage('Consulte o lead')]);

    // Catálogo: só a tool disponível é anunciada (B-08), mesmo allowlistada.
    const announced = (capturedPayloads[0].tools as Array<{ function: { name: string } }>).map(
      (t) => t.function.name,
    );
    expect(announced).toEqual(['ada_strict_lookup']);
    // Nenhuma das três chamadas executou a tool; cada erro voltou tipado e
    // uma falha não matou as demais nem a resposta final.
    expect(strictSpy).not.toHaveBeenCalled();
    expect(downSpy).not.toHaveBeenCalled();
    expect(result.content).toBe('Não consegui consultar agora.');
    const secondMessages = capturedPayloads[1].messages as Array<Record<string, unknown>>;
    const codes = secondMessages
      .filter((m) => m.role === 'tool')
      .map((m) => JSON.parse(String(m.content)).error.code);
    expect(codes).toEqual(['invalid_arguments', 'tool_unavailable', 'invalid_arguments_json']);
  });

  it('R2 Silas: orçamento reverificado antes da rodada extra de tool calling', async () => {
    const executeSpy = vi.fn(async () => ({ ok: true }));
    toolRegistry.registerTool({
      name: 'ada_budget_probe',
      description: 'Probe de orçamento.',
      parameters: { type: 'object', properties: {} },
      execute: executeSpy,
    });
    // 1ª verificação (antes do invoke) passa; a da 2ª rodada bloqueia.
    const budgetSpy = vi
      .spyOn(budgetModule, 'assertAiBudgetNotExceeded')
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('AI monthly budget exceeded'));
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        model: 'litellm/local',
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'call_budget',
                  type: 'function',
                  function: { name: 'ada_budget_probe', arguments: '{}' },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const model = getAiModel('local-llama3-fast', 0, 'ada:r2', {
      sessionId: 'session-ada-r2',
      toolContext: {
        tenantId: 'tenant-ada',
        allowedTools: ['ada_budget_probe'],
        grantedPermissions: [],
      },
    });
    await expect(model.invoke([new HumanMessage('Use a tool')])).rejects.toThrow(/budget exceeded/);
    expect(budgetSpy).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(executeSpy).toHaveBeenCalledOnce();
  });

  it('Sonar908: erros tipados not_found/timeout/genérico e args não-objeto voltam ao modelo', async () => {
    toolRegistry.registerTool({
      name: 'ada_timeout_tool',
      description: 'Estoura timeout.',
      parameters: { type: 'object', properties: {} },
      execute: vi.fn(async () => {
        throw new ToolTimeoutError('ada_timeout_tool', 15000);
      }),
    });
    toolRegistry.registerTool({
      name: 'ada_generic_fail',
      description: 'Falha genérica.',
      parameters: { type: 'object', properties: {} },
      execute: vi.fn(async () => {
        throw new Error('boom interno');
      }),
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
                    id: 'c1',
                    type: 'function',
                    function: { name: 'ada_missing_tool', arguments: '{}' },
                  },
                  {
                    id: 'c2',
                    type: 'function',
                    function: { name: 'ada_timeout_tool', arguments: '{}' },
                  },
                  {
                    id: 'c3',
                    type: 'function',
                    function: { name: 'ada_generic_fail', arguments: '[1,2]' },
                  },
                  {
                    id: 'c4',
                    type: 'function',
                    function: { name: 'ada_generic_fail', arguments: '{}' },
                  },
                ],
              },
            },
          ],
        });
      })
      .mockImplementationOnce(async (_url, init) => {
        capturedPayloads.push(JSON.parse(String(init?.body)));
        return jsonResponse({
          model: 'litellm/local',
          choices: [{ message: { content: 'Sem acesso às ferramentas.' } }],
        });
      });
    vi.stubGlobal('fetch', fetchMock);
    const model = getAiModel('local-llama3-fast', 0, 'ada:sonar908', {
      sessionId: 'session-ada-sonar908',
      toolContext: {
        tenantId: 'tenant-ada',
        allowedTools: ['ada_missing_tool', 'ada_timeout_tool', 'ada_generic_fail'],
        grantedPermissions: [],
      },
    });
    const result = await model.invoke([new HumanMessage('Use as tools')]);
    expect(result.content).toBe('Sem acesso às ferramentas.');
    const codes = (capturedPayloads[1].messages as Array<Record<string, unknown>>)
      .filter((m) => m.role === 'tool')
      .map((m) => JSON.parse(String(m.content)).error.code);
    expect(codes).toEqual([
      'tool_not_found',
      'tool_timeout',
      'invalid_arguments_json',
      'tool_execution_failed',
    ]);
  });

  it('Sonar908: limite de rodadas de tool calling excedido falha fechado', async () => {
    toolRegistry.registerTool({
      name: 'ada_loop_tool',
      description: 'Loop.',
      parameters: { type: 'object', properties: {} },
      execute: vi.fn(async () => ({ ok: true })),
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
                    id: 'c_loop',
                    type: 'function',
                    function: { name: 'ada_loop_tool', arguments: '{}' },
                  },
                ],
              },
            },
          ],
        }),
      ),
    );
    const model = getAiModel('local-llama3-fast', 0, 'ada:sonar908-loop', {
      sessionId: 'session-ada-loop',
      maxToolRounds: 1,
      toolContext: {
        tenantId: 'tenant-ada',
        allowedTools: ['ada_loop_tool'],
        grantedPermissions: [],
      },
    });
    await expect(model.invoke([new HumanMessage('Loop')])).rejects.toThrow(/Limite de rodadas/);
  });
});
