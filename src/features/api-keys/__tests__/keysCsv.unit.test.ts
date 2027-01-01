import { describe, expect, it } from 'vitest';
import type { ApiKeyListItem } from '../apiKeys.api.js';
import { buildKeysCsv, keysCsvFilename } from '../keysCsv.js';

const key: ApiKeyListItem = {
  id: 'k1',
  name: 'Integração Parceiro',
  scopes: ['leads:read', 'deals:read'],
  legacyInert: false,
  legacyReason: null,
  invalidScopes: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  expiresAt: '2027-12-01T00:00:00.000Z',
  lastUsedAt: '2026-12-12T00:00:00.000Z',
  revokedAt: null,
};

describe('buildKeysCsv', () => {
  it('colunas seguras estáveis, BOM e CRLF; estado vem do painel', () => {
    const csv = buildKeysCsv([key], () => 'ativa');
    expect(csv).toBe(
      '\uFEFFid;nome;escopos;estado;criada_iso;expira_iso;ultimo_uso_iso;revogada_iso\r\n' +
        'k1;Integração Parceiro;leads:read deals:read;ativa;' +
        '2026-12-01T00:00:00.000Z;2027-12-01T00:00:00.000Z;2026-12-12T00:00:00.000Z;',
    );
    // Nunca segredo/hash: nem coluna nem valor bhk_ no arquivo.
    expect(csv).not.toContain('bhk_');
    expect(csv.toLowerCase()).not.toContain('hash');
    expect(csv.toLowerCase()).not.toContain('segredo');
  });

  it('vazio gera só o cabeçalho; nulos viram célula vazia', () => {
    expect(buildKeysCsv([], () => 'ativa')).toBe(
      '\uFEFFid;nome;escopos;estado;criada_iso;expira_iso;ultimo_uso_iso;revogada_iso',
    );
    const csv = buildKeysCsv(
      [
        {
          ...key,
          scopes: [],
          expiresAt: null,
          lastUsedAt: null,
          revokedAt: '2026-12-10T00:00:00.000Z',
        },
      ],
      () => 'revogada',
    );
    expect(csv).toContain(
      'k1;Integração Parceiro;;revogada;2026-12-01T00:00:00.000Z;;;2026-12-10T00:00:00.000Z',
    );
  });

  it('escape de aspas/ponto e vírgula/quebra e anti-fórmula no nome', () => {
    const csv = buildKeysCsv([{ ...key, name: '=cmd; "citado"\nlinha' }], () => 'ativa');
    expect(csv).toContain(`;"'=cmd; ""citado""\nlinha";`);
    for (const name of ['+cmd', '-cmd', '@cmd', '  =cmd']) {
      expect(buildKeysCsv([{ ...key, name }], () => 'ativa')).toContain(`;'${name};`);
    }
  });

  it('nome do arquivo leva a data', () => {
    expect(keysCsvFilename(new Date('2026-12-13T10:00:00.000Z'))).toBe('chaves-api-2026-12-13.csv');
  });
});
