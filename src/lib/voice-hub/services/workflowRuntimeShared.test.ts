import { describe, expect, it } from 'vitest';
import type { StudioEdge, StudioNode } from '../../studio/types.js';
import {
  asNumber,
  asOptionalNumber,
  asRecord,
  asString,
  branchHandles,
  compileEdges,
  compileNodes,
  getRuntimeAgentId,
  getRuntimeKnowledgeDocuments,
  getRuntimeTenantId,
  getRuntimeVoiceOverride,
  isTruthy,
  mapRuntimeProvider,
  nodeById,
  normalizeComparable,
  orderedOutgoing,
  RUNTIME_AGENT_ID_VAR,
  RUNTIME_KNOWLEDGE_DOCS_VAR,
  RUNTIME_TENANT_ID_VAR,
  RUNTIME_VOICE_OVERRIDE_VAR,
  renderTemplate,
  resolveTransferDetails,
  resolveVoiceOverride,
  selectDefaultEdge,
  selectHandle,
  toStudioGraph,
  type WorkflowRuntimeState,
} from './workflowRuntimeShared.js';

function st(
  variables: Record<string, string> = {},
  edges: WorkflowRuntimeState['edges'] = [],
): WorkflowRuntimeState {
  return {
    workflowId: 'w',
    version: 1,
    currentNodeId: null,
    variables,
    preferredProvider: 'OpenAI',
    retries: {},
    ended: false,
    nodes: [{ id: 'a', type: 'start', config: {} }],
    edges,
  };
}
const e = (
  id: string,
  source: string,
  priority = 0,
  sourceHandle: string | null = null,
  isFallback = false,
) => ({ id, source, target: `t-${id}`, sourceHandle, isFallback, priority });

describe('primitive coercers', () => {
  it('asRecord/asString/asNumber/asOptionalNumber/isTruthy', () => {
    expect(asRecord({ a: 1 })).toEqual({ a: 1 });
    expect(asRecord([1])).toEqual({});
    expect(asRecord(null)).toEqual({});
    expect(asString('  x ')).toBe('x');
    expect(asString(3)).toBe('');
    expect(asNumber(2, 9)).toBe(2);
    expect(asNumber(Number.NaN, 9)).toBe(9);
    expect(asNumber('2', 9)).toBe(9);
    expect(asOptionalNumber(5)).toBe(5);
    expect(asOptionalNumber(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(isTruthy(true)).toBe(true);
    expect(isTruthy(' TRUE ')).toBe(true);
    expect(isTruthy('false')).toBe(false);
    expect(isTruthy(1)).toBe(false);
  });
});

describe('runtime context accessors', () => {
  it('tenant and agent id', () => {
    expect(getRuntimeTenantId(st())).toBe('');
    expect(getRuntimeTenantId(st({ [RUNTIME_TENANT_ID_VAR]: 'o' }))).toBe('o');
    expect(getRuntimeAgentId(st())).toBeNull();
    expect(getRuntimeAgentId(st({ [RUNTIME_AGENT_ID_VAR]: 'ag' }))).toBe('ag');
  });
  it('knowledge documents degrade to [] on missing, corrupt or non-array JSON', () => {
    expect(getRuntimeKnowledgeDocuments(st())).toEqual([]);
    expect(getRuntimeKnowledgeDocuments(st({ [RUNTIME_KNOWLEDGE_DOCS_VAR]: '{bad' }))).toEqual([]);
    expect(getRuntimeKnowledgeDocuments(st({ [RUNTIME_KNOWLEDGE_DOCS_VAR]: '{"a":1}' }))).toEqual(
      [],
    );
    expect(
      getRuntimeKnowledgeDocuments(st({ [RUNTIME_KNOWLEDGE_DOCS_VAR]: '[{"id":"d"}]' })),
    ).toHaveLength(1);
  });
  it('voice override parsing', () => {
    const get = (raw?: string) =>
      getRuntimeVoiceOverride(st(raw === undefined ? {} : { [RUNTIME_VOICE_OVERRIDE_VAR]: raw }));
    expect(get()).toBeUndefined();
    expect(get('{bad')).toBeUndefined();
    expect(get('[]')).toBeUndefined();
    expect(get('"x"')).toBeUndefined();
    expect(get('{"voice":""}')).toBeUndefined();
    expect(get('{"voice":3}')).toBeUndefined();
    expect(get('{"voice":"Polly.Camila"}')).toEqual({ voice: 'Polly.Camila' });
    expect(get('{"voice":"Polly.Camila","language":"pt-BR"}')).toEqual({
      voice: 'Polly.Camila',
      language: 'pt-BR',
    });
    expect(get('{"voice":"Polly.Camila","language":""}')).toEqual({ voice: 'Polly.Camila' });
  });
});

describe('graph helpers', () => {
  it('toStudioGraph tolerates non-arrays', () => {
    expect(toStudioGraph(null, 'x')).toEqual({ nodes: [], edges: [] });
    expect(toStudioGraph([{ id: 'n' }], [{ id: 'e' }])).toEqual({
      nodes: [{ id: 'n' }],
      edges: [{ id: 'e' }],
    });
  });
  it('branchHandles ignores empty/non-string handles', () => {
    const edges = [
      { source: 'n', sourceHandle: 'out-0' },
      { source: 'n', sourceHandle: '' },
      { source: 'n', sourceHandle: null },
      { source: 'o', sourceHandle: 'out-9' },
    ] as unknown as StudioEdge[];
    expect([...branchHandles(edges, 'n')]).toEqual(['out-0']);
  });
  it('compileNodes drops unsupported/typeless nodes; compileEdges normalizes', () => {
    const nodes = [
      { id: 'a', type: 'prompt', data: { config: { x: 1 } } },
      { id: 'b', type: 'nope', data: {} },
      { id: 'c', data: {} },
      { id: 'd', type: 'end', data: { config: [] } },
    ] as unknown as StudioNode[];
    expect(compileNodes(nodes)).toEqual([
      { id: 'a', type: 'prompt', config: { x: 1 } },
      { id: 'd', type: 'end', config: {} },
    ]);
    const edges = [
      {
        id: '1',
        source: 'a',
        target: 'b',
        sourceHandle: 'out-0',
        data: { isFallback: true, priority: 5 },
      },
      { id: '2', source: 'a', target: 'c', sourceHandle: null, data: { priority: 'x' } },
      { id: '3', source: 'a', target: 'd' },
    ] as unknown as StudioEdge[];
    expect(compileEdges(edges)).toEqual([
      { id: '1', source: 'a', target: 'b', sourceHandle: 'out-0', isFallback: true, priority: 5 },
      { id: '2', source: 'a', target: 'c', sourceHandle: null, isFallback: false, priority: 0 },
      { id: '3', source: 'a', target: 'd', sourceHandle: null, isFallback: false, priority: 0 },
    ]);
  });
  it('nodeById, orderedOutgoing, selectHandle, selectDefaultEdge', () => {
    const s = st({}, [
      e('b', 'n', 1),
      e('a', 'n', 1),
      e('c', 'n', 9, 'out-1'),
      e('f', 'n', 0, null, true),
      e('z', 'other'),
    ]);
    expect(nodeById(s, null)).toBeNull();
    expect(nodeById(s, 'a')?.id).toBe('a');
    expect(nodeById(s, 'zz')).toBeNull();
    expect(orderedOutgoing(s, 'n').map((x) => x.id)).toEqual(['c', 'a', 'b', 'f']);
    expect(selectHandle(s, 'n', 'out-1')?.id).toBe('c');
    expect(selectHandle(s, 'n', 'out-7')?.id).toBe('f');
    expect(selectHandle(st({}, [e('a', 'n')]), 'n', 'out-7')).toBeNull();
    expect(selectDefaultEdge(s, 'n')?.id).toBe('c');
    expect(selectDefaultEdge(s, 'none')).toBeNull();
  });
});

describe('text helpers', () => {
  it('renderTemplate substitutes known keys and blanks unknown', () => {
    expect(
      renderTemplate('Oi {{ a }} {{b.c}} {{x-y}} {{nope}}', { a: '1', 'b.c': '2', 'x-y': '3' }),
    ).toBe('Oi 1 2 3 ');
  });
  it('normalizeComparable trims and lowercases pt-BR', () => {
    expect(normalizeComparable('  ÁBC ')).toBe('ábc');
  });
});

describe('mapRuntimeProvider', () => {
  it.each([
    ['Gemini', 'GoogleGemini'],
    ['Google Gemini', 'GoogleGemini'],
    ['open-ai', 'OpenAI'],
    ['claude', 'Claude'],
    ['Anthropic', 'Claude'],
    ['mistral', null],
    [undefined, null],
  ])('%s -> %s', (input, expected) => {
    expect(mapRuntimeProvider(input)).toBe(expected);
  });
});

describe('resolveVoiceOverride', () => {
  it('maps known Twilio-native voices with optional language', () => {
    expect(resolveVoiceOverride({ provider: 'Amazon Polly', voiceId: 'Vitória' })).toEqual({
      voice: 'Polly.Vitoria',
    });
    expect(
      resolveVoiceOverride({
        provider: 'google_tts',
        voiceId: 'pt-BR-Standard-A',
        language: 'pt-BR',
      }),
    ).toEqual({ voice: 'Google.pt-BR-Standard-A', language: 'pt-BR' });
  });
  it('never guesses: foreign provider, unknown voice or missing voiceId yield undefined', () => {
    expect(resolveVoiceOverride({ provider: 'ElevenLabs', voiceId: 'camila' })).toBeUndefined();
    expect(resolveVoiceOverride({ provider: 'twilio', voiceId: 'unknown' })).toBeUndefined();
    expect(resolveVoiceOverride({ provider: 'twilio' })).toBeUndefined();
  });
});

describe('resolveTransferDetails', () => {
  it('returns undefined without fallbackNumber', () => {
    expect(resolveTransferDetails({})).toBeUndefined();
  });
  it('applies defaults', () => {
    expect(resolveTransferDetails({ fallbackNumber: '+5511' })).toEqual({
      to: '+5511',
      timeoutSec: 30,
      record: false,
      message: 'Aguarde um momento enquanto encaminho sua ligação.',
    });
  });
  it('honors explicit values and department', () => {
    expect(
      resolveTransferDetails({
        fallbackNumber: '+5511',
        ringTimeoutSec: 12,
        recordCall: 'true',
        transferMessage: 'Já vou',
        department: 'Vendas',
      }),
    ).toEqual({
      to: '+5511',
      timeoutSec: 12,
      record: true,
      message: 'Já vou',
      department: 'Vendas',
    });
  });
});
