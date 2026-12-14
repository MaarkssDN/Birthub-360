import { describe, expect, it } from 'vitest';
import type { ApiKeyAuditEvent } from '../apiKeys.api.js';
import { auditCsvFilename, buildAuditCsv } from '../auditCsv.js';

const event: ApiKeyAuditEvent = {
  id: 'e1',
  action: 'API_KEY_ACCESS_DENIED',
  entity: 'APIKey',
  entityId: 'k1',
  actorId: 'apikey:k1',
  apiKeyId: 'k1',
  reason: 'revoked',
  scope: 'leads:read',
  route: 'GET /api/v1/leads',
  status: 401,
  keyName: 'Integração Parceiro',
  keyScopes: ['leads:read'],
  timestamp: '2026-12-13T00:00:00.000Z',
};

describe('buildAuditCsv', () => {
  it('colunas estáveis, BOM e CRLF no padrão da casa', () => {
    const csv = buildAuditCsv([event]);
    expect(csv).toBe(
      '\uFEFFdata_iso;acao;chave_id;chave_nome;motivo;escopo;rota;status\r\n' +
        '2026-12-13T00:00:00.000Z;API_KEY_ACCESS_DENIED;k1;Integração Parceiro;revoked;leads:read;GET /api/v1/leads;401',
    );
  });

  it('vazio gera só o cabeçalho', () => {
    expect(buildAuditCsv([])).toBe(
      '\uFEFFdata_iso;acao;chave_id;chave_nome;motivo;escopo;rota;status',
    );
  });

  it('escape de aspas, ponto e vírgula e quebra de linha; nulos vazios', () => {
    const csv = buildAuditCsv([
      {
        ...event,
        apiKeyId: null,
        keyName: 'nome; "citado"\nsegunda linha',
        reason: null,
        scope: null,
        route: null,
        status: null,
      },
    ]);
    expect(csv).toContain(';;"nome; ""citado""\nsegunda linha";;;;');
  });

  it('anti-fórmula prefixa apóstrofo em = + - @', () => {
    for (const keyName of ['=SOMA(A1:A2)', '+cmd', '-cmd', '@cmd', '  =cmd']) {
      const csv = buildAuditCsv([{ ...event, keyName }]);
      expect(csv).toContain(`;'${keyName};`);
    }
  });

  it('nome do arquivo leva a data', () => {
    expect(auditCsvFilename(new Date('2026-12-13T10:00:00.000Z'))).toBe(
      'auditoria-chaves-api-2026-12-13.csv',
    );
  });
});
