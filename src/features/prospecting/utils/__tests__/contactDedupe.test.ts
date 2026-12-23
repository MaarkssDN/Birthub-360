import { describe, expect, it } from 'vitest';

import {
  filterNewContacts,
  normalizeEmailForDedupe,
  normalizePhoneForDedupe,
} from '../contactDedupe.js';

describe('normalizeEmailForDedupe', () => {
  it('normaliza para minúsculas e remove espaços', () => {
    expect(normalizeEmailForDedupe('  Joao@Empresa.COM.BR ')).toBe('joao@empresa.com.br');
  });

  it('devolve null para e-mail vazio/ausente', () => {
    expect(normalizeEmailForDedupe(null)).toBeNull();
    expect(normalizeEmailForDedupe(undefined)).toBeNull();
    expect(normalizeEmailForDedupe('')).toBeNull();
    expect(normalizeEmailForDedupe('   ')).toBeNull();
  });

  it('extrai addr-spec de display-name/mailto e placeholder não é identidade', () => {
    expect(normalizeEmailForDedupe('Ana Sintética <ANA@exemplo.com.br>')).toBe(
      'ana@exemplo.com.br',
    );
    expect(normalizeEmailForDedupe('mailto:ana%40exemplo.com.br?subject=Oi')).toBe(
      'ana@exemplo.com.br',
    );
    expect(normalizeEmailForDedupe('ana@exemplo.com.br,')).toBe('ana@exemplo.com.br');
    // Placeholder de provider não vira chave: contatos distintos não colidem.
    expect(normalizeEmailForDedupe('n/a')).toBeNull();
    expect(normalizeEmailForDedupe('-')).toBeNull();
    expect(normalizeEmailForDedupe('sem email')).toBeNull();
    expect(normalizeEmailForDedupe('ana@exemplo')).toBeNull();

    const candidates = [
      { name: 'Um', email: 'n/a', phone: null },
      { name: 'Dois', email: 'N/A', phone: null },
      { name: 'Ana', email: 'Ana <ana@exemplo.com.br>', phone: null },
    ];
    expect(filterNewContacts(candidates, [{ email: 'ana@exemplo.com.br', phone: null }])).toEqual([
      candidates[0],
      candidates[1],
    ]);
  });

  it('casa e-mail percent-encoded sem mailto e cercado de pontuação/espaços', () => {
    expect(normalizeEmailForDedupe('ana%40exemplo.com.br')).toBe('ana@exemplo.com.br');
    expect(normalizeEmailForDedupe('ana%40exemplo%2Ecom%2Ebr')).toBe('ana@exemplo.com.br');
    expect(normalizeEmailForDedupe('(Ana @ Exemplo . com . br),')).toBe('ana@exemplo.com.br');
    expect(normalizeEmailForDedupe('[ana@exemplo.com.br.]')).toBe('ana@exemplo.com.br');
    // "%40" com "@" literal pode ser caixa distinta: preservado, não fundido.
    expect(normalizeEmailForDedupe('ana%40x@exemplo.com.br')).toBe('ana%40x@exemplo.com.br');
    // Placeholder cercado segue sem ser identidade.
    expect(normalizeEmailForDedupe('(sem email)')).toBeNull();

    const candidates = [
      { name: 'Ana (form)', email: 'ana%40exemplo.com.br', phone: null },
      { name: 'Bia', email: 'bia@exemplo.com.br', phone: null },
    ];
    expect(filterNewContacts(candidates, [{ email: 'ana@exemplo.com.br', phone: null }])).toEqual([
      candidates[1],
    ]);
  });
});

describe('normalizePhoneForDedupe', () => {
  it('mantém só os dígitos', () => {
    expect(normalizePhoneForDedupe('(21) 99999-0000')).toBe('21999990000');
  });

  it('canonicaliza DDI 55/0055 e tronco 0 do mesmo número BR', () => {
    expect(normalizePhoneForDedupe('+55 (11) 90000-0001')).toBe('11900000001');
    expect(normalizePhoneForDedupe('0055 11 90000-0001')).toBe('11900000001');
    expect(normalizePhoneForDedupe('0 11 90000-0001')).toBe('11900000001');
    expect(normalizePhoneForDedupe('+55 21 4002-8922')).toBe('2140028922');
    // Estrangeiro não é mutilado: +1 segue com o DDI na chave.
    expect(normalizePhoneForDedupe('+1 415 555 0132')).toBe('14155550132');
  });

  it('telefone copiado com dígito fullwidth/invisível casa com o cadastro limpo (FIX-PROSPECCAO-35)', () => {
    expect(normalizePhoneForDedupe('（１１）９００００-０００１')).toBe('11900000001');
    expect(normalizePhoneForDedupe('＋５５ １１ ９００００-０００１')).toBe('11900000001');
    expect(normalizePhoneForDedupe('\uFEFF11\u200B90000-0001')).toBe('11900000001');
    expect(normalizePhoneForDedupe('(11)\u00A090000-0001')).toBe('11900000001');
    // Dígitos insuficientes seguem null mesmo após a dobra.
    expect(normalizePhoneForDedupe('１２３４５６７')).toBeNull();
    // O decisor copiado não duplica no reenriquecimento.
    const existing = [{ email: null, phone: '(11) 90000-0001' }];
    const candidates = [
      { name: 'Ana (cópia)', email: null, phone: '（１１）９００００-０００１' },
      { name: 'Bia', email: null, phone: '(11) 98888-0002' },
    ];
    expect(filterNewContacts(candidates, existing)).toEqual([candidates[1]]);
  });

  it('descarta números curtos demais para serem reais (< 8 dígitos)', () => {
    expect(normalizePhoneForDedupe('1234567')).toBeNull();
  });

  it('devolve null para telefone vazio/ausente', () => {
    expect(normalizePhoneForDedupe(null)).toBeNull();
    expect(normalizePhoneForDedupe(undefined)).toBeNull();
    expect(normalizePhoneForDedupe('')).toBeNull();
  });
});

describe('filterNewContacts', () => {
  it('remove candidato cujo e-mail já existe (case/whitespace-insensitive)', () => {
    const existing = [{ email: 'joao@empresa.com.br', phone: null }];
    const candidates = [
      { name: 'João Silva', email: ' JOAO@EMPRESA.COM.BR ', phone: null },
      { name: 'Maria Souza', email: 'maria@empresa.com.br', phone: null },
    ];

    expect(filterNewContacts(candidates, existing)).toEqual([candidates[1]]);
  });

  it('remove candidato cujo telefone já existe, mesmo com formatação diferente', () => {
    const existing = [{ email: null, phone: '(21) 99999-0000' }];
    const candidates = [
      { name: 'João Silva', email: null, phone: '21999990000' },
      { name: 'Maria Souza', email: null, phone: '21988887777' },
    ];

    expect(filterNewContacts(candidates, existing)).toEqual([candidates[1]]);
  });

  it('mantém candidatos sem e-mail/telefone em comum com nenhum existente', () => {
    const existing = [{ email: 'outro@empresa.com.br', phone: '21911112222' }];
    const candidates = [
      { name: 'Maria Souza', email: 'maria@empresa.com.br', phone: '21988887777' },
    ];

    expect(filterNewContacts(candidates, existing)).toEqual(candidates);
  });

  it('nunca trata dois contatos sem e-mail/telefone como duplicados entre si', () => {
    const existing = [{ email: null, phone: null }];
    const candidates = [{ name: 'Sem Contato Direto', email: null, phone: null }];

    expect(filterNewContacts(candidates, existing)).toEqual(candidates);
  });

  it('remove duplicata dentro do próprio lote, mantendo a primeira ocorrência', () => {
    const candidates = [
      { name: 'Ana Sintética', email: 'ana@exemplo.com.br', phone: '(11) 90000-0001' },
      { name: 'Ana Sintética (Hunter)', email: ' ANA@EXEMPLO.COM.BR ', phone: null },
      { name: 'Outra Pessoa', email: 'outra@exemplo.com.br', phone: '11900000001' },
      { name: 'Terceira Pessoa', email: 'terceira@exemplo.com.br', phone: '11900000002' },
    ];

    expect(filterNewContacts(candidates, [])).toEqual([candidates[0], candidates[3]]);
  });

  it('mantém candidatos do lote sem e-mail/telefone normalizável, sem tratá-los como duplicados', () => {
    const candidates = [
      { name: 'Sem Contato Um', email: null, phone: null },
      { name: 'Sem Contato Dois', email: '   ', phone: '123' },
    ];

    expect(filterNewContacts(candidates, [])).toEqual(candidates);
  });

  it('devolve lista vazia quando não há candidatos', () => {
    expect(filterNewContacts([], [{ email: 'a@b.com', phone: null }])).toEqual([]);
  });

  it('FIX-PROSPECCAO-33: e-mail ofuscado anti-spam casa com o cadastro limpo', () => {
    expect(normalizeEmailForDedupe('ana [at] empresa [dot] com')).toBe('ana@empresa.com');
    expect(normalizeEmailForDedupe('ana(arroba)empresa(ponto)com')).toBe('ana@empresa.com');
    expect(normalizeEmailForDedupe('ana {at} empresa {dot} com {dot} br')).toBe(
      'ana@empresa.com.br',
    );
    // Texto livre com marcador mas sem domínio pontuado não vira e-mail inventado.
    expect(normalizeEmailForDedupe('reuniao [at] empresa')).toBeNull();
    expect(normalizeEmailForDedupe('(sem email)')).toBeNull();

    const existing = [{ email: 'ana@empresa.com', phone: null }];
    const candidates = [
      { name: 'Ana (raspado)', email: 'ana [at] empresa [dot] com', phone: null },
    ];
    expect(filterNewContacts(candidates, existing)).toEqual([]);
  });

  it('FIX-PROSPECCAO-34: e-mail com zero-width/BOM/fullwidth/NBSP casa com o cadastro limpo', () => {
    expect(normalizeEmailForDedupe('ana\u200B@empresa.com')).toBe('ana@empresa.com');
    expect(normalizeEmailForDedupe('\uFEFFana@empresa.com')).toBe('ana@empresa.com');
    expect(normalizeEmailForDedupe('ａｎａ＠ｅｍｐｒｅｓａ．ｃｏｍ')).toBe('ana@empresa.com');
    expect(normalizeEmailForDedupe('ana\u00A0@\u00A0empresa\u00A0.\u00A0com')).toBe(
      'ana@empresa.com',
    );
    // Acento real não é artefato de cópia: segue caixa distinta.
    expect(normalizeEmailForDedupe('joão@empresa.com')).toBe('joão@empresa.com');
    expect(normalizeEmailForDedupe('(sem email)')).toBeNull();

    const existing = [{ email: 'ana@empresa.com', phone: null }];
    const candidates = [
      { name: 'Ana (PDF)', email: 'ana\u200B@empresa.com', phone: null },
      { name: 'Ana (fullwidth)', email: 'ａｎａ＠ｅｍｐｒｅｓａ．ｃｏｍ', phone: null },
    ];
    expect(filterNewContacts(candidates, existing)).toEqual([]);
  });
});

describe('filterNewContacts — dedupe dentro do lote (58 ELISA, 5ª frente)', () => {
  it('mesmo decisor repetido na resposta do provider entra uma vez só', () => {
    const result = filterNewContacts(
      [
        { email: 'joao@empresa.com.br', phone: null },
        { email: 'JOAO@empresa.com.br', phone: '11999998888' },
        { email: null, phone: '(11) 99999-8888' },
        { email: 'maria@empresa.com.br', phone: null },
      ],
      [],
    );
    expect(result).toHaveLength(2);
  });
});

describe('filterNewContacts — dedupe dentro do lote (58 ELISA, 5ª frente)', () => {
  it('mesmo decisor repetido na resposta do provider entra uma vez só', () => {
    const result = filterNewContacts(
      [
        { email: 'joao@empresa.com.br', phone: null },
        { email: 'JOAO@empresa.com.br', phone: '11999998888' },
        { email: null, phone: '(11) 99999-8888' },
        { email: 'maria@empresa.com.br', phone: null },
      ],
      [],
    );
    expect(result).toHaveLength(2);
  });
});
