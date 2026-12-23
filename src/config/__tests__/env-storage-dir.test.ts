import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/logger.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

// DSP-H50-SPOOL-STORAGE-20261218 — storage de extrações Bitrix (PII em claro:
// finais + spool) não pode ser caminho relativo em produção, porque a raiz
// seria resolvida contra o cwd do lançamento. Parse direto do schema
// exportado, sem subir processo nem tocar process.env.
const BASE = { DATABASE_URL: 'postgresql://user:pass@localhost:5432/db' };

async function parseEnv(overrides: Record<string, string | undefined>) {
  const { envSchema } = await import('../env.js');
  return envSchema.safeParse({ ...BASE, ...overrides });
}

describe('BITRIX_EXTRACTION_STORAGE_DIR — absoluto em produção', () => {
  it('rejeita caminho relativo explícito em produção', async () => {
    const result = await parseEnv({
      NODE_ENV: 'production',
      BITRIX_EXTRACTION_STORAGE_DIR: './data/bitrix-extractions',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path.join('.'))).toContain(
        'BITRIX_EXTRACTION_STORAGE_DIR',
      );
    }
  });

  it('rejeita o default relativo em produção (env ausente)', async () => {
    const result = await parseEnv({ NODE_ENV: 'production' });
    expect(result.success).toBe(false);
  });

  it('aceita caminho absoluto em produção', async () => {
    const absolute = path.join(path.parse(process.cwd()).root, 'data', 'bitrix-extractions');
    const result = await parseEnv({
      NODE_ENV: 'production',
      BITRIX_EXTRACTION_STORAGE_DIR: absolute,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.BITRIX_EXTRACTION_STORAGE_DIR).toBe(absolute);
    }
  });

  it('mantém relativo/default fora de produção (dev e test)', async () => {
    for (const nodeEnv of ['development', 'test']) {
      const explicit = await parseEnv({
        NODE_ENV: nodeEnv,
        BITRIX_EXTRACTION_STORAGE_DIR: './data/bitrix-extractions',
      });
      expect(explicit.success).toBe(true);
      const byDefault = await parseEnv({ NODE_ENV: nodeEnv });
      expect(byDefault.success).toBe(true);
      if (byDefault.success) {
        expect(byDefault.data.BITRIX_EXTRACTION_STORAGE_DIR).toBe('./data/bitrix-extractions');
      }
    }
  });
});

describe('expurgo de extrações — default real da flag (DSP-H50-SPOOL-PURGE-DEFAULT-20261219)', () => {
  it('purge nasce LIGADO e retenção 45d quando as envs estão ausentes', async () => {
    const result = await parseEnv({ NODE_ENV: 'test' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.BITRIX_EXTRACTION_PURGE_ENABLED).toBe(true);
      expect(result.data.BITRIX_EXTRACTION_RETENTION_DAYS).toBe(45);
    }
  });

  it('desligar exige false explícito; valor inválido é rejeitado', async () => {
    const off = await parseEnv({ NODE_ENV: 'test', BITRIX_EXTRACTION_PURGE_ENABLED: 'false' });
    expect(off.success).toBe(true);
    if (off.success) expect(off.data.BITRIX_EXTRACTION_PURGE_ENABLED).toBe(false);
    expect(
      (await parseEnv({ NODE_ENV: 'test', BITRIX_EXTRACTION_PURGE_ENABLED: 'off' })).success,
    ).toBe(false);
  });
});

describe('quota de bytes do spool — desligada por padrão, warn antes de enforce', () => {
  it('defaults: tetos 0 (desligado) e modo warn', async () => {
    const result = await parseEnv({ NODE_ENV: 'test' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.BITRIX_EXTRACTION_SPOOL_MAX_BYTES_PER_RUN).toBe(0);
      expect(result.data.BITRIX_EXTRACTION_SPOOL_MAX_BYTES_PER_ORG).toBe(0);
      expect(result.data.BITRIX_EXTRACTION_SPOOL_QUOTA_MODE).toBe('warn');
    }
  });

  it('aceita tetos positivos e enforce explícito; rejeita negativo e modo inválido', async () => {
    const ok = await parseEnv({
      NODE_ENV: 'test',
      BITRIX_EXTRACTION_SPOOL_MAX_BYTES_PER_RUN: '1048576',
      BITRIX_EXTRACTION_SPOOL_MAX_BYTES_PER_ORG: '0',
      BITRIX_EXTRACTION_SPOOL_QUOTA_MODE: 'enforce',
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.BITRIX_EXTRACTION_SPOOL_MAX_BYTES_PER_RUN).toBe(1048576);
    expect(
      (await parseEnv({ NODE_ENV: 'test', BITRIX_EXTRACTION_SPOOL_MAX_BYTES_PER_RUN: '-1' }))
        .success,
    ).toBe(false);
    expect(
      (await parseEnv({ NODE_ENV: 'test', BITRIX_EXTRACTION_SPOOL_QUOTA_MODE: 'block' })).success,
    ).toBe(false);
  });
});
