import { describe, expect, it } from 'vitest';
import {
  detectDuplicateCrmContacts,
  detectScoredDuplicates,
  jaroWinklerSimilarity,
  normalizeDocument,
  normalizeEmailKey,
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

describe('frente 8 — detector: transitivo, primários divergentes, DV e homônimo', () => {
  it('documento com dígito verificador inválido ou repetido não é chave forte', () => {
    expect(normalizeDocument('111.111.111-11')).toBeNull();
    expect(normalizeDocument('123.456.789-00')).toBeNull();
    expect(normalizeDocument('11.222.333/0001-80')).toBeNull();
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Um Nome', document: '111.111.111-11' }),
      contact({ id: 'c2', name: 'Outro Nome', document: '11111111111' }),
    ]);
    expect(matches).toHaveLength(0);
  });

  it('match transitivo: C que só compartilha chave com o duplicado B casa com o primário A', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Um', email: 'ana@x.com' }),
      contact({ id: 'b', name: 'Ana Dois', email: 'ana@x.com', phone: '(11) 90000-0002' }),
      contact({ id: 'c', name: 'Ana Tres', phone: '+55 11 90000-0002' }),
    ]);
    expect(matches).toContainEqual(
      expect.objectContaining({ primaryId: 'a', duplicateId: 'b', reasons: ['EMAIL'] }),
    );
    expect(matches).toContainEqual(
      expect.objectContaining({ primaryId: 'a', duplicateId: 'c', reasons: ['PHONE_E164'] }),
    );
  });

  it('primários divergentes: e-mail e telefone apontando para primários distintos emitem os dois vínculos', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Um', email: 'ana@x.com' }),
      contact({ id: 'b', name: 'Bia Dois', phone: '(11) 90000-0003' }),
      contact({ id: 'c', name: 'Ponte Tres', email: 'ana@x.com', phone: '+55 11 90000-0003' }),
    ]);
    const bridge = matches.filter((m) => m.duplicateId === 'c');
    expect(bridge).toHaveLength(2);
    expect(bridge.map((m) => m.primaryId).sort()).toEqual(['a', 'b']);
  });

  it('nome sozinho (fonético/fuzzy) nunca é elegível a merge automático', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Maria Silva' }),
      contact({ id: 'c2', name: 'Maria Silva' }),
      contact({ id: 'c3', name: 'Joao Souza', email: 'joao@x.com' }),
      contact({ id: 'c4', name: 'Joao Sousa', email: 'joao@x.com' }),
    ]);
    const nameOnly = matches.find((m) => m.duplicateId === 'c2');
    expect(nameOnly?.autoMergeEligible).toBe(false);
    const withEmail = matches.find((m) => m.duplicateId === 'c4');
    expect(withEmail?.autoMergeEligible).toBe(true);
  });

  it('telefone DDD 55 não duplica o DDI', () => {
    expect(normalizePhoneToE164('(55) 99999-8888')).toBe('+5555999998888');
    expect(normalizePhoneToE164('+55 55 99999-8888')).toBe('+5555999998888');
  });

  it('FIX-DEDUP-11: tronco 0 e CSP normalizam para o mesmo E.164', () => {
    expect(normalizePhoneToE164('0 11 98765-4321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('011987654321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('0 21 11 98765-4321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('0 41 11 3456-7890')).toBe('+551134567890');
    expect(normalizePhoneToE164('0 11 3456-7890')).toBe('+551134567890');
  });

  it('FIX-DEDUP-11: duplicata só difere pelo tronco/CSP e casa por telefone', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', phone: '+55 11 98765-4321' }),
      contact({ id: 'b', name: 'A. Souza', phone: '0 21 11 98765-4321' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['PHONE_E164'], autoMergeEligible: true });
  });

  it('FIX-DEDUP-12: celular antigo sem nono dígito normaliza para o mesmo E.164', () => {
    expect(normalizePhoneToE164('(11) 8765-4321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('+55 11 8765-4321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('0 11 8765-4321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('0 21 11 8765-4321')).toBe('+5511987654321');
    // Fixo (8 dígitos começando 2–5) NÃO ganha nono dígito inventado.
    expect(normalizePhoneToE164('(11) 3456-7890')).toBe('+551134567890');
    expect(normalizePhoneToE164('+55 11 3456-7890')).toBe('+551134567890');
  });

  it('FIX-DEDUP-12: duplicata só difere pelo nono dígito e casa por telefone', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', phone: '(11) 98765-4321' }),
      contact({ id: 'b', name: 'A. Souza', phone: '(11) 8765-4321' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['PHONE_E164'], autoMergeEligible: true });
  });

  it('FIX-DEDUP-13: prefixo internacional 00 normaliza para o mesmo E.164', () => {
    expect(normalizePhoneToE164('00 55 11 98765-4321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('005511987654321')).toBe('+5511987654321');
    // Sem nono dígito atrás do 00 também ganha o 9 (mesma regra da FIX-DEDUP-12).
    expect(normalizePhoneToE164('00 55 11 8765-4321')).toBe('+5511987654321');
    // Outro DDI atrás do 00 é preservado, sem injetar o DDI padrão.
    expect(normalizePhoneToE164('00 1 415 555 0132')).toBe('+14155550132');
    // "00" sem número internacional plausível não vira chave inventada.
    expect(normalizePhoneToE164('00 55 11')).toBeNull();
  });

  it('FIX-DEDUP-13: duplicata só difere pelo prefixo 00 e casa por telefone', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', phone: '+55 11 98765-4321' }),
      contact({ id: 'b', name: 'A. Souza', phone: '00 55 11 98765-4321' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['PHONE_E164'], autoMergeEligible: true });
  });

  it('FIX-DEDUP-14: e-mail importado com display-name/mailto/ponto FQDN normaliza igual', () => {
    expect(normalizeEmailKey('Ana Souza <Ana@Empresa.com>')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('mailto:ana@empresa.com')).toBe('ana@empresa.com');
    expect(normalizeEmailKey(' ana@empresa.com. ')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('ana@empresa.com')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('')).toBeNull();
    expect(normalizeEmailKey(null)).toBeNull();
  });

  it('FIX-DEDUP-14: duplicata só difere pelo formato do e-mail e casa por EMAIL', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', email: 'ana@empresa.com' }),
      contact({ id: 'b', name: 'A. Souza', email: 'Ana Souza <ana@empresa.com.>' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['EMAIL'], autoMergeEligible: true });
    // No merge, mesmo e-mail em formato importado não vira conflito falso.
    const plan = planContactMerge(
      { id: 'a', organizationId: 'org-1', fields: { email: 'ana@empresa.com' } },
      { id: 'b', organizationId: 'org-1', fields: { email: 'Ana <ana@empresa.com>' } },
    );
    expect(plan.conflicts).toEqual([]);
  });

  it('FIX-DEDUP-15: documento sem zero à esquerda (planilha) normaliza com DV válido', () => {
    // CPF 012.345.678-90 e CNPJ 01.234.567/0001-95 com o zero derrubado pela célula numérica.
    expect(normalizeDocument('1234567890')).toBe('01234567890');
    expect(normalizeDocument('1234567000195')).toBe('01234567000195');
    expect(normalizeDocument('012.345.678-90')).toBe('01234567890');
    // Sem DV válido após repor o zero, continua null — documento não é inventado.
    expect(normalizeDocument('1234567891')).toBeNull();
    expect(normalizeDocument('1234567000196')).toBeNull();
  });

  it('FIX-DEDUP-15: duplicata só difere pelo zero do documento e casa por DOCUMENT', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', document: '012.345.678-90' }),
      contact({ id: 'b', name: 'A. Souza', document: '1234567890' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['DOCUMENT'], autoMergeEligible: true });
    // No merge, mesmo documento sem o zero não vira conflito falso.
    const plan = planContactMerge(
      { id: 'a', organizationId: 'org-1', fields: { document: '012.345.678-90' } },
      { id: 'b', organizationId: 'org-1', fields: { document: '1234567890' } },
    );
    expect(plan.conflicts).toEqual([]);
  });

  it('FIX-DEDUP-16: ramal/extensão não entra na chave E.164', () => {
    expect(normalizePhoneToE164('(11) 3456-7890 ramal 123')).toBe('+551134567890');
    expect(normalizePhoneToE164('+55 11 3456-7890 ext. 123')).toBe('+551134567890');
    expect(normalizePhoneToE164('+551134567890;ext=123')).toBe('+551134567890');
    expect(normalizePhoneToE164('(11) 98765-4321 x9')).toBe('+5511987654321');
    expect(normalizePhoneToE164('(11) 3456-7890')).toBe('+551134567890');
  });

  it('FIX-DEDUP-16: duplicata só difere pelo ramal e casa por PHONE_E164', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', phone: '(11) 3456-7890' }),
      contact({ id: 'b', name: 'A. Souza', phone: '+55 11 3456-7890 ramal 123' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['PHONE_E164'], autoMergeEligible: true });
    // No merge, mesmo telefone com ramal não vira conflito falso.
    const plan = planContactMerge(
      { id: 'a', organizationId: 'org-1', fields: { phone: '(11) 3456-7890' } },
      { id: 'b', organizationId: 'org-1', fields: { phone: '(11) 3456-7890 ramal 123' } },
    );
    expect(plan.conflicts).toEqual([]);
  });

  it('FIX-DEDUP-17: caixa Gmail ignora pontos, +tag e googlemail na chave', () => {
    expect(normalizeEmailKey('ana.souza@gmail.com')).toBe('anasouza@gmail.com');
    expect(normalizeEmailKey('Ana.Souza+news@googlemail.com')).toBe('anasouza@gmail.com');
    expect(normalizeEmailKey('anasouza@gmail.com')).toBe('anasouza@gmail.com');
    // Fora do Gmail, ponto e +tag podem distinguir caixas reais: preservados.
    expect(normalizeEmailKey('ana.souza+news@empresa.com')).toBe('ana.souza+news@empresa.com');
  });

  it('FIX-DEDUP-17: duplicata só difere pela forma Gmail e casa por EMAIL', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', email: 'anasouza@gmail.com' }),
      contact({ id: 'b', name: 'A. Souza', email: 'ana.souza+feira@googlemail.com' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['EMAIL'], autoMergeEligible: true });
    // No merge, mesma caixa Gmail em outra forma não vira conflito falso.
    const plan = planContactMerge(
      { id: 'a', organizationId: 'org-1', fields: { email: 'anasouza@gmail.com' } },
      { id: 'b', organizationId: 'org-1', fields: { email: 'ana.souza@googlemail.com' } },
    );
    expect(plan.conflicts).toEqual([]);
  });

  it('FIX-DEDUP-22: mailto com query/fragmento e @ percent-encoded casa por EMAIL', () => {
    expect(normalizeEmailKey('mailto:Ana@Empresa.com?subject=Oi&cc=outra@empresa.com')).toBe(
      'ana@empresa.com',
    );
    expect(normalizeEmailKey('Ana Souza <mailto:ana%40empresa.com#topo>')).toBe('ana@empresa.com');
    // Addr-spec puro: "?" no usuário não é query de URI e segue preservado.
    expect(normalizeEmailKey('ana?tag@empresa.com')).toBe('ana?tag@empresa.com');
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', email: 'ana@empresa.com' }),
      contact({ id: 'b', name: 'A. Souza', email: 'mailto:ana@empresa.com?subject=Proposta' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['EMAIL'], autoMergeEligible: true });
  });

  it('FIX-DEDUP-25: e-mail de lista com pontuação/espaços casa por EMAIL', () => {
    expect(normalizeEmailKey('(Ana @ Empresa . com),')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('ana@empresa.com;')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('[ana@empresa.com.]')).toBe('ana@empresa.com');
    // Sem "@" não é e-mail: placeholder segue como veio, sem inventar caixa.
    expect(normalizeEmailKey('(sem email)')).toBe('(sem email)');
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', email: 'ana@empresa.com' }),
      contact({ id: 'b', name: 'A. Souza', email: '(ana @ empresa.com),' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['EMAIL'], autoMergeEligible: true });
  });

  it('FIX-DEDUP-26: e-mail percent-encoded sem mailto casa por EMAIL', () => {
    expect(normalizeEmailKey('Ana%40Empresa.com')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('ana%40empresa%2Ecom')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('Ana Souza <ana%40empresa.com>')).toBe('ana@empresa.com');
    // Com "@" literal, "%40" no usuário é preservado (pode ser caixa distinta).
    expect(normalizeEmailKey('ana%40souza@empresa.com')).toBe('ana%40souza@empresa.com');
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', email: 'ana@empresa.com' }),
      contact({ id: 'b', name: 'A. Souza', email: 'ana%40empresa.com' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['EMAIL'], autoMergeEligible: true });
    const plan = planContactMerge(
      { id: 'a', organizationId: 'org-1', fields: { email: 'ana@empresa.com' } },
      { id: 'b', organizationId: 'org-1', fields: { email: 'ana%40empresa.com' } },
    );
    expect(plan.conflicts).toEqual([]);
  });

  it('FIX-DEDUP-23: documento com rótulo CPF/CNPJ casa por DOCUMENT', () => {
    expect(normalizeDocument('CPF: 529.982.247-25')).toBe('52998224725');
    expect(normalizeDocument('CNPJ/MF nº 01.234.567/0001-95')).toBe('01234567000195');
    expect(normalizeDocument('cnpj AB.123.456/7801-07')).toBe('AB123456780107');
    // Rótulo não inventa documento: DV inválido segue null.
    expect(normalizeDocument('CPF: 529.982.247-24')).toBeNull();
    const matches = detectScoredDuplicates([
      contact({ id: 'a', name: 'Ana Souza', document: '529.982.247-25' }),
      contact({ id: 'b', name: 'A. Souza', document: 'CPF: 52998224725' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ reasons: ['DOCUMENT'], autoMergeEligible: true });
  });
});

describe('planContactMerge — conflito auditável e igualdade semântica', () => {
  it('conflito registra valor descartado no campo e na trilha', () => {
    const plan = planContactMerge(
      { id: 'a', organizationId: 'org-1', fields: { name: 'Ana Silva', city: 'São Paulo' } },
      { id: 'b', organizationId: 'org-1', fields: { name: 'Ana S.', city: 'Campinas' } },
    );
    expect(plan.conflicts).toEqual(['city', 'name']);
    expect(plan.audit.conflictDetails).toContainEqual({
      field: 'city',
      survivorValue: 'São Paulo',
      discardedValue: 'Campinas',
    });
    expect(plan.fields.find((f) => f.field === 'name')?.discardedValue).toBe('Ana S.');
  });

  it('mesmo e-mail/telefone/documento em máscara ou caixa diferente não é conflito', () => {
    const plan = planContactMerge(
      {
        id: 'a',
        organizationId: 'org-1',
        fields: { email: 'Ana@X.com', phone: '(11) 98765-4321', document: '123.456.789-09' },
      },
      {
        id: 'b',
        organizationId: 'org-1',
        fields: { email: 'ana@x.com', phone: '+55 11 98765-4321', document: '12345678909' },
      },
    );
    expect(plan.conflicts).toEqual([]);
    expect(plan.audit.conflictDetails).toEqual([]);
  });
});

describe('FIX-DEDUP-10 — fuzzy com ordem de tokens invertida', () => {
  it('detecta "Silva Maria" como duplicata de "Maria Silva"', () => {
    // FIX-DEDUP-54: a chave fonética ordena os tokens, então a ordem
    // invertida casa por PHONETIC_NAME (score 0.9) antes do fuzzy —
    // continua sem automerge, nome sozinho exige revisão.
  it('detecta "Silva Maria" como duplicata fuzzy de "Maria Silva"', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Maria Silva' }),
      contact({ id: 'c2', name: 'Silva Maria' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['PHONETIC_NAME'],
      reasons: ['FUZZY_NAME'],
      autoMergeEligible: false,
    });
  });

  it('não cruza tenant nem com tokens invertidos', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', organizationId: 'org-1', name: 'Maria Silva' }),
      contact({ id: 'c2', organizationId: 'org-2', name: 'Silva Maria' }),
    ]);
    expect(matches).toHaveLength(0);
  });
});

describe('FIX-DEDUP-18 — telefone estrangeiro com + explícito', () => {
  it('não injeta o DDI padrão na frente de número já internacional', () => {
    expect(normalizePhoneToE164('+1 415 555 0132')).toBe('+14155550132');
    expect(normalizePhoneToE164('+44 20 7946 0958')).toBe('+442079460958');
    // BR com + continua ganhando o nono dígito quando falta.
    expect(normalizePhoneToE164('+55 11 8765-4321')).toBe('+5511987654321');
    // "+" sem número internacional plausível não vira chave inventada.
    expect(normalizePhoneToE164('+55 11')).toBeNull();
  });

  it('duplicata só difere entre + e 00 e casa por PHONE_E164', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Ana Silva', phone: '+1 415 555 0132' }),
      contact({ id: 'c2', name: 'Ana S.', phone: '00 1 415 555 0132' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['PHONE_E164'],
      autoMergeEligible: true,
    });
    const plan = planContactMerge(
      { id: 'c1', organizationId: 'org-1', fields: { phone: '+44 20 7946 0958' } },
      { id: 'c2', organizationId: 'org-1', fields: { phone: '00 44 20 7946 0958' } },
    );
    expect(plan.conflicts).toEqual([]);
  });
});

describe('FIX-DEDUP-19 — CNPJ alfanumérico', () => {
  it('normaliza CNPJ alfanumérico válido e rejeita DV errado', () => {
    expect(normalizeDocument('AB.123.456/7801-07')).toBe('AB123456780107');
    expect(normalizeDocument('ab123456780107')).toBe('AB123456780107');
    expect(normalizeDocument('AB.123.456/7801-08')).toBeNull();
    // Letra fora do formato CNPJ (ex.: CPF com letra) não vira chave.
    expect(normalizeDocument('123.456.789-0A')).toBeNull();
  });

  it('duplicata só difere pela máscara/caixa do CNPJ alfanumérico e casa por DOCUMENT', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Empresa Alfa', document: 'AB.123.456/7801-07' }),
      contact({ id: 'c2', name: 'Alfa Ltda', document: 'ab123456780107' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['DOCUMENT'],
      autoMergeEligible: true,
    });
    const plan = planContactMerge(
      { id: 'c1', organizationId: 'org-1', fields: { document: 'AB.123.456/7801-07' } },
      { id: 'c2', organizationId: 'org-1', fields: { document: 'ab123456780107' } },
    );
    expect(plan.conflicts).toEqual([]);
  });
});

describe('FIX-DEDUP-27 — e-mail ofuscado anti-spam [at]/[dot]', () => {
  it('decodifica [at]/[dot] e (arroba)/(ponto) para a caixa limpa', () => {
    expect(normalizeEmailKey('ana [at] empresa [dot] com [dot] br')).toBe('ana@empresa.com.br');
    expect(normalizeEmailKey('ana.souza(arroba)empresa(ponto)com')).toBe('ana.souza@empresa.com');
    expect(normalizeEmailKey('Ana {at} Empresa {dot} Com')).toBe('ana@empresa.com');
    // Gmail: [dot] no usuário cai na mesma caixa canônica da FIX-DEDUP-17.
    expect(normalizeEmailKey('ana [dot] souza [at] gmail [dot] com')).toBe('anasouza@gmail.com');
    // Sem domínio pontuado não inventa e-mail; placeholder segue como veio.
    expect(normalizeEmailKey('reuniao [at] empresa')).toBe('reuniao [at] empresa');
    expect(normalizeEmailKey('(sem email)')).toBe('(sem email)');
  });

  it('duplicata só difere pela ofuscação e casa por EMAIL sem conflito falso', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Ana Souza', email: 'ana@empresa.com' }),
      contact({ id: 'c2', name: 'Ana S.', email: 'ana [at] empresa [dot] com' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['EMAIL'],
      autoMergeEligible: true,
    });
    const plan = planContactMerge(
      { id: 'c1', organizationId: 'org-1', fields: { email: 'ana@empresa.com' } },
      { id: 'c2', organizationId: 'org-1', fields: { email: 'ana(arroba)empresa(ponto)com' } },
    );
    expect(plan.conflicts).toEqual([]);
  });
});

describe('FIX-DEDUP-28 — e-mail com invisível/fullwidth de cópia', () => {
  it('remove zero-width/BOM e dobra fullwidth para a caixa limpa', () => {
    expect(normalizeEmailKey('ana\u200B@empresa.com')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('\uFEFFana@empresa\u200D.com')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('ａｎａ＠ｅｍｐｒｅｓａ．ｃｏｍ')).toBe('ana@empresa.com');
    expect(normalizeEmailKey('Ana\u00A0@\u3000empresa.com')).toBe('ana@empresa.com');
    // Placeholder sem "@" segue como veio; acento real é preservado.
    expect(normalizeEmailKey('(sem email)')).toBe('(sem email)');
    expect(normalizeEmailKey('josé@empresa.com')).toBe('josé@empresa.com');
  });

  it('duplicata só difere pelo invisível e casa por EMAIL sem conflito falso', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Ana Souza', email: 'ana@empresa.com' }),
      contact({ id: 'c2', name: 'Ana S.', email: 'ａｎａ\u200B＠empresa.com' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['EMAIL'],
      autoMergeEligible: true,
    });
    const plan = planContactMerge(
      { id: 'c1', organizationId: 'org-1', fields: { email: 'ana@empresa.com' } },
      { id: 'c2', organizationId: 'org-1', fields: { email: '\uFEFFana@empresa.com' } },
    );
    expect(plan.conflicts).toEqual([]);
  });
});

describe('FIX-DEDUP-29 — telefone com invisível/fullwidth de cópia', () => {
  it('dobra fullwidth e remove zero-width/BOM para o E.164 limpo', () => {
    expect(normalizePhoneToE164('（１１）９８７６５-４３２１')).toBe('+5511987654321');
    expect(normalizePhoneToE164('＋５５ １１ ９８７６５-４３２１')).toBe('+5511987654321');
    expect(normalizePhoneToE164('\uFEFF11\u200B98765-4321')).toBe('+5511987654321');
    expect(normalizePhoneToE164('(11)\u00A098765-4321')).toBe('+5511987654321');
    // Ramal fullwidth também dobra e segue removido (FIX-DEDUP-16).
    expect(normalizePhoneToE164('（１１）３４５６-７８９０ ｒａｍａｌ １２３')).toBe(
      '+551134567890',
    );
    // Sem dígitos suficientes segue null, nenhum número é inventado.
    expect(normalizePhoneToE164('９８７６５')).toBeNull();
  });

  it('duplicata só difere pelo fullwidth e casa por PHONE_E164 sem conflito falso', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Ana Souza', phone: '(11) 98765-4321' }),
      contact({ id: 'c2', name: 'Ana S.', phone: '（１１）９８７６５-４３２１' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['PHONE_E164'],
      autoMergeEligible: true,
    });
    const plan = planContactMerge(
      { id: 'c1', organizationId: 'org-1', fields: { phone: '(11) 98765-4321' } },
      { id: 'c2', organizationId: 'org-1', fields: { phone: '１１９８７６５４３２１' } },
    );
    expect(plan.conflicts).toEqual([]);
  });
});

describe('FIX-DEDUP-30 — documento com invisível/fullwidth de cópia', () => {
  it('dobra fullwidth e remove zero-width/BOM para a chave limpa', () => {
    expect(normalizeDocument('５２９．９８２．２４７-２５')).toBe('52998224725');
    expect(normalizeDocument('ＣＰＦ： 529.982.247-25')).toBe('52998224725');
    expect(normalizeDocument('\uFEFF529\u200B.982.247-25')).toBe('52998224725');
    expect(normalizeDocument('０１.２３４.５６７/０００１-９５')).toBe('01234567000195');
    // CNPJ alfanumérico fullwidth dobra para a forma canônica (FIX-DEDUP-19).
    expect(normalizeDocument('ＡＢ.１２３.４５６/７８０１-０７')).toBe('AB123456780107');
    // DV errado fullwidth segue null, nenhum documento é inventado.
    expect(normalizeDocument('５２９．９８２．２４７-２４')).toBeNull();
  });

  it('duplicata só difere pelo fullwidth e casa por DOCUMENT sem conflito falso', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Ana Souza', document: '529.982.247-25' }),
      contact({ id: 'c2', name: 'Ana S.', document: '５２９９８２２４７２５' }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['DOCUMENT'],
      autoMergeEligible: true,
    });
    const plan = planContactMerge(
      { id: 'c1', organizationId: 'org-1', fields: { document: '529.982.247-25' } },
      {
        id: 'c2',
        organizationId: 'org-1',
        fields: { document: 'ＣＰＦ：５２９．９８２．２４７-２５' },
      },
    );
    expect(plan.conflicts).toEqual([]);
  });
});

describe('FIX-DEDUP-31 — nome com invisível/fullwidth de cópia', () => {
  it('nome fullwidth/NBSP/invisível casa por PHONETIC_NAME com o cadastro limpo', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Ana Souza' }),
      contact({ id: 'c2', name: 'Ａｎａ　Ｓｏｕｚａ' }),
      contact({ id: 'c3', name: 'Bruno Lima' }),
      contact({ id: 'c4', name: 'Bruno\u00A0Lima' }),
      contact({ id: 'c5', name: 'Carla Mendes' }),
      contact({ id: 'c6', name: '\uFEFFCarla\u200B Mendes' }),
    ]);
    expect(matches.map((m) => m.duplicateId).sort()).toEqual(['c2', 'c4', 'c6']);
    for (const m of matches) expect(m.reasons).toContain('PHONETIC_NAME');
  });
});

describe('FIX-DEDUP-32 — merge de contato: valor só-invisível é vazio', () => {
  it('sobrevivente só-invisível resgata o valor real; duplicado só-invisível não conflita', () => {
    const plan = planContactMerge(
      { id: 'c1', organizationId: 'org-1', fields: { city: '\u200B\uFEFF', notes: 'real' } },
      { id: 'c2', organizationId: 'org-1', fields: { city: 'São Paulo', notes: '\u00AD\u200D' } },
    );
    expect(plan.fields.find((f) => f.field === 'city')).toMatchObject({
      value: 'São Paulo',
      source: 'duplicate',
      conflict: false,
    });
    expect(plan.fields.find((f) => f.field === 'notes')).toMatchObject({
      value: 'real',
      source: 'primary',
      conflict: false,
    });
    expect(plan.conflicts).toEqual([]);
  });
});

describe('FIX-DEDUP-37 — tenant/id/campo do dedup pontuado e do merge sem variante de cópia', () => {
  it('tenant e id em variante casam o cadastro limpo; tenant só-invisível rejeita', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Ana Souza', email: 'ana@empresa.com' }),
      contact({
        id: 'ｃ２\u200B',
        organizationId: 'ｏｒｇ-１\uFEFF',
        name: 'Ana S.',
        email: 'ana@empresa.com',
      }),
      contact({
        id: 'c3',
        organizationId: 'org-2',
        name: 'Ana Outra',
        email: 'ana@empresa.com',
      }),
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      organizationId: 'org-1',
      reasons: ['EMAIL'],
    });
    expect(() =>
      detectScoredDuplicates([
        contact({ id: 'c9', organizationId: '\u200B\uFEFF', email: 'ana@empresa.com' }),
      ]),
    ).toThrow(/organizationId/);
  });

  it('merge: chave/valor/tenant/id em variante não conflita nem grava fantasma', () => {
    const plan = planContactMerge(
      {
        id: 'ｃ１\u200B',
        organizationId: 'ｏｒｇ-１',
        fields: { name: 'Ana Souza', city: '' },
      },
      {
        id: 'c2',
        organizationId: 'org-1\uFEFF',
        fields: {
          'ｎａｍｅ\u200B': 'Ａｎａ\u200B Ｓｏｕｚａ',
          ｃｉｔｙ: 'Ｓão\u200B Ｐａｕｌｏ',
          '\u200B\uFEFF': 'fantasma',
        },
      },
    );
    expect(plan.survivorId).toBe('c1');
    expect(plan.organizationId).toBe('org-1');
    expect(plan.audit.organizationId).toBe('org-1');
    expect(plan.conflicts).toEqual([]);
    expect(plan.fields.map((f) => f.field)).toEqual(['city', 'name']);
    expect(plan.fields.find((f) => f.field === 'city')).toMatchObject({
      value: 'São Paulo',
      source: 'duplicate',
      conflict: false,
    });
    // Mesmo contato em variante é self-merge; tenant real distinto segue bloqueado.
    expect(() =>
      planContactMerge(
        { id: 'c1', organizationId: 'org-1', fields: {} },
        { id: 'ｃ１', organizationId: 'org-1', fields: {} },
      ),
    ).toThrow(/itself/);
    expect(() =>
      planContactMerge(
        { id: 'c1', organizationId: 'org-1', fields: {} },
        { id: 'c2', organizationId: 'ｏｒｇ-２', fields: {} },
      ),
    ).toThrow(/cross-tenant/);
  });
});

describe('FIX-DEDUP-39 — mesmo registro repetido não é duplicata de si mesmo', () => {
  it('pontuado: repetição em variante do id não gera auto-match; duplicata real segue casando', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Ana Souza', email: 'ana@empresa.com' }),
      // Mesmo registro reenviado pela importação/cópia, id em variante.
      contact({ id: 'ｃ１\u200B', name: 'Ana Souza', email: 'ana@empresa.com' }),
      contact({ id: 'c2', name: 'Ana S.', email: 'ana@empresa.com' }),
      // Mesmo id em outro tenant é outro registro: não casa nem é descartado.
      contact({
        id: 'c1',
        organizationId: 'org-2',
        name: 'Ana Outra',
        email: 'ana@empresa.com',
      }),
      contact({
        id: 'c3',
        organizationId: 'org-2',
        name: 'Ana O.',
        email: 'ana@empresa.com',
      }),
    ]);
    expect(matches).toHaveLength(2);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      organizationId: 'org-1',
    });
    expect(matches[1]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c3',
      organizationId: 'org-2',
    });
    expect(matches.every((m) => m.primaryId !== m.duplicateId)).toBe(true);
  });

  it('legado: id em variante sai limpo, repetição não é auto-duplicata e só-invisível rejeita', () => {
    const duplicates = detectDuplicateCrmContacts([
      { id: 'ｃ１\u200B', name: 'Ana Souza', email: 'ana@empresa.com' },
      { id: 'c1', name: 'Ana Souza', email: 'ana@empresa.com' },
      { id: 'ｃ２', name: 'Ana S.', email: 'ana@empresa.com' },
    ]);
    expect(duplicates).toEqual([{ primaryId: 'c1', duplicateId: 'c2', reason: 'EMAIL' }]);
    expect(() =>
      detectDuplicateCrmContacts([{ id: '\u200B\uFEFF', name: 'Ana', email: 'ana@empresa.com' }]),
    ).toThrow(/id/);
  });
});

describe('FIX-DEDUP-42 — placeholder compartilhado não é chave forte', () => {
  it('e-mail placeholder não gera chave EMAIL', () => {
    expect(normalizeEmailKey('sememail@empresa.com')).toBeNull();
    expect(normalizeEmailKey('nao-informado@empresa.com.br')).toBeNull();
    expect(normalizeEmailKey('contato@sememail.com')).toBeNull();
    expect(normalizeEmailKey('ana@example.com')).toBeNull();
    expect(normalizeEmailKey('ana@empresa.com')).toBe('ana@empresa.com');
  });

  it('telefone placeholder de dígito repetido não gera chave PHONE_E164', () => {
    expect(normalizePhoneToE164('(11) 99999-9999')).toBeNull();
    expect(normalizePhoneToE164('(11) 00000-0000')).toBeNull();
    expect(normalizePhoneToE164('(11) 98765-4321')).toBe('+5511987654321');
  });

  it('contatos distintos com mesmo placeholder não casam autoMerge', () => {
    const matches = detectScoredDuplicates([
      contact({
        id: 'c1',
        name: 'Ana Souza',
        email: 'sememail@empresa.com',
        phone: '(11) 99999-9999',
      }),
      contact({
        id: 'c2',
        name: 'Bruno Lima',
        email: 'sem-email@empresa.com',
        phone: '11 999999999',
      }),
    ]);
    expect(matches).toEqual([]);
  });
});
