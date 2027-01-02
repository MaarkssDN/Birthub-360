import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BITRIX_FIELD_MAP } from '../bitrixFieldMap.js';

/**
 * Contrato mapa × portal: `bitrix_fields.json` (raiz do repo) é o snapshot real de
 * `crm.lead.fields` do portal birthhub360. Sem este teste, um código UF_CRM digitado errado
 * ou um tipo trocado no mapa só aparece em produção como campo que nunca sincroniza.
 * O snapshot é só de Lead — códigos de Deal são validados por formato/unicidade aqui e
 * contra o portal em runtime por `fetchEnumMaps` (warn de código ausente/tipo trocado).
 */
const snapshot = JSON.parse(readFileSync(join(process.cwd(), 'bitrix_fields.json'), 'utf8')) as {
  result: Record<string, { type: string; isMultiple?: boolean }>;
};

/** Códigos de Lead ainda não confirmados no snapshot — exceção explícita, não silêncio. */
const LEAD_CODES_NOT_IN_SNAPSHOT = new Set([
  // 'Data do contrato assinado': código não consta no snapshot atual do portal; confirmar
  // no Bitrix (criar o campo ou corrigir o código) e remover daqui.
  'UF_CRM_1770928318695',
]);

const PORTAL_TYPE: Record<string, string> = {
  enumeration: 'enumeration',
  boolean_sim_nao: 'enumeration',
  string: 'string',
  double: 'double',
  date: 'date',
  url: 'url',
};

describe('BITRIX_FIELD_MAP × snapshot do portal (bitrix_fields.json)', () => {
  it('todo leadCode existe no snapshot com o tipo declarado no mapa', () => {
    const problems: string[] = [];
    for (const mapping of BITRIX_FIELD_MAP) {
      if (!mapping.leadCode || LEAD_CODES_NOT_IN_SNAPSHOT.has(mapping.leadCode)) continue;
      const portalField = snapshot.result[mapping.leadCode];
      if (!portalField) {
        problems.push(`${mapping.label}: ${mapping.leadCode} ausente no portal`);
      } else if (portalField.type !== PORTAL_TYPE[mapping.type]) {
        problems.push(`${mapping.label}: mapa diz ${mapping.type}, portal diz ${portalField.type}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('exceções do snapshot continuam sendo só as declaradas (não crescer em silêncio)', () => {
    const missing = BITRIX_FIELD_MAP.filter((m) => m.leadCode && !snapshot.result[m.leadCode]).map(
      (m) => m.leadCode,
    );
    expect(new Set(missing)).toEqual(LEAD_CODES_NOT_IN_SNAPSHOT);
  });

  it('códigos e alvos são únicos e bem-formados nas duas entidades', () => {
    const codes = BITRIX_FIELD_MAP.flatMap((m) => [m.leadCode, m.dealCode]).filter(Boolean);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^UF_CRM_[A-Z0-9_]+$/);

    const targets = BITRIX_FIELD_MAP.map((m) => `${m.target.kind}:${m.target.field}`);
    expect(new Set(targets).size).toBe(targets.length);
  });

  it('toda entrada mapeia ao menos uma entidade', () => {
    for (const mapping of BITRIX_FIELD_MAP) {
      expect(mapping.leadCode ?? mapping.dealCode, mapping.label).toBeTruthy();
    }
  });
});
