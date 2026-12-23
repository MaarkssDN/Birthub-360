import { describe, expect, it } from 'vitest';
import { isIntegrationConfigured } from '../integrationsHealthCheck.js';

describe('isIntegrationConfigured (FIX-SERVICOS-7)', () => {
  const storage = {
    label: 'storage',
    anyOfAll: [
      ['STORAGE_ACCESS_KEY_ID', 'STORAGE_SECRET_ACCESS_KEY'],
      ['MINIO_ACCESS_KEY', 'MINIO_SECRET_KEY'],
    ],
  };
  it('só access key não configura storage', () => {
    expect(isIntegrationConfigured(storage, { STORAGE_ACCESS_KEY_ID: 'x' })).toBe(false);
  });
  it('par completo configura (qualquer conjunto)', () => {
    expect(
      isIntegrationConfigured(storage, {
        STORAGE_ACCESS_KEY_ID: 'x',
        STORAGE_SECRET_ACCESS_KEY: 'y',
      }),
    ).toBe(true);
    expect(isIntegrationConfigured(storage, { MINIO_ACCESS_KEY: 'x', MINIO_SECRET_KEY: 'y' })).toBe(
      true,
    );
  });
  it('anyOf segue bastando uma, valor vazio não conta', () => {
    const ai = { label: 'ai', anyOf: ['GROQ_API_KEY', 'OPENAI_API_KEY'] };
    expect(isIntegrationConfigured(ai, { OPENAI_API_KEY: 'k' })).toBe(true);
    expect(isIntegrationConfigured(ai, { OPENAI_API_KEY: '  ' })).toBe(false);
  });
});
