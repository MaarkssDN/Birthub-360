import { describe, expect, it } from 'vitest';
import type { ApiKeyActivationStatus } from '../apiKeys.api.js';
import { buildApiKeySummaryText, summaryTextFilename } from '../summaryText.js';

const status: ApiKeyActivationStatus = {
  generatedAt: '2026-12-13T12:00:00.000Z',
  globalKillSwitchEnabled: false,
  organizationFlagEnabled: true,
  effectiveEnabled: false,
  organizationFlagKey: 'API_KEY_ACCESS_ENABLED',
  scopes: {
    grantable: ['leads:read', 'leads:write', 'deals:write'],
    reserved: ['webhooks:manage'],
  },
  legacySummary: { total: 5, legacyInert: 1, revoked: 2 },
  expirationSummary: { windowDays: 30, expiringSoon: 2, expired: 1 },
  usageSummary: { windowDays: 90, neverUsed: 1, stale: 3 },
  deniedSummary: {
    windowDays: 7,
    total: 3,
    byReason: { revoked: 2, insufficient_scope: 1, expired: 0 },
  },
  writeSummary: {
    windowDays: 7,
    total: 4,
    byScope: { 'leads:write': 3, other: 1, 'deals:write': 0 },
  },
  lifecycleSummary: { windowDays: 7, created: 2, revoked: 1 },
  scopeSummary: {
    usableKeys: 4,
    oldestUsableCreatedAt: '2026-11-01T00:00:00.000Z',
    byScope: { 'leads:read': 4, 'leads:write': 2, 'deals:write': 0 },
  },
};

describe('summaryTextFilename', () => {
  it('nome datado do .txt do resumo', () => {
    expect(summaryTextFilename(new Date('2026-12-13T12:00:00.000Z'))).toBe(
      'resumo-chaves-api-2026-12-13.txt',
    );
  });
});

describe('buildApiKeySummaryText', () => {
  it('texto exato com travas, contagens, quebras e datas; sem nome/id/segredo', () => {
    const text = buildApiKeySummaryText(status);
    expect(text).toBe(
      [
        'Resumo das chaves de API',
        'Gerado em: 2026-12-13T12:00:00.000Z',
        'Kill switch global: desligada',
        'Flag da organização: ligada',
        'Acesso efetivo: desligada',
        'Escopos concedíveis: leads:read, leads:write, deals:write',
        'Escopos reservados: webhooks:manage',
        'Chaves utilizáveis: 4 de 5 (4 leads:read, 2 leads:write)',
        'Chave utilizável mais antiga criada em: 2026-11-01T00:00:00.000Z',
        'Legadas inertes: 1 de 5',
        'Revogadas: 2 de 5',
        'Expirando em 30 dias: 2; expiradas: 1',
        'Sem uso recente (90 dias): nunca usadas 1; sem uso 3',
        'Negações (7 dias): 3 (2 por chave revogada, 1 por escopo insuficiente)',
        'Escritas (7 dias): 4 (3 leads:write, 1 outro escopo)',
        'Ciclo (7 dias): criadas 2; revogadas 1',
      ].join('\n'),
    );
    expect(text).not.toContain('bhk_');
    expect(text.toLowerCase()).not.toContain('hash');
    expect(text).not.toContain('API_KEY_ACCESS_ENABLED');
  });

  it('zeros aparecem sem quebra vazia', () => {
    const text = buildApiKeySummaryText({
      ...status,
      legacySummary: { total: 0, legacyInert: 0, revoked: 0 },
      expirationSummary: { windowDays: 30, expiringSoon: 0, expired: 0 },
      usageSummary: { windowDays: 90, neverUsed: 0, stale: 0 },
      deniedSummary: { windowDays: 7, total: 0, byReason: { revoked: 0 } },
      writeSummary: { windowDays: 7, total: 0, byScope: { other: 0 } },
      lifecycleSummary: { windowDays: 7, created: 0, revoked: 0 },
      scopeSummary: { usableKeys: 0, oldestUsableCreatedAt: null, byScope: {} },
    });
    expect(text).toContain('Chaves utilizáveis: 0 de 0\n');
    expect(text).toContain('Chave utilizável mais antiga criada em: nenhuma');
    expect(text).toContain('Legadas inertes: 0 de 0');
    expect(text).toContain('Revogadas: 0 de 0');
    expect(text).toContain('Negações (7 dias): 0\n');
    expect(text).toContain('Escritas (7 dias): 0\n');
    expect(text).not.toContain('()');
  });

  it('campos ausentes/inválidos viram zero ou não informado, sem inventar', () => {
    const text = buildApiKeySummaryText({
      generatedAt: 'data-quebrada',
      scopeSummary: { usableKeys: Number.NaN, oldestUsableCreatedAt: 'quebrada', byScope: {} },
    });
    expect(text).toContain('Gerado em: não informado');
    expect(text).toContain('Kill switch global: desligada');
    expect(text).toContain('Escopos concedíveis: nenhum');
    expect(text).toContain('Chaves utilizáveis: 0 de 0');
    expect(text).toContain('Revogadas: 0 de 0');
    expect(text).toContain('Chave utilizável mais antiga criada em: nenhuma');
    expect(text).toContain('Expirando em 30 dias: 0; expiradas: 0');
    expect(text).toContain('Sem uso recente (90 dias): nunca usadas 0; sem uso 0');
    expect(text).toContain('Ciclo (7 dias): criadas 0; revogadas 0');
    expect(text).not.toContain('NaN');
    expect(text).not.toContain('Invalid Date');
  });
});
