import { afterEach, describe, expect, it } from 'vitest';
import { buildModelWithFallback } from '../fallback.util';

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
