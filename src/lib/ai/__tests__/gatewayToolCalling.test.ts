import { HumanMessage } from '@langchain/core/messages';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { toolRegistry } from '../tools/registry.js';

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
});
