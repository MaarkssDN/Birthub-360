import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioEdge, StudioNode } from '@/lib/studio/types.js';
import * as agentRepository from '@/lib/voice-hub/repositories/agentRepository.js';
import { getAiConsent } from '@/lib/voice-hub/services/settingService.js';
import {
  advanceDeterministicNode,
  executeToolNodeAsync,
  loadAgentKnowledgeDocuments,
  skipUnresolvableHumanHandoff,
  validateRuntimeCompatibility,
} from '@/lib/voice-hub/services/workflowRuntimeNodes.js';
import {
  RUNTIME_KNOWLEDGE_DOCS_VAR,
  RUNTIME_TENANT_ID_VAR,
  type RuntimeEdge,
  type RuntimeNode,
  type WorkflowRuntimeState,
} from '@/lib/voice-hub/services/workflowRuntimeShared.js';
import { executeHttpTool } from '@/lib/voice-runtime/HttpToolExecutor.js';

vi.mock('@/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/voice-hub/repositories/agentRepository.js', () => ({ getAgent: vi.fn() }));
vi.mock('@/lib/voice-hub/services/settingService.js', () => ({ getAiConsent: vi.fn() }));
vi.mock('@/lib/voice-runtime/HttpToolExecutor.js', () => ({ executeHttpTool: vi.fn() }));

const consent = vi.mocked(getAiConsent);
const toolExecutor = vi.mocked(executeHttpTool);
const agentLookup = vi.mocked(agentRepository.getAgent);
const node = (type: RuntimeNode['type'], config: RuntimeNode['config'] = {}): RuntimeNode => ({
  id: 'node',
  type,
  config,
});
const edge = (id: string, sourceHandle: string | null = null, isFallback = false): RuntimeEdge => ({
  id,
  source: 'node',
  target: id,
  sourceHandle,
  isFallback,
  priority: 0,
});
const state = (
  variables: Record<string, string> = {},
  edges: RuntimeEdge[] = [edge('next')],
): WorkflowRuntimeState => ({
  workflowId: 'workflow-fixture',
  currentNodeId: 'node',
  version: 1,
  variables,
  edges,
  preferredProvider: 'GoogleGemini',
  retries: {},
  nodes: [],
  ended: false,
});

beforeEach(() => vi.resetAllMocks());

describe('runtime capability validation', () => {
  const studioNode = (type: string, config: Record<string, unknown> = {}): StudioNode => ({
    id: type || 'empty',
    type,
    data: { label: type, config },
    position: { x: 0, y: 0 },
  });
  const link = (
    source: string,
    id: string,
    sourceHandle?: string,
    fallback = false,
  ): StudioEdge => ({
    source,
    target: id,
    id,
    sourceHandle,
    data: { isFallback: fallback },
  });

  it('rejects unsupported capabilities, unhandled fan-out and incomplete routes before publish', () => {
    const issues = validateRuntimeCompatibility(
      [
        studioNode(''),
        studioNode('router'),
        studioNode('prompt'),
        studioNode('llm', { provider: 'unknown' }),
        studioNode('tool', { method: 'TRACE' }),
        studioNode('condition', { naturalLanguageCheck: true, operator: 'unknown' }),
        studioNode('question', { validationRegex: '[' }),
        studioNode('switch'),
      ],
      [link('prompt', 'one'), link('prompt', 'two'), link('switch', 'bad-branch', 'custom')],
    );
    expect(issues.map(({ id }) => id)).toEqual([
      'err-runtime-unsupported-empty',
      'err-runtime-unsupported-router',
      'err-runtime-fanout-prompt',
      'err-runtime-provider-llm',
      'err-runtime-tool-method-tool',
      'err-runtime-nl-condition-condition',
      'err-runtime-condition-operator-condition',
      'err-runtime-condition-edges-condition',
      'err-runtime-question-edges-question',
      'err-runtime-question-regex-question',
      'err-runtime-switch-edge-bad-branch',
    ]);
  });

  it('accepts deterministic branches, a named fallback, and validated defaults', () => {
    expect(
      validateRuntimeCompatibility(
        [
          studioNode('llm', { provider: 'Claude' }),
          studioNode('tool'),
          studioNode('switch'),
          studioNode('question', { validationRegex: '^sim$' }),
        ],
        [
          link('question', 'yes', 'out-0'),
          link('question', 'no', 'out-1'),
          link('switch', 'named', 'out-0'),
          link('switch', 'rest', undefined, true),
        ],
      ),
    ).toEqual([]);
  });
});

describe('deterministic node execution', () => {
  it.each([
    ['equals', 'Sim', '  sim  ', 'yes'],
    ['not_equals', 'Sim', 'Não', 'yes'],
    ['contains', 'Vendas Sul', 'sul', 'yes'],
    ['not_contains', 'Vendas Sul', 'norte', 'yes'],
    ['exists', 'valor', '', 'yes'],
    ['exists', '  ', '', 'no'],
    ['not_exists', '', '', 'yes'],
    ['regex', 'Sim', '^sim$', 'yes'],
    ['regex', 'Sim', '[', 'no'],
    ['unknown', 'Sim', '', 'no'],
  ])('routes a %s condition without invoking a provider', (operator, actual, value, expected) => {
    const current = state({ answer: actual }, [edge('yes', 'out-0'), edge('no', 'out-1')]);
    expect(
      advanceDeterministicNode(current, node('condition', { variable: 'answer', operator, value })),
    ).toBe(expected);
    expect(toolExecutor).not.toHaveBeenCalled();
  });

  it('updates memory with templates, removes just a named variable, then clears session memory', () => {
    const current = state({ original: 'valor' });
    expect(
      advanceDeterministicNode(
        current,
        node('memory', {
          variableName: 'copied',
          variableValue: '{{original}}!',
        }),
      ),
    ).toBe('next');
    expect(current.variables).toEqual({ original: 'valor', copied: 'valor!' });
    advanceDeterministicNode(
      current,
      node('memory', { operation: 'delete', variableName: 'copied' }),
    );
    expect(current.variables).toEqual({ original: 'valor' });
    advanceDeterministicNode(current, node('memory', { variableValue: 'no name' }));
    expect(current.variables).toEqual({ original: 'valor' });
    advanceDeterministicNode(current, node('memory', { operation: 'reset session' }));
    expect(current.variables).toEqual({});
  });

  it('uses ordered switch handles, explicit fallback, and stops cleanly without a route', () => {
    const config = { variableToCheck: 'answer', path2: 'Vendas', path0: 'vendas' };
    const current = state({ answer: ' VENDAS ' }, [
      edge('first', 'out-0'),
      edge('rest', null, true),
    ]);
    expect(advanceDeterministicNode(current, node('switch', config))).toBe('first');
    current.variables.answer = 'Outro';
    expect(advanceDeterministicNode(current, node('switch', config))).toBe('rest');
    expect(advanceDeterministicNode(state({}, []), node('switch', config))).toBeNull();
  });

  it('changes provider preference only for a supported value', () => {
    const current = state();
    expect(advanceDeterministicNode(current, node('llm', { provider: 'Claude' }))).toBe('next');
    expect(current.preferredProvider).toBe('Claude');
    expect(advanceDeterministicNode(current, node('llm', { provider: 'unknown' }))).toBe('next');
    expect(current.preferredProvider).toBe('Claude');
  });

  it('uses only the named knowledge source and honors a stricter threshold', () => {
    const current = state({
      lastUserText: 'horário',
      [RUNTIME_KNOWLEDGE_DOCS_VAR]: JSON.stringify([
        {
          id: 'one',
          name: 'Agenda',
          keyword: 'horário',
          content: 'Horário comercial.',
          addedAt: 0,
        },
      ]),
    });
    expect(
      advanceDeterministicNode(
        current,
        node('knowledge', { database: 'agenda', minScoreThreshold: 0.9 }),
      ),
    ).toBe('next');
    expect(current.variables).toMatchObject({
      knowledge_document: 'Agenda',
      knowledge_result: 'Horário comercial.',
      knowledge_is_low_confidence: 'true',
      knowledge_node_is_low_confidence: 'true',
    });
    advanceDeterministicNode(current, node('knowledge', { database: 'other' }));
    expect(current.variables.knowledge_document).toBe('Unknown');
    expect(current.variables.knowledge_result).not.toContain('Horário comercial.');
  });

  it('fails a tenant knowledge lookup safely and never invents a transfer destination', async () => {
    agentLookup.mockRejectedValueOnce(new Error('Repositório de teste indisponível'));
    await expect(loadAgentKnowledgeDocuments('tenant-fixture', 'agent-fixture')).resolves.toEqual(
      [],
    );
    expect(agentLookup).toHaveBeenCalledExactlyOnceWith('agent-fixture', 'tenant-fixture');
    const current = state();
    expect(skipUnresolvableHumanHandoff(current, node('human_handoff'))).toBe('next');
    expect(current.variables).toMatchObject({
      handoff_ok: 'false',
      handoff_error: 'fallback_number_missing',
      handoff_node_ok: 'false',
    });
  });
});

describe('tool configuration with a synthetic executor', () => {
  it('resolves JSON headers and sends only the rendered synthetic request to the mock', async () => {
    consent.mockResolvedValueOnce({
      granted: true,
      grantedAt: null,
      revokedAt: null,
      grantedByUserId: null,
    });
    toolExecutor.mockResolvedValueOnce({ ok: true, status: 201, body: 'fixture reply' });
    const current = state({ [RUNTIME_TENANT_ID_VAR]: 'tenant-fixture', marker: 'sample' });
    await executeToolNodeAsync(
      current,
      node('tool', {
        method: 'POST',
        endpoint: 'https://example.invalid/check',
        headers: '{"X-Fixture":"{{marker}}","omitNumber":4}',
        bodyPayload: 'test {{marker}}',
        timeoutMs: 1000,
        retryLimit: 1,
      }),
    );
    expect(consent).toHaveBeenCalledExactlyOnceWith('tenant-fixture');
    expect(toolExecutor).toHaveBeenCalledExactlyOnceWith({
      method: 'POST',
      endpoint: 'https://example.invalid/check',
      headers: { 'X-Fixture': 'sample' },
      bodyPayload: 'test sample',
      timeoutMs: 1000,
      retryLimit: 1,
    });
    expect(current.variables).toMatchObject({
      tool_ok: 'true',
      tool_status: '201',
      tool_result: 'fixture reply',
      tool_node_ok: 'true',
    });
  });

  it.each([' ', '{', '[]'])(
    'defaults invalid or empty headers and records a failed tool',
    async (headers) => {
      consent.mockResolvedValueOnce({
        granted: true,
        grantedAt: null,
        revokedAt: null,
        grantedByUserId: null,
      });
      toolExecutor.mockResolvedValueOnce({ ok: false, error: 'http_503' });
      const current = state({ [RUNTIME_TENANT_ID_VAR]: 'tenant-fixture', tool_result: 'previous' });
      await executeToolNodeAsync(
        current,
        node('tool', { endpoint: 'https://example.invalid/check', headers }),
      );
      expect(toolExecutor).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'GET', headers: {} }),
      );
      expect(current.variables).toMatchObject({ tool_ok: 'false', tool_error: 'http_503' });
      expect(current.variables).not.toHaveProperty('tool_result');
    },
  );
});
