import { afterEach, describe, expect, it } from 'vitest';
import { geminiProvider } from '../providers/gemini.provider';

const saved = process.env.GEMINI_API_KEY;
afterEach(() => {
  if (saved === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = saved;
});

describe('geminiProvider', () => {
  it('não configurado sem GEMINI_API_KEY', () => {
    delete process.env.GEMINI_API_KEY;
    expect(geminiProvider.isConfigured()).toBe(false);
  });

  it('configurado com GEMINI_API_KEY e nome gemini', () => {
    process.env.GEMINI_API_KEY = 'test-key-sintetica';
    expect(geminiProvider.isConfigured()).toBe(true);
    expect(geminiProvider.name).toBe('gemini');
  });

  it('sem chave, chatCompletion recusa sem chamar rede', async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(
      geminiProvider.chatCompletion({
        messages: [{ role: 'user', content: 'oi' }],
        temperature: 0,
        agentContext: 'teste',
        resolvedModel: 'local-llama3',
        timeoutMs: 1000,
      }),
    ).rejects.toThrow(/GEMINI_API_KEY ausente/);
  });
});
