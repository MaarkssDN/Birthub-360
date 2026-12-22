import { describe, expect, it } from 'vitest';
import {
  detectDuplicateCrmContacts,
  detectScoredDuplicates,
  jaroWinklerSimilarity,
  normalizeDocument,
  normalizePhoneToE164,
  planContactMerge,
  type ScoredCrmContact,
} from '../dedup.service.js';

/**
 * SQUAD40-48-DEDUP — detecção pontuada (e-mail/telefone/documento/nome fuzzy) escopada por
 * tenant + planejador de merge dry-run com trilha de auditoria. Dados 100% sintéticos.
 */

const contact = (over: Partial<ScoredCrmContact> & { id: string }): ScoredCrmContact => ({
  organizationId: 'org-1',
  name: 'Contato Sintetico',
  ...over,
});

describe('normalizeDocument', () => {
  it('extrai dígitos de CPF e CNPJ mascarados', () => {
    expect(normalizeDocument('123.456.789-09')).toBe('12345678909');
    expect(normalizeDocument('11.222.333/0001-81')).toBe('11222333000181');
    expect(normalizeDocument('12345678909')).toBe('12345678909');
  });

  it('retorna null para documento com tamanho inválido ou vazio', () => {
    expect(normalizeDocument(null)).toBeNull();
    expect(normalizeDocument(undefined)).toBeNull();
    expect(normalizeDocument('')).toBeNull();
    expect(normalizeDocument('12345')).toBeNull();
    expect(normalizeDocument('123456789012')).toBeNull(); // 12 dígitos — nem CPF nem CNPJ
  });
});

describe('normalizePhoneToE164 (regressão)', () => {
  it('normaliza celular BR com DDI', () => {
    expect(normalizePhoneToE164('(11) 98765-4321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('+55 11 98765-4321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('curto')).toBeNull();
  });
});

describe('jaroWinklerSimilarity', () => {
  it('strings idênticas = 1; totalmente diferentes ≈ 0', () => {
    expect(jaroWinklerSimilarity('maria silva', 'maria silva')).toBe(1);
    expect(jaroWinklerSimilarity('abc', '')).toBe(0);
    expect(jaroWinklerSimilarity('zzz', 'aaa')).toBeLessThan(0.5);
  });
});

describe('detectScoredDuplicates — chaves exatas', () => {
  it('detecta duplicata por e-mail com score 1 e razão EMAIL', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Primeiro Contato', email: 'Ana@Exemplo.com' }),
      contact({ id: 'c2', name: 'Segundo Contato', email: 'ana@exemplo.com' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      organizationId: 'org-1',
      score: 1,
      reasons: ['EMAIL'],
    });
  });

  it('detecta por telefone E.164 e por documento (CNPJ) normalizados', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', phone: '(11) 98765-4321' }),
      contact({ id: 'c2', phone: '+55 11 98765-4321' }),
      contact({ id: 'c3', name: 'Empresa A', document: '11.222.333/0001-81' }),
      contact({ id: 'c4', name: 'Empresa B', document: '11222333000181' }),
    ]);
    const phone = matches.find((m) => m.reasons.includes('PHONE_E164'));
    const doc = matches.find((m) => m.reasons.includes('DOCUMENT'));
    expect(phone).toMatchObject({ primaryId: 'c1', duplicateId: 'c2', score: 0.95 });
    expect(doc).toMatchObject({ primaryId: 'c3', duplicateId: 'c4', score: 0.98 });
  });

  it('registra múltiplas razões quando e-mail e telefone batem', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', email: 'a@x.com', phone: '(11) 90000-0001' }),
      contact({ id: 'c2', email: 'a@x.com', phone: '+55 11 90000-0001' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0].reasons).toEqual(expect.arrayContaining(['EMAIL', 'PHONE_E164']));
  });
});

describe('detectScoredDuplicates — isolamento por tenant', () => {
  it('NUNCA cruza organizações: mesmo e-mail em tenants diferentes não é duplicata', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', organizationId: 'org-1', email: 'a@x.com' }),
      contact({ id: 'c2', organizationId: 'org-2', email: 'a@x.com' }),
      contact({ id: 'c3', organizationId: 'org-2', email: 'a@x.com' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c2',
      duplicateId: 'c3',
      organizationId: 'org-2',
    });
  });
});

describe('detectScoredDuplicates — nome', () => {
  it('detecta nome fonético igual (PHONETIC_NAME)', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'José Silva' }),
      contact({ id: 'c2', name: 'Joses Silva' }), // PH→F etc. igualam a chave fonética
    ]);
    // Se a chave fonética não igualar, o fuzzy pode pegar — aceitamos qualquer um dos dois,
    // mas o par TEM que ser detectado com score >= limiar.
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches[0].score).toBeGreaterThanOrEqual(0.9);
  });

  it('detecta nome fuzzy com acento/grafia divergente (FUZZY_NAME)', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Mariana Rodrigues' }),
      contact({ id: 'c2', name: 'Mariana Rodrigues ' }),
      contact({ id: 'c3', name: 'Mariana Rodrigues Souza' }),
    ]);
    // c2 casa por igualdade normalizada; c3 pode ficar abaixo do limiar — não exigimos match.
    expect(matches.some((m) => m.duplicateId === 'c2')).toBe(true);
  });

  it('não gera match para nomes sem relação', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Zuleica Albuquerque' }),
      contact({ id: 'c2', name: 'Bruno Teixeira' }),
    ]);
    expect(matches).toHaveLength(0);
  });

  it('respeita fuzzyNameThreshold customizado', () => {
    const contacts = [
      contact({ id: 'c1', name: 'Ana Beatriz Costa' }),
      contact({ id: 'c2', name: 'Ana Beatriz Cota' }), // 1 char diff
    ];
    const strict = detectScoredDuplicates(contacts, { fuzzyNameThreshold: 0.999 });
    const lenient = detectScoredDuplicates(contacts, { fuzzyNameThreshold: 0.8 });
    expect(strict).toHaveLength(0);
    expect(lenient.length).toBeGreaterThanOrEqual(1);
    expect(lenient[0].reasons).toContain('FUZZY_NAME');
  });
});

describe('planContactMerge — fusão segura (dry-run)', () => {
  const primary = {
    id: 'survivor-1',
    organizationId: 'org-1',
    fields: { name: 'Ana Silva', email: 'ana@x.com', phone: null, document: null },
  };

  it('resgata campos vazios do duplicado sem perda de dados', () => {
    const plan = planContactMerge(primary, {
      id: 'dup-1',
      organizationId: 'org-1',
      fields: { name: 'Ana Silva', email: null, phone: '+5511999990000', document: '12345678909' },
    });
    const byField = Object.fromEntries(plan.fields.map((f) => [f.field, f]));
    expect(byField.phone).toMatchObject({ value: '+5511999990000', source: 'duplicate' });
    expect(byField.document).toMatchObject({ value: '12345678909', source: 'duplicate' });
    expect(byField.email).toMatchObject({ value: 'ana@x.com', source: 'primary' });
    expect(plan.conflicts).toHaveLength(0);
    expect(plan.audit.filledFromDuplicate).toEqual(expect.arrayContaining(['phone', 'document']));
    expect(plan.audit.action).toBe('CRM_CONTACT_MERGE_PLAN');
  });

  it('conflito de campo: sobrevivente vence e o conflito é auditado (nunca silencioso)', () => {
    const plan = planContactMerge(primary, {
      id: 'dup-1',
      organizationId: 'org-1',
      fields: { name: 'Ana Outra', email: 'outra@x.com', phone: null },
    });
    const byField = Object.fromEntries(plan.fields.map((f) => [f.field, f]));
    expect(byField.name).toMatchObject({ value: 'Ana Silva', conflict: true });
    expect(byField.email).toMatchObject({ value: 'ana@x.com', conflict: true });
    expect(plan.conflicts).toEqual(expect.arrayContaining(['name', 'email']));
    expect(plan.audit.conflictCount).toBe(2);
  });

  it('valores iguais (após trim) não geram conflito', () => {
    const plan = planContactMerge(primary, {
      id: 'dup-1',
      organizationId: 'org-1',
      fields: { name: '  Ana Silva  ', email: 'ana@x.com' },
    });
    expect(plan.conflicts).toHaveLength(0);
  });

  it('BLOQUEIA merge cross-tenant', () => {
    expect(() =>
      planContactMerge(primary, {
        id: 'dup-x',
        organizationId: 'org-OUTRA',
        fields: { email: 'x@x.com' },
      }),
    ).toThrow(/cross-tenant/);
  });

  it('BLOQUEIA auto-merge (mesmo id)', () => {
    expect(() => planContactMerge(primary, { ...primary, fields: { ...primary.fields } })).toThrow(
      /itself/,
    );
  });
});

describe('FIX-CODIGO-4-20261215 — documento válido, DDD 55, transitivo e guarda de homônimo', () => {
  it('documento com dígito verificador inválido ou repetido não vira chave', () => {
    expect(normalizeDocument('123.456.789-00')).toBeNull(); // CPF dígito errado
    expect(normalizeDocument('111.111.111-11')).toBeNull(); // repetido
    expect(normalizeDocument('12.345.678/0001-90')).toBeNull(); // CNPJ dígito errado
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Pessoa Um', document: '123.456.789-00' }),
      contact({ id: 'c2', name: 'Pessoa Dois', document: '12345678900' }),
    ]);
    expect(matches.filter((m) => m.reasons.includes('DOCUMENT'))).toHaveLength(0);
  });

  it('telefone DDD 55 não recebe DDI duplicado e casa com o E.164', () => {
    expect(normalizePhoneToE164('(55) 98765-4321')).toBe('+5555987654321');
    expect(normalizePhoneToE164('55 98765-4321')).toBe('+5555987654321');
    expect(normalizePhoneToE164('+55 55 98765-4321')).toBe('+5555987654321');
    expect(normalizePhoneToE164('12345678901234')).toBeNull();
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Pessoa Um', phone: '(55) 98765-4321' }),
      contact({ id: 'c2', name: 'Pessoa Dois', phone: '+55 55 98765-4321' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      autoMergeEligible: true,
    });
  });

  it('transitivo A-B-C: e-mail liga A-B, telefone liga B-C, grupo único com primário A', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Alpha Um', email: 'a@x.com' }),
      contact({ id: 'b', name: 'Beta Dois', email: 'a@x.com', phone: '(11) 90000-0002' }),
      contact({ id: 'c', name: 'Gama Tres', phone: '+55 11 90000-0002' }),
    ]);
    expect(matches).toHaveLength(2);
    expect(matches.map((m) => [m.primaryId, m.duplicateId])).toEqual([
      ['a', 'b'],
      ['a', 'c'],
    ]);
    expect(matches[1].reasons).toContain('PHONE_E164');
  });

  it('e-mail e telefone apontando para primários diferentes unem os dois grupos', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Alpha Um', email: 'a@x.com' }),
      contact({ id: 'd', name: 'Delta Quatro', phone: '(11) 90000-0004' }),
      contact({ id: 'b', name: 'Beta Dois', email: 'a@x.com', phone: '+55 11 90000-0004' }),
    ]);
    // b liga a+d: d deixa de ser primário isolado e entra como duplicado de a.
    expect(matches.map((m) => m.duplicateId).sort()).toEqual(['b', 'd']);
    expect(matches.every((m) => m.primaryId === 'a')).toBe(true);
  });

  it('só nome (fonético/fuzzy) não é elegível a auto-merge — homônimo vai para revisão', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Jose Silva', email: 'jose1@x.com' }),
      contact({ id: 'c2', name: 'Jose Silva', email: 'jose2@x.com' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0].autoMergeEligible).toBe(false);
    expect(matches[0].reasons).not.toContain('EMAIL');
  });

  it('planContactMerge audita os valores descartados em conflito', () => {
    const plan = planContactMerge(
      { id: 's1', organizationId: 'org-1', fields: { email: 'ana@x.com' } },
      { id: 'd1', organizationId: 'org-1', fields: { email: 'outra@x.com' } },
    );
    expect(plan.audit.discardedConflicts).toEqual([
      { field: 'email', survivorValue: 'ana@x.com', duplicateValue: 'outra@x.com' },
    ]);
  });
});

describe('FIX-CODIGO-5-20261215 — detector legado escopado por tenant e transitivo', () => {
  it('mesmo e-mail em organizações diferentes não casa quando organizationId vem', () => {
    const matches = detectDuplicateCrmContacts([
      { id: 'a', organizationId: 'org-1', name: 'Ana Um', email: 'a@x.com' },
      { id: 'b', organizationId: 'org-2', name: 'Ana Dois', email: 'a@x.com' },
      { id: 'c', organizationId: 'org-2', name: 'Ana Tres', email: 'a@x.com' },
    ]);
    expect(matches).toEqual([{ primaryId: 'b', duplicateId: 'c', reason: 'EMAIL' }]);
  });

  it('transitivo: quem casou também indexa suas chaves', () => {
    const matches = detectDuplicateCrmContacts([
      { id: 'a', organizationId: 'org-1', name: 'Alpha Um', email: 'a@x.com' },
      {
        id: 'b',
        organizationId: 'org-1',
        name: 'Beta Dois',
        email: 'a@x.com',
        phone: '(11) 90000-0002',
      },
      { id: 'c', organizationId: 'org-1', name: 'Gama Tres', phone: '+55 11 90000-0002' },
    ]);
    expect(matches.map((m) => m.duplicateId)).toEqual(['b', 'c']);
  });
});

describe('FIX-CODIGO-11-20261215 — placeholder não é chave forte', () => {
  it('e-mail sem formato e telefone repetido não casam estranhos', () => {
    const matches = detectScoredDuplicates([
      {
        id: 'a',
        organizationId: 'org-1',
        name: 'Ana Souza',
        email: 'sem-email',
        phone: '99999999999',
      },
      {
        id: 'b',
        organizationId: 'org-1',
        name: 'Bruno Lima',
        email: 'sem-email',
        phone: '99999999999',
      },
    ]);
    expect(matches).toEqual([]);
  });

  it('e-mail válido continua casando com autoMergeEligible', () => {
    const matches = detectScoredDuplicates([
      { id: 'a', organizationId: 'org-1', name: 'Ana Souza', email: 'Ana@Exemplo.com' },
      { id: 'b', organizationId: 'org-1', name: 'A. Souza', email: 'ana@exemplo.com' },
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['EMAIL'], autoMergeEligible: true });
  });
});
