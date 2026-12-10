import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../voice-runtime/HttpToolExecutor.js', () => ({ executeHttpTool: vi.fn() }));
vi.mock('../repositories/agentRepository.js', () => ({ getAgent: vi.fn() }));
vi.mock('./settingService.js', () => ({ getAiConsent: vi.fn() }));

import type { StudioEdge, StudioNode } from '../../studio/types.js';
import { executeHttpTool } from '../../voice-runtime/HttpToolExecutor.js';
import * as agentRepository from '../repositories/agentRepository.js';
import { getAiConsent } from './settingService.js';
import {
  advanceDeterministicNode,
  executeToolNodeAsync,
  hasResolvableTransfer,
  loadAgentKnowledgeDocuments,
  skipUnresolvableHumanHandoff,
  validateRuntimeCompatibility,
} from './workflowRuntimeNodes.js';
import {
  RUNTIME_KNOWLEDGE_DOCS_VAR,
  RUNTIME_TENANT_ID_VAR,
  RUNTIME_VOICE_OVERRIDE_VAR,
  type RuntimeEdge,
  type RuntimeNode,
  type WorkflowRuntimeState,
} from './workflowRuntimeShared.js';

const mockHttp = vi.mocked(executeHttpTool);
const mockConsent = vi.mocked(getAiConsent);
const mockGetAgent = vi.mocked(agentRepository.getAgent);
const GRANTED = { granted: true, grantedAt: null, revokedAt: null, grantedByUserId: null };

function sNode(id: string, type: string, config: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, config },
  } as unknown as StudioNode;
}
function sEdge(id: string, source: string, target: string, handle?: string, fallback = false) {
  return {
    id,
    source,
    target,
    sourceHandle: handle,
    data: { isFallback: fallback },
  } as unknown as StudioEdge;
}
function rEdge(
  id: string,
  source: string,
  target: string,
  handle: string | null = null,
  extra: Partial<RuntimeEdge> = {},
): RuntimeEdge {
  return { id, source, target, sourceHandle: handle, isFallback: false, priority: 0, ...extra };
}
function rNode(
  id: string,
  type: RuntimeNode['type'],
  config: RuntimeNode['config'] = {},
): RuntimeNode {
  return { id, type, config };
}
function state(
  edges: RuntimeEdge[] = [],
  variables: Record<string, string> = {},
): WorkflowRuntimeState {
  return {
    workflowId: 'wf',
    version: 1,
    currentNodeId: null,
    variables,
    preferredProvider: 'GoogleGemini',
    retries: {},
    ended: false,
    nodes: [],
    edges,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('validateRuntimeCompatibility', () => {
  it('accepts a minimal valid graph', () => {
    expect(
      validateRuntimeCompatibility(
        [sNode('s', 'start'), sNode('e', 'end')],
        [sEdge('1', 's', 'e')],
      ),
    ).toEqual([]);
  });

  it('rejects nodes without a type or with an unknown type', () => {
    const issues = validateRuntimeCompatibility([sNode('a', ''), sNode('b', 'bogus')], []);
    expect(issues.map((i) => i.id)).toEqual([
      'err-runtime-unsupported-a',
      'err-runtime-unsupported-b',
    ]);
    expect(issues[0].message).toContain('não possui um tipo executável');
    expect(issues[1].message).toContain('Executor de produção indisponível');
  });

  it('rejects fan-out on non-conditional nodes but allows it on conditional ones and end', () => {
    const issues = validateRuntimeCompatibility(
      [sNode('p', 'prompt')],
      [sEdge('1', 'p', 'x'), sEdge('2', 'p', 'y')],
    );
    expect(issues.map((i) => i.id)).toContain('err-runtime-fanout-p');
    const ok = validateRuntimeCompatibility(
      [sNode('q', 'question', {}), sNode('en', 'end')],
      [
        sEdge('1', 'q', 'x', 'out-0'),
        sEdge('2', 'q', 'y', 'out-1'),
        sEdge('3', 'en', 'x'),
        sEdge('4', 'en', 'y'),
      ],
    );
    expect(ok.find((i) => i.id.includes('fanout'))).toBeUndefined();
  });

  it('rejects unsupported llm provider and tool method', () => {
    const issues = validateRuntimeCompatibility(
      [
        sNode('l', 'llm', { provider: 'Cohere' }),
        sNode('t', 'tool', { method: 'trace' }),
        sNode('t2', 'tool', {}),
      ],
      [],
    );
    expect(issues.map((i) => i.id)).toEqual([
      'err-runtime-provider-l',
      'err-runtime-tool-method-t',
    ]);
    expect(validateRuntimeCompatibility([sNode('l', 'llm', { provider: 'openai' })], [])).toEqual(
      [],
    );
  });

  it('validates condition: natural language, operator and branch edges', () => {
    const issues = validateRuntimeCompatibility(
      [sNode('c', 'condition', { naturalLanguageCheck: 'true', operator: 'weird' })],
      [sEdge('1', 'c', 'x', 'out-0')],
    );
    expect(issues.map((i) => i.id)).toEqual([
      'err-runtime-nl-condition-c',
      'err-runtime-condition-operator-c',
      'err-runtime-condition-edges-c',
    ]);
    expect(
      validateRuntimeCompatibility(
        [sNode('c', 'condition', { operator: 'regex' })],
        [sEdge('1', 'c', 'x', 'out-0'), sEdge('2', 'c', 'y', 'out-1')],
      ),
    ).toEqual([]);
  });

  it('validates question: branch edges and invalid regex', () => {
    const issues = validateRuntimeCompatibility(
      [sNode('q', 'question', { validationRegex: '(' })],
      [],
    );
    expect(issues.map((i) => i.id)).toEqual([
      'err-runtime-question-edges-q',
      'err-runtime-question-regex-q',
    ]);
    expect(
      validateRuntimeCompatibility(
        [sNode('q', 'question', { validationRegex: '^\\d+$' })],
        [sEdge('1', 'q', 'x', 'out-0'), sEdge('2', 'q', 'y', 'out-1')],
      ),
    ).toEqual([]);
  });

  it('validates switch edges: bad handle is rejected, fallback and out-N accepted', () => {
    const bad = validateRuntimeCompatibility(
      [sNode('w', 'switch')],
      [sEdge('e1', 'w', 'x', 'left')],
    );
    expect(bad.map((i) => i.id)).toEqual(['err-runtime-switch-edge-e1']);
    const ok = validateRuntimeCompatibility(
      [sNode('w', 'switch')],
      [sEdge('e1', 'w', 'x', 'out-0'), sEdge('e2', 'w', 'y', undefined, true)],
    );
    expect(ok).toEqual([]);
  });
});

describe('advanceDeterministicNode', () => {
  it('llm sets preferred provider when mapped and keeps it otherwise', () => {
    const s = state([rEdge('e', 'n', 'next')]);
    expect(advanceDeterministicNode(s, rNode('n', 'llm', { provider: 'Anthropic' }))).toBe('next');
    expect(s.preferredProvider).toBe('Claude');
    advanceDeterministicNode(s, rNode('n', 'llm', { provider: 'unknown' }));
    expect(s.preferredProvider).toBe('Claude');
  });

  it('returns null when there is no outgoing edge, and default edge for other types', () => {
    expect(advanceDeterministicNode(state(), rNode('n', 'llm'))).toBeNull();
    expect(advanceDeterministicNode(state([rEdge('e', 'n', 't')]), rNode('n', 'start'))).toBe('t');
  });

  describe('memory', () => {
    const edges = [rEdge('e', 'm', 'next')];
    it('sets a rendered variable', () => {
      const s = state(edges, { who: 'Ana' });
      advanceDeterministicNode(
        s,
        rNode('m', 'memory', { variableName: 'greet', variableValue: 'Oi {{who}}' }),
      );
      expect(s.variables.greet).toBe('Oi Ana');
    });
    it('resets all variables', () => {
      const s = state(edges, { a: '1', b: '2' });
      expect(
        advanceDeterministicNode(s, rNode('m', 'memory', { operation: 'Reset Session' })),
      ).toBe('next');
      expect(s.variables).toEqual({});
    });
    it('deletes a variable using every alias', () => {
      for (const operation of ['delete variable', 'remove variable', 'delete']) {
        const s = state(edges, { a: '1', b: '2' });
        advanceDeterministicNode(s, rNode('m', 'memory', { operation, variableName: 'a' }));
        expect(s.variables).toEqual({ b: '2' });
      }
    });
    it('is a no-op without a variable name', () => {
      const s = state(edges, { a: '1' });
      advanceDeterministicNode(s, rNode('m', 'memory', { variableValue: 'x' }));
      expect(s.variables).toEqual({ a: '1' });
    });
  });

  describe('condition', () => {
    const edges = [rEdge('t', 'c', 'yes', 'out-0'), rEdge('f', 'c', 'no', 'out-1')];
    const run = (config: Record<string, unknown>, vars: Record<string, string>) =>
      advanceDeterministicNode(
        state(edges, vars),
        rNode('c', 'condition', config as RuntimeNode['config']),
      );

    it.each([
      [{ variable: 'x', value: 'ABC' }, { x: ' abc ' }, 'yes'],
      [{ variable: 'x', operator: 'equals', value: 'b' }, { x: 'a' }, 'no'],
      [{ variable: 'x', operator: 'not_equals', value: 'b' }, { x: 'a' }, 'yes'],
      [{ variable: 'x', operator: 'contains', value: 'ell' }, { x: 'Hello' }, 'yes'],
      [{ variable: 'x', operator: 'not_contains', value: 'ell' }, { x: 'Hello' }, 'no'],
      [{ variable: 'x', operator: 'exists' }, { x: ' v ' }, 'yes'],
      [{ variable: 'x', operator: 'exists' }, {}, 'no'],
      [{ variable: 'x', operator: 'not_exists' }, { x: '  ' }, 'yes'],
      [{ variable: 'x', operator: 'regex', value: '^\\d{3}$' }, { x: '123' }, 'yes'],
      [{ variable: 'x', operator: 'regex', value: '^\\d{3}$' }, { x: 'abc' }, 'no'],
      [{ variable: 'x', operator: 'regex', value: '(' }, { x: 'abc' }, 'no'],
      [{ variable: 'x', operator: 'bogus', value: 'a' }, { x: 'a' }, 'no'],
      [{ variable: 'x', value: '{{y}}' }, { x: 'z', y: 'Z' }, 'yes'],
    ])('%j with %j -> %s', (config, vars, expected) => {
      expect(run(config, vars)).toBe(expected);
    });

    it('falls back to a fallback edge when the handle is missing, null if none', () => {
      const fb = state([rEdge('f', 'c', 'fb', null, { isFallback: true })]);
      expect(
        advanceDeterministicNode(fb, rNode('c', 'condition', { variable: 'x', value: 'a' })),
      ).toBe('fb');
      expect(advanceDeterministicNode(state(), rNode('c', 'condition', {}))).toBeNull();
    });
  });

  describe('switch', () => {
    const edges = [
      rEdge('a', 'w', 'first', 'out-0'),
      rEdge('b', 'w', 'second', 'out-2'),
      rEdge('f', 'w', 'fb', null, { isFallback: true }),
    ];
    const cfg = { variableToCheck: 'v', path0: 'Sim', path2: 'Talvez', other: 'x', pathX: 'y' };
    it('routes to the matching path, case-insensitively', () => {
      expect(advanceDeterministicNode(state(edges, { v: 'sim' }), rNode('w', 'switch', cfg))).toBe(
        'first',
      );
      expect(
        advanceDeterministicNode(state(edges, { v: ' TALVEZ ' }), rNode('w', 'switch', cfg)),
      ).toBe('second');
    });
    it('uses the fallback edge when nothing matches, and null without one', () => {
      expect(advanceDeterministicNode(state(edges, { v: 'nao' }), rNode('w', 'switch', cfg))).toBe(
        'fb',
      );
      expect(
        advanceDeterministicNode(
          state([rEdge('a', 'w', 'first', 'out-0')], { v: 'nao' }),
          rNode('w', 'switch', cfg),
        ),
      ).toBeNull();
    });
  });

  describe('knowledge', () => {
    const docs = [
      {
        id: 'd1',
        name: 'Preços',
        content: 'O plano premium custa 99 reais por mês e inclui suporte prioritário.',
      },
      { id: 'd2', name: 'Outro', content: 'Horário de atendimento das 9h às 18h.' },
    ];
    const edges = [rEdge('e', 'k', 'next')];
    it('stores low-confidence results when there are no documents (never fabricates)', () => {
      const s = state(edges, { lastUserText: 'quanto custa o plano premium' });
      expect(advanceDeterministicNode(s, rNode('k', 'knowledge', {}))).toBe('next');
      expect(s.variables.knowledge_is_low_confidence).toBe('true');
      expect(s.variables.knowledge_k_is_low_confidence).toBe('true');
      expect(s.variables.knowledge_result).toBe(s.variables.knowledge_k_result);
    });
    it('filters the pool by database name and honors an extra minScoreThreshold', () => {
      const s = state(edges, {
        lastUserText: 'plano premium custa quanto',
        [RUNTIME_KNOWLEDGE_DOCS_VAR]: JSON.stringify(docs),
      });
      advanceDeterministicNode(s, rNode('k', 'knowledge', { database: 'preços' }));
      expect(s.variables.knowledge_document).not.toBe('Outro');
      advanceDeterministicNode(s, rNode('k2', 'knowledge', { database: 'inexistente' }));
      expect(s.variables.knowledge_k2_is_low_confidence).toBe('true');
      advanceDeterministicNode(s, rNode('k3', 'knowledge', { minScoreThreshold: 2 }));
      expect(s.variables.knowledge_k3_is_low_confidence).toBe('true');
    });
  });

  describe('voice', () => {
    const edges = [rEdge('e', 'v', 'next')];
    it('sets the override for a known Twilio voice and clears it when unmapped', () => {
      const s = state(edges);
      advanceDeterministicNode(
        s,
        rNode('v', 'voice', { provider: 'Polly', voiceId: 'camila', language: 'pt-BR' }),
      );
      expect(JSON.parse(s.variables[RUNTIME_VOICE_OVERRIDE_VAR])).toEqual({
        voice: 'Polly.Camila',
        language: 'pt-BR',
      });
      expect(
        advanceDeterministicNode(
          s,
          rNode('v', 'voice', { provider: 'ElevenLabs', voiceId: 'Rachel_pt_BR' }),
        ),
      ).toBe('next');
      expect(s.variables[RUNTIME_VOICE_OVERRIDE_VAR]).toBeUndefined();
    });
  });
});

describe('executeToolNodeAsync', () => {
  const tool = (config: Record<string, unknown> = {}) =>
    rNode('t1', 'tool', config as RuntimeNode['config']);
  const base = () =>
    state([], { [RUNTIME_TENANT_ID_VAR]: 'org-1', name: 'Ana', tool_error: 'old' });

  it('records the success path and clears a previous error', async () => {
    mockConsent.mockResolvedValue(GRANTED);
    mockHttp.mockResolvedValue({ ok: true, status: 200, body: '{"a":1}' } as never);
    const s = base();
    await executeToolNodeAsync(
      s,
      tool({
        method: 'POST',
        endpoint: 'https://x.test/{{name}}',
        headers: '{"Authorization":"Bearer {{name}}","n":1}',
        bodyPayload: '{"who":"{{name}}"}',
        timeoutMs: 1000,
        retryLimit: 1,
      }),
    );
    expect(mockHttp).toHaveBeenCalledWith({
      method: 'POST',
      endpoint: 'https://x.test/Ana',
      headers: { Authorization: 'Bearer Ana' },
      bodyPayload: '{"who":"Ana"}',
      timeoutMs: 1000,
      retryLimit: 1,
    });
    expect(s.variables).toMatchObject({
      tool_ok: 'true',
      tool_status: '200',
      tool_result: '{"a":1}',
      tool_t1_ok: 'true',
      tool_t1_result: '{"a":1}',
    });
    expect(s.variables.tool_error).toBeUndefined();
  });

  it('defaults method/status/body and passes a non-string payload through', async () => {
    mockConsent.mockResolvedValue(GRANTED);
    mockHttp.mockResolvedValue({ ok: true } as never);
    const s = base();
    await executeToolNodeAsync(
      s,
      tool({ endpoint: 'https://x.test', bodyPayload: { a: 1 }, headers: { H: 'v' } }),
    );
    expect(mockHttp.mock.calls[0][0]).toMatchObject({
      method: 'GET',
      bodyPayload: { a: 1 },
      headers: { H: 'v' },
      timeoutMs: undefined,
    });
    expect(s.variables.tool_status).toBe('');
    expect(s.variables.tool_result).toBe('');
  });

  it.each([[''], ['not json'], ['[1]'], ['null']])(
    'ignores unusable headers %j',
    async (headers) => {
      mockConsent.mockResolvedValue(GRANTED);
      mockHttp.mockResolvedValue({ ok: true } as never);
      await executeToolNodeAsync(base(), tool({ endpoint: 'e', headers }));
      expect(mockHttp.mock.calls[0][0].headers).toEqual({});
    },
  );

  it('writes tool_<id>_error and the fallback variables when the HTTP call fails', async () => {
    mockConsent.mockResolvedValue(GRANTED);
    mockHttp.mockResolvedValue({ ok: false, error: 'timeout' } as never);
    const s = base();
    s.variables.tool_result = 'stale';
    await executeToolNodeAsync(s, tool({ endpoint: 'https://x.test' }));
    expect(s.variables).toMatchObject({
      tool_ok: 'false',
      tool_status: 'timeout',
      tool_error: 'timeout',
      tool_t1_ok: 'false',
      tool_t1_error: 'timeout',
    });
    expect(s.variables.tool_result).toBeUndefined();
  });

  it('uses unknown_error when a failed result has no error reason', async () => {
    mockConsent.mockResolvedValue(GRANTED);
    mockHttp.mockResolvedValue({ ok: false } as never);
    const s = base();
    await executeToolNodeAsync(s, tool({ endpoint: 'https://x.test' }));
    expect(s.variables.tool_t1_error).toBe('unknown_error');
  });

  it('never calls the endpoint without tenant consent', async () => {
    mockConsent.mockResolvedValue({ ...GRANTED, granted: false });
    const s = base();
    await executeToolNodeAsync(s, tool({ endpoint: 'https://x.test' }));
    expect(mockHttp).not.toHaveBeenCalled();
    expect(s.variables.tool_t1_error).toBe('consent_not_granted');
    expect(mockConsent).toHaveBeenCalledWith('org-1');
  });

  it('fails closed when the consent lookup throws (Error and non-Error)', async () => {
    for (const err of [new Error('db down'), 'boom']) {
      mockConsent.mockRejectedValueOnce(err);
      const s = base();
      await executeToolNodeAsync(s, tool({ endpoint: 'https://x.test' }));
      expect(s.variables.tool_t1_error).toBe('consent_check_unavailable');
      expect(s.variables.tool_t1_ok).toBe('false');
    }
    expect(mockHttp).not.toHaveBeenCalled();
  });
});

describe('loadAgentKnowledgeDocuments', () => {
  it('returns the configured knowledge array, scoped by tenant', async () => {
    mockGetAgent.mockResolvedValue({
      configuration: { knowledge: [{ id: 'd', name: 'n', content: 'c' }] },
    } as never);
    await expect(loadAgentKnowledgeDocuments('org', 'ag')).resolves.toHaveLength(1);
    expect(mockGetAgent).toHaveBeenCalledWith('ag', 'org');
  });
  it('returns [] for a missing agent, invalid knowledge or null configuration', async () => {
    mockGetAgent.mockResolvedValueOnce(null as never);
    await expect(loadAgentKnowledgeDocuments('org', 'ag')).resolves.toEqual([]);
    mockGetAgent.mockResolvedValueOnce({ configuration: { knowledge: 'x' } } as never);
    await expect(loadAgentKnowledgeDocuments('org', 'ag')).resolves.toEqual([]);
    mockGetAgent.mockResolvedValueOnce({ configuration: null } as never);
    await expect(loadAgentKnowledgeDocuments('org', 'ag')).resolves.toEqual([]);
  });
  it('returns [] when the repository throws', async () => {
    mockGetAgent.mockRejectedValueOnce(new Error('x'));
    await expect(loadAgentKnowledgeDocuments('org', 'ag')).resolves.toEqual([]);
    mockGetAgent.mockRejectedValueOnce('str');
    await expect(loadAgentKnowledgeDocuments('org', 'ag')).resolves.toEqual([]);
  });
});

describe('human_handoff helpers', () => {
  it('hasResolvableTransfer depends on fallbackNumber', () => {
    expect(
      hasResolvableTransfer(rNode('h', 'human_handoff', { fallbackNumber: '+5511999999999' })),
    ).toBe(true);
    expect(hasResolvableTransfer(rNode('h', 'human_handoff', { fallbackNumber: '  ' }))).toBe(
      false,
    );
  });
  it('skipUnresolvableHumanHandoff records the error pair and continues or stops', () => {
    const s = state([rEdge('e', 'h', 'after')]);
    expect(skipUnresolvableHumanHandoff(s, rNode('h', 'human_handoff'))).toBe('after');
    expect(s.variables).toMatchObject({
      handoff_ok: 'false',
      handoff_error: 'fallback_number_missing',
      handoff_h_ok: 'false',
      handoff_h_error: 'fallback_number_missing',
    });
    expect(skipUnresolvableHumanHandoff(state(), rNode('h', 'human_handoff'))).toBeNull();
  });
});
