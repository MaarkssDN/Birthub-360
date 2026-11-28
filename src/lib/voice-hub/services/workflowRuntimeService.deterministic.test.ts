/**
 * Cobertura do PR #549 para workflowRuntimeNodes.ts (63/178) e
 * workflowRuntimeService.ts (61/184): gate de compatibilidade no publish
 * (validateRuntimeCompatibility), nós determinísticos (memory/condition/switch/
 * llm/voice), casos de borda de initializeWorkflowRuntime e fluxos de retry de
 * question em prepareWorkflowTurn que o arquivo knowledgeTool.test.ts não cobre.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositories/workflowRepository.js', () => ({
  findActiveWorkflowForTenant: vi.fn(),
}));

vi.mock('../repositories/agentRepository.js', () => ({
  getAgent: vi.fn(),
}));

vi.mock('./settingService.js', () => ({
  getAiConsent: vi.fn(),
}));

import { findActiveWorkflowForTenant } from '../repositories/workflowRepository.js';
import { getAgent } from '../repositories/agentRepository.js';
import { getAiConsent } from './settingService.js';
import {
  getWorkflowOpeningQuestion,
  initializeWorkflowRuntime,
  mapRuntimeProvider,
  prepareWorkflowTurn,
  resumeAfterTool,
  validateRuntimeCompatibility,
} from './workflowRuntimeService.js';
import type { StudioEdge, StudioNode, NodeType } from '@/lib/studio/types.js';

const mockFindActive = vi.mocked(findActiveWorkflowForTenant);
const mockGetAgent = vi.mocked(getAgent);
const mockGetAiConsent = vi.mocked(getAiConsent);

type ActiveWorkflow = Awaited<ReturnType<typeof findActiveWorkflowForTenant>>;

function node(id: string, type: NodeType, config: Record<string, unknown> = {}): StudioNode {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, category: 'test', config },
  } as StudioNode;
}

function edge(
  id: string,
  source: string,
  target: string,
  sourceHandle?: string,
  isFallback = false,
): StudioEdge {
  return {
    id,
    source,
    target,
    sourceHandle,
    type: 'studioEdge',
    data: { isFallback },
  } as StudioEdge;
}

function activeWorkflow(
  nodes: StudioNode[],
  edges: StudioEdge[],
): NonNullable<ActiveWorkflow> {
  return {
    id: 'wf-det',
    organizationId: 'tenant-1',
    userId: 'user-1',
    name: 'Fluxo determinístico',
    status: 'active',
    nodes,
    edges,
    metadata: {},
    version: 3,
    createdBy: 'user-1',
    updatedBy: 'user-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  } as unknown as NonNullable<ActiveWorkflow>;
}

const originalFetch = global.fetch;

beforeEach(() => {
  vi.clearAllMocks();
  mockGetAiConsent.mockResolvedValue({
    granted: true,
    grantedAt: null,
    revokedAt: null,
    grantedByUserId: null,
  });
});

afterEach(() => {
  global.fetch = originalFetch;
});

describe('validateRuntimeCompatibility — gate de publish', () => {
  it('rejeita tipo de nó desconhecido/não suportado', () => {
    const issues = validateRuntimeCompatibility(
      [node('x-1', 'carrier_pigeon' as NodeType)],
      [],
    );
    expect(issues).toEqual([
      expect.objectContaining({ id: 'err-runtime-unsupported-x-1', type: 'error' }),
    ]);
  });

  it('rejeita fan-out em nó não condicional (prompt com duas saídas)', () => {
    const nodes = [node('p-1', 'prompt', { promptText: 'oi' })];
    const edges = [edge('e1', 'p-1', 'a'), edge('e2', 'p-1', 'b')];
    const issues = validateRuntimeCompatibility(nodes, edges);
    expect(issues).toEqual([
      expect.objectContaining({ id: 'err-runtime-fanout-p-1', type: 'error' }),
    ]);
  });

  it('permite fan-out em condition/question/switch/end', () => {
    const nodes = [
      node('c-1', 'condition', { variable: 'x', operator: 'equals', value: '1' }),
      node('q-1', 'question', { questionText: 'q?' }),
      node('s-1', 'switch', { variableToCheck: 'x' }),
      node('end-1', 'end'),
    ];
    const edges = [
      edge('e1', 'c-1', 'end-1', 'out-0'),
      edge('e2', 'c-1', 'end-1', 'out-1'),
      edge('e3', 'q-1', 'end-1', 'out-0'),
      edge('e4', 'q-1', 'end-1', 'out-1'),
      edge('e5', 's-1', 'end-1', 'out-0'),
      edge('e6', 's-1', 'end-1', 'out-1'),
      edge('e7', 'end-1', 'end-1'),
    ];
    expect(validateRuntimeCompatibility(nodes, edges)).toEqual([]);
  });

  it('rejeita provider LLM não mapeável e aceita os três suportados', () => {
    const bad = validateRuntimeCompatibility(
      [node('l-1', 'llm', { provider: 'midjourney' })],
      [],
    );
    expect(bad).toEqual([
      expect.objectContaining({ id: 'err-runtime-provider-l-1', type: 'error' }),
    ]);

    for (const provider of ['gemini', 'openai', 'claude']) {
      expect(
        validateRuntimeCompatibility([node(`l-${provider}`, 'llm', { provider })], []),
      ).toEqual([]);
    }
  });

  it('condition: naturalLanguageCheck, operador inválido e handles ausentes geram erros', () => {
    const nl = validateRuntimeCompatibility(
      [node('c-1', 'condition', { naturalLanguageCheck: true })],
      [edge('e1', 'c-1', 'a', 'out-0'), edge('e2', 'c-1', 'b', 'out-1')],
    );
    expect(nl.map((i) => i.id)).toContain('err-runtime-nl-condition-c-1');

    const badOp = validateRuntimeCompatibility(
      [node('c-2', 'condition', { variable: 'x', operator: 'fuzzy', value: '1' })],
      [edge('e1', 'c-2', 'a', 'out-0'), edge('e2', 'c-2', 'b', 'out-1')],
    );
    expect(badOp.map((i) => i.id)).toContain('err-runtime-condition-operator-c-2');

    const missingHandle = validateRuntimeCompatibility(
      [node('c-3', 'condition', { variable: 'x' })],
      [edge('e1', 'c-3', 'a', 'out-0')],
    );
    expect(missingHandle.map((i) => i.id)).toContain('err-runtime-condition-edges-c-3');
  });

  it('question: exige out-0/out-1 e valida a regex configurada', () => {
    const missing = validateRuntimeCompatibility(
      [node('q-1', 'question', { questionText: 'q?' })],
      [edge('e1', 'q-1', 'a', 'out-0')],
    );
    expect(missing.map((i) => i.id)).toContain('err-runtime-question-edges-q-1');

    const badRegex = validateRuntimeCompatibility(
      [node('q-2', 'question', { questionText: 'q?', validationRegex: '[' })],
      [edge('e1', 'q-2', 'a', 'out-0'), edge('e2', 'q-2', 'b', 'out-1')],
    );
    expect(badRegex.map((i) => i.id)).toContain('err-runtime-question-regex-q-2');
  });

  it('switch: aresta sem handle out-N e sem fallback é rejeitada', () => {
    const issues = validateRuntimeCompatibility(
      [node('s-1', 'switch', { variableToCheck: 'x' })],
      [edge('e1', 's-1', 'a')],
    );
    expect(issues).toEqual([
      expect.objectContaining({ id: 'err-runtime-switch-edge-e1', type: 'error' }),
    ]);

    const ok = validateRuntimeCompatibility(
      [node('s-2', 'switch', { variableToCheck: 'x' })],
      [edge('e1', 's-2', 'a', 'out-0'), edge('e2', 's-2', 'b', undefined, true)],
    );
    expect(ok).toEqual([]);
  });
});

describe('initializeWorkflowRuntime — casos de borda', () => {
  it('retorna null quando não há workflow ativo', async () => {
    mockFindActive.mockResolvedValue(null);
    expect(await initializeWorkflowRuntime('tenant-1')).toBeNull();
  });

  it('retorna null quando o workflow falha no gate de compatibilidade', async () => {
    mockFindActive.mockResolvedValue(
      activeWorkflow(
        [node('start-1', 'start'), node('tool-1', 'tool', { method: 'TRACE' }), node('end-1', 'end')],
        [edge('e1', 'start-1', 'tool-1'), edge('e2', 'tool-1', 'end-1')],
      ),
    );
    expect(await initializeWorkflowRuntime('tenant-1')).toBeNull();
  });

  it('retorna null quando não existe nó start', async () => {
    mockFindActive.mockResolvedValue(
      activeWorkflow([node('end-1', 'end')], []),
    );
    expect(await initializeWorkflowRuntime('tenant-1')).toBeNull();
  });

  it('filtra variáveis nulas e serializa números; preserva workflowId/version', async () => {
    const nodes = [node('start-1', 'start'), node('prompt-1', 'prompt', { promptText: 'oi' })];
    const edges = [edge('e1', 'start-1', 'prompt-1')];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));

    const state = await initializeWorkflowRuntime('tenant-1', {
      nome: 'Ana',
      idade: 30,
      vazio: null,
      undef: undefined,
    });

    expect(state?.workflowId).toBe('wf-det');
    expect(state?.version).toBe(3);
    expect(state?.variables.nome).toBe('Ana');
    expect(state?.variables.idade).toBe('30');
    expect(state?.variables.vazio).toBeUndefined();
    expect(state?.variables.undef).toBeUndefined();
    expect(state?.variables.__runtimeTenantId).toBe('tenant-1');
    expect(state?.variables.__runtimeAgentId).toBeUndefined();
  });
});

describe('getWorkflowOpeningQuestion', () => {
  it('devolve null sem estado ou estado encerrado; texto da question caso contrário', async () => {
    expect(getWorkflowOpeningQuestion(null)).toBeNull();
    expect(getWorkflowOpeningQuestion({ ended: true } as never)).toBeNull();

    const nodes = [
      node('start-1', 'start'),
      node('q-1', 'question', { questionText: 'Olá {{nome}}?', variableToSave: 'x' }),
      node('end-1', 'end'),
    ];
    const edges = [
      edge('e1', 'start-1', 'q-1'),
      edge('e2', 'q-1', 'end-1', 'out-0'),
      edge('e3', 'q-1', 'end-1', 'out-1', true),
    ];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));
    const state = await initializeWorkflowRuntime('tenant-1', { nome: 'Ana' });
    expect(state?.currentNodeId).toBe('q-1');
    expect(getWorkflowOpeningQuestion(state)).toBe('Olá Ana?');
  });
});

describe('nó memory — operações determinísticas', () => {
  it('set grava variável com template renderizado', async () => {
    const nodes = [
      node('start-1', 'start'),
      node('m-1', 'memory', {
        operation: 'set',
        variableName: 'saudacao',
        variableValue: 'Oi {{nome}}',
      }),
      node('prompt-1', 'prompt', { promptText: 'Diga: {{saudacao}}' }),
      node('end-1', 'end'),
    ];
    const edges = [
      edge('e1', 'start-1', 'm-1'),
      edge('e2', 'm-1', 'prompt-1'),
      edge('e3', 'prompt-1', 'end-1'),
    ];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));

    const state = await initializeWorkflowRuntime('tenant-1', { nome: 'Ana' });
    expect(state?.variables.saudacao).toBe('Oi Ana');

    const prepared = prepareWorkflowTurn(state!, '');
    expect(prepared.mode).toBe('llm');
    expect(prepared.systemInstruction).toBe('Diga: Oi Ana');
  });

  it('delete variable remove a chave; reset session limpa todas as variáveis', async () => {
    const nodes = [
      node('start-1', 'start'),
      node('m-1', 'memory', { operation: 'delete variable', variableName: 'segredo' }),
      node('m-2', 'memory', { operation: 'reset session' }),
      node('end-1', 'end'),
    ];
    const edges = [
      edge('e1', 'start-1', 'm-1'),
      edge('e2', 'm-1', 'm-2'),
      edge('e3', 'm-2', 'end-1'),
    ];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));

    const state = await initializeWorkflowRuntime('tenant-1', { segredo: 'x', outro: 'y' });
    expect(state?.ended).toBe(true);
    // reset session remove inclusive variáveis de runtime — comportamento real do applyMemoryNode
    expect(state?.variables.outro).toBeUndefined();
    expect(state?.variables.segredo).toBeUndefined();
  });

  it('memory sem variableName e operação desconhecida é no-op seguro', async () => {
    const nodes = [
      node('start-1', 'start'),
      node('m-1', 'memory', { operation: 'teleport' }),
      node('end-1', 'end'),
    ];
    const edges = [edge('e1', 'start-1', 'm-1'), edge('e2', 'm-1', 'end-1')];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));

    const state = await initializeWorkflowRuntime('tenant-1', { keep: 'me' });
    expect(state?.ended).toBe(true);
    expect(state?.variables.keep).toBe('me');
  });
});

describe('nó condition — todos os operadores', () => {
  async function runCondition(
    conditionConfig: Record<string, unknown>,
    variables: Record<string, string>,
  ) {
    const nodes = [
      node('start-1', 'start'),
      node('c-1', 'condition', conditionConfig),
      node('m-yes', 'memory', { operation: 'set', variableName: 'result', variableValue: 'yes' }),
      node('m-no', 'memory', { operation: 'set', variableName: 'result', variableValue: 'no' }),
      node('end-1', 'end'),
    ];
    const edges = [
      edge('e1', 'start-1', 'c-1'),
      edge('e2', 'c-1', 'm-yes', 'out-0'),
      edge('e3', 'c-1', 'm-no', 'out-1'),
      edge('e4', 'm-yes', 'end-1'),
      edge('e5', 'm-no', 'end-1'),
    ];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));
    return initializeWorkflowRuntime('tenant-1', variables);
  }

  it.each([
    [{ variable: 'x', operator: 'equals', value: 'Pro' }, { x: 'pro' }, 'yes'],
    [{ variable: 'x', operator: 'equals', value: 'pro' }, { x: 'free' }, 'no'],
    [{ variable: 'x', operator: 'not_equals', value: 'pro' }, { x: 'free' }, 'yes'],
    [{ variable: 'x', operator: 'contains', value: 'RODOV' }, { x: 'TRANSPORTE RODOVIARIO' }, 'yes'],
    [{ variable: 'x', operator: 'not_contains', value: 'aéreo' }, { x: 'rodoviário' }, 'yes'],
    [{ variable: 'x', operator: 'exists' }, { x: 'algo' }, 'yes'],
    [{ variable: 'x', operator: 'exists' }, {}, 'no'],
    [{ variable: 'x', operator: 'not_exists' }, {}, 'yes'],
    [{ variable: 'cep', operator: 'regex', value: '^[0-9]{5}' }, { cep: '01310-100' }, 'yes'],
    [{ variable: 'cep', operator: 'regex', value: '^[(' }, { cep: 'x' }, 'no'], // regex inválida → false
    // operador desconhecido é barrado no publish (validateRuntimeCompatibility) — não chega ao runtime
  ])('condition %j → result=%s', async (config, vars, expected) => {
    const state = await runCondition(config, vars);
    expect(state?.variables.result).toBe(expected);
  });

  it('valor esperado renderiza template de variáveis', async () => {
    const state = await runCondition(
      { variable: 'plano', operator: 'equals', value: '{{plano_esperado}}' },
      { plano: 'gold', plano_esperado: 'gold' },
    );
    expect(state?.variables.result).toBe('yes');
  });
});

describe('nó switch — roteamento por pathN e fallback', () => {
  function switchGraph() {
    const nodes = [
      node('start-1', 'start'),
      node('s-1', 'switch', { variableToCheck: 'canal', path0: 'whatsapp', path1: 'voz' }),
      node('m-wpp', 'memory', { operation: 'set', variableName: 'hit', variableValue: 'wpp' }),
      node('m-voz', 'memory', { operation: 'set', variableName: 'hit', variableValue: 'voz' }),
      node('m-fb', 'memory', { operation: 'set', variableName: 'hit', variableValue: 'fallback' }),
      node('end-1', 'end'),
    ];
    const edges = [
      edge('e1', 'start-1', 's-1'),
      edge('e2', 's-1', 'm-wpp', 'out-0'),
      edge('e3', 's-1', 'm-voz', 'out-1'),
      edge('e4', 's-1', 'm-fb', undefined, true),
      edge('e5', 'm-wpp', 'end-1'),
      edge('e6', 'm-voz', 'end-1'),
      edge('e7', 'm-fb', 'end-1'),
    ];
    return activeWorkflow(nodes, edges);
  }

  it('casa path1 (out-1) quando a variável bate', async () => {
    mockFindActive.mockResolvedValue(switchGraph());
    const state = await initializeWorkflowRuntime('tenant-1', { canal: 'Voz' });
    expect(state?.variables.hit).toBe('voz');
  });

  it('usa aresta fallback quando nenhum path casa', async () => {
    mockFindActive.mockResolvedValue(switchGraph());
    const state = await initializeWorkflowRuntime('tenant-1', { canal: 'email' });
    expect(state?.variables.hit).toBe('fallback');
  });
});

describe('nó llm — mapeamento de provider', () => {
  it('provider OpenAI vira preferredProvider e segue para o prompt', async () => {
    const nodes = [
      node('start-1', 'start'),
      node('l-1', 'llm', { provider: 'OpenAI' }),
      node('prompt-1', 'prompt', { promptText: 'responda' }),
      node('end-1', 'end'),
    ];
    const edges = [
      edge('e1', 'start-1', 'l-1'),
      edge('e2', 'l-1', 'prompt-1'),
      edge('e3', 'prompt-1', 'end-1'),
    ];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));

    const state = await initializeWorkflowRuntime('tenant-1');
    expect(state?.preferredProvider).toBe('OpenAI');
    expect(state?.currentNodeId).toBe('prompt-1');

    const prepared = prepareWorkflowTurn(state!, 'oi');
    expect(prepared.mode).toBe('llm');
    expect(prepared.preferredProvider).toBe('OpenAI');
  });

  it('mapRuntimeProvider normaliza aliases e rejeita desconhecidos', () => {
    expect(mapRuntimeProvider('Google Gemini')).toBe('GoogleGemini');
    expect(mapRuntimeProvider('google_gemini')).toBe('GoogleGemini');
    expect(mapRuntimeProvider('openai')).toBe('OpenAI');
    expect(mapRuntimeProvider('Anthropic')).toBe('Claude');
    expect(mapRuntimeProvider('x')).toBeNull();
    expect(mapRuntimeProvider(undefined)).toBeNull();
  });
});

describe('nó voice — limpeza de override obsoleto', () => {
  it('voice node sem mapeamento conhecido apaga override anterior do mesmo call', async () => {
    const nodes = [
      node('start-1', 'start'),
      node('v-1', 'voice', { provider: 'Twilio', voiceId: 'Camila', language: 'pt-BR' }),
      node('v-2', 'voice', { provider: 'ElevenLabs', voiceId: 'Rachel' }),
      node('prompt-1', 'prompt', { promptText: 'oi' }),
      node('end-1', 'end'),
    ];
    const edges = [
      edge('e1', 'start-1', 'v-1'),
      edge('e2', 'v-1', 'v-2'),
      edge('e3', 'v-2', 'prompt-1'),
      edge('e4', 'prompt-1', 'end-1'),
    ];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));

    const state = await initializeWorkflowRuntime('tenant-1');
    const prepared = prepareWorkflowTurn(state!, '');
    // v-1 setou Polly.Camila; v-2 (sem mapeamento) limpou — nunca voz obsoleta
    expect(prepared.voiceOverride).toBeUndefined();
  });
});

describe('prepareWorkflowTurn — estados terminais e retry de question', () => {
  it('estado encerrado devolve directReply de closingMessage configurada', async () => {
    const nodes = [
      node('start-1', 'start'),
      node('end-1', 'end', { closingMessage: 'Até mais!' }),
    ];
    const edges = [edge('e1', 'start-1', 'end-1')];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));

    const state = await initializeWorkflowRuntime('tenant-1');
    expect(state?.ended).toBe(true);
    const prepared = prepareWorkflowTurn(state!, 'qualquer');
    expect(prepared.mode).toBe('direct');
    expect(prepared.directReply).toBe('Até mais!');
    expect(prepared.shouldEnd).toBe(true);
  });

  it('question com validationRegex: resposta inválida incrementa retry e usa fallbackPrompt', async () => {
    const nodes = [
      node('start-1', 'start'),
      node('q-1', 'question', {
        questionText: 'Seu CPF?',
        variableToSave: 'cpf',
        validationRegex: '^\\d{11}$',
        maxRetryCount: 2,
        fallbackPrompt: 'Digite apenas os 11 números.',
      }),
      node('prompt-1', 'prompt', { promptText: 'CPF: {{cpf}}' }),
      node('end-fail', 'end'),
    ];
    const edges = [
      edge('e1', 'start-1', 'q-1'),
      edge('e2', 'q-1', 'prompt-1', 'out-0'),
      edge('e3', 'q-1', 'end-fail', 'out-1', true),
      edge('e4', 'prompt-1', 'end-fail'),
    ];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));

    const state = await initializeWorkflowRuntime('tenant-1');

    // tentativa 1 inválida
    let turn = prepareWorkflowTurn(state!, 'abc');
    expect(turn.mode).toBe('direct');
    expect(turn.directReply).toBe('Digite apenas os 11 números.');
    expect(turn.shouldEnd).toBe(false);
    expect(turn.state.retries['q-1']).toBe(1);
    expect(turn.state.variables.cpf).toBeUndefined();

    // tentativa 2 inválida
    turn = prepareWorkflowTurn(turn.state, 'abc');
    expect(turn.state.retries['q-1']).toBe(2);
    expect(turn.directReply).toBe('Digite apenas os 11 números.');

    // tentativa 3 excede maxRetryCount=2 → segue pela aresta out-1 (end-fail)
    turn = prepareWorkflowTurn(turn.state, 'abc');
    expect(turn.shouldEnd).toBe(true);
    expect(turn.state.currentNodeId).toBe('end-fail');

    // resposta válida salva variável e vai para o prompt
    const state2 = await initializeWorkflowRuntime('tenant-1');
    const ok = prepareWorkflowTurn(state2!, '12345678901');
    expect(ok.mode).toBe('llm');
    expect(ok.systemInstruction).toBe('CPF: 12345678901');
    expect(ok.state.variables.cpf).toBe('12345678901');
  });

  it('question sem validationRegex aceita qualquer resposta', async () => {
    const nodes = [
      node('start-1', 'start'),
      node('q-1', 'question', { questionText: 'Nome?', variableToSave: 'nome' }),
      node('end-1', 'end'),
    ];
    const edges = [
      edge('e1', 'start-1', 'q-1'),
      edge('e2', 'q-1', 'end-1', 'out-0'),
      edge('e3', 'q-1', 'end-1', 'out-1', true),
    ];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));
    const state = await initializeWorkflowRuntime('tenant-1');
    const turn = prepareWorkflowTurn(state!, '  ');
    // string vazia ainda é "resposta" sem regex — salva e encerra
    expect(turn.state.variables.nome).toBe('  ');
    expect(turn.shouldEnd).toBe(true);
  });
});

describe('resumeAfterTool — guarda de nó inválido', () => {
  it('chamado com nó que não é tool encerra a chamada em vez de adivinhar posição', async () => {
    const nodes = [
      node('start-1', 'start'),
      node('question-1', 'question', { questionText: 'q?', variableToSave: 'x' }),
      node('end-1', 'end', { closingMessage: 'fim' }),
    ];
    const edges = [
      edge('e1', 'start-1', 'question-1'),
      edge('e2', 'question-1', 'end-1', 'out-0'),
      edge('e3', 'question-1', 'end-1', 'out-1', true),
    ];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));
    const state = await initializeWorkflowRuntime('tenant-1');

    const wrongNode = state!.nodes.find((n) => n.id === 'question-1')!;
    const resumed = await resumeAfterTool(state!, wrongNode);
    expect(resumed.mode).toBe('direct');
    // currentNodeId aponta para a question (não para o end), então closingMessage cai no default
    expect(resumed.directReply).toBe('Obrigado pelo contato. Até logo.');
    expect(resumed.shouldEnd).toBe(true);
    expect(resumed.state.ended).toBe(true);
  });
});

describe('loadAgentKnowledgeDocuments — falha do repositório é fail-safe', () => {
  it('getAgent lançando erro retorna lista vazia (nunca derruba a chamada)', async () => {
    mockGetAgent.mockRejectedValue(new Error('db down'));
    const nodes = [
      node('start-1', 'start'),
      node('knowledge-1', 'knowledge', { database: 'faq' }),
      node('end-1', 'end'),
    ];
    const edges = [edge('e1', 'start-1', 'knowledge-1'), edge('e2', 'knowledge-1', 'end-1')];
    mockFindActive.mockResolvedValue(activeWorkflow(nodes, edges));

    const state = await initializeWorkflowRuntime('tenant-1', {}, 'agent-x');
    expect(state).not.toBeNull();
    expect(state?.variables.knowledge_is_low_confidence).toBe('true');
  });
});
