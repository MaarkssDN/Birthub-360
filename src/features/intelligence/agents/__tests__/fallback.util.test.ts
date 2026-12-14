import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/ai/usage-log.js', () => ({ logAiUsage: vi.fn(async () => {}) }));

import { logAiUsage } from '../../../../lib/ai/usage-log.js';
import { buildModelWithFallback, buildUsageLogCallback } from '../fallback.util';

const KEYS = ['GROQ_API_KEY', 'OPENAI_API_KEY', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL'] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('buildModelWithFallback — provedor local Ollama', () => {
  it('sem nenhuma env, mantém fail-fast', () => {
    for (const k of KEYS) delete process.env[k];
    expect(() => buildModelWithFallback('local-llama3')).toThrow(/Nenhum provedor de IA/);
  });

  it('com OLLAMA_BASE_URL e sem chaves externas, monta modelo local', () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENAI_API_KEY;
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
    const model = buildModelWithFallback('local-llama3') as any;
    expect(model.modelName ?? model.model).toBe('local-llama3');
  });

  it('respeita OLLAMA_MODEL', () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENAI_API_KEY;
    process.env.OLLAMA_BASE_URL = 'http://127.0.0.1:11434/';
    process.env.OLLAMA_MODEL = 'qwen2.5:1.5b';
    const model = buildModelWithFallback('local-llama3') as any;
    expect(model.modelName ?? model.model).toBe('qwen2.5:1.5b');
  });
});

describe('buildUsageLogCallback — fecha AILog=0 do especialista', () => {
  it('handleLLMEnd registra uso real via logAiUsage', async () => {
    const cb = buildUsageLogCallback('local-llama3', 'BDR');
    cb.handleLLMStart();
    cb.handleLLMEnd({
      llmOutput: { tokenUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 } },
    });
    expect(logAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'local-llama3',
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        promptId: 'swarm-specialist',
        agentRole: 'BDR',
      }),
    );
  });
});

describe('buildUsageLogCallback — sem uso reportado', () => {
  it('não grava AILog zerado', () => {
    vi.mocked(logAiUsage).mockClear();
    const cb = buildUsageLogCallback('local-llama3', 'BDR');
    cb.handleLLMStart();
    cb.handleLLMEnd({ llmOutput: {} });
    expect(logAiUsage).not.toHaveBeenCalled();
  });
});

describe('buildUsageLogCallback — usage_metadata', () => {
  it('extrai uso de generations[].message.usage_metadata', () => {
    vi.mocked(logAiUsage).mockClear();
    const cb = buildUsageLogCallback('gpt-4o-mini', 'SDR');
    cb.handleLLMStart();
    cb.handleLLMEnd({
      generations: [
        [{ message: { usage_metadata: { input_tokens: 7, output_tokens: 3, total_tokens: 10 } } }],
      ],
    });
    expect(logAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
        agentRole: 'SDR',
      }),
    );
  });
});
