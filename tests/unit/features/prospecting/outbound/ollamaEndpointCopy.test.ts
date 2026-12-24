import { afterEach, describe, expect, it } from 'vitest';
import { buildOllamaEndpoint } from '@/features/prospecting/outbound/server/ollamaEndpoint.js';

const originalBase = process.env.OLLAMA_BASE_URL;
const originalHost = process.env.OLLAMA_HOST;

afterEach(() => {
  if (originalBase === undefined) delete process.env.OLLAMA_BASE_URL;
  else process.env.OLLAMA_BASE_URL = originalBase;
  if (originalHost === undefined) delete process.env.OLLAMA_HOST;
  else process.env.OLLAMA_HOST = originalHost;
});

describe('ollamaEndpoint copy artifacts', () => {
  it('env fullwidth casa a forma limpa', () => {
    process.env.OLLAMA_BASE_URL = 'ｈｔｔｐ：／／localhost：11434／';
    delete process.env.OLLAMA_HOST;
    expect(buildOllamaEndpoint('api/tags')).toBe('http://localhost:11434/api/tags');
  });

  it('zero-width/BOM no host não derruba o endpoint', () => {
    process.env.OLLAMA_BASE_URL = '﻿http://local\u200bhost:11434';
    delete process.env.OLLAMA_HOST;
    expect(buildOllamaEndpoint('api/chat')).toBe('http://localhost:11434/api/chat');
  });

  it('só-invisível vale ausente e cai para OLLAMA_HOST', () => {
    process.env.OLLAMA_BASE_URL = '\u200b\ufeff';
    process.env.OLLAMA_HOST = 'http://127.0.0.1:11435';
    expect(buildOllamaEndpoint('api/tags')).toBe('http://127.0.0.1:11435/api/tags');
  });

  it('ambos só-invisíveis caem no default, inválido real segue recusado', () => {
    process.env.OLLAMA_BASE_URL = '\u200b';
    process.env.OLLAMA_HOST = '\ufeff';
    expect(buildOllamaEndpoint('api/tags')).toBe('http://localhost:11434/api/tags');
    process.env.OLLAMA_BASE_URL = 'ftp://localhost:11434';
    expect(() => buildOllamaEndpoint('api/tags')).toThrow('não autorizado');
  });
});
