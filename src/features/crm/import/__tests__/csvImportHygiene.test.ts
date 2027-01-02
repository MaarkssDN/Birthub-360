import { describe, expect, it } from 'vitest';
import {
  cleanImportDocument,
  cleanImportEmail,
  cleanImportPhoneBr,
  CsvImportError,
  parseCsvLeadImport,
} from '../csvImportHygiene.js';

/**
 * N84 (48 Jade) — importação CSV com higienização. Dados 100% sintéticos.
 */

const ORG = 'org-1';

describe('[48 · Jade] N84 higienização de campos', () => {
  it('e-mail: extrai de "Nome <a@b>", mailto e caixa alta', () => {
    expect(cleanImportEmail('Ana Souza <ANA@Exemplo.com>')).toBe('ana@exemplo.com');
    expect(cleanImportEmail('mailto:ana@exemplo.com?subject=oi')).toBe('ana@exemplo.com');
    expect(cleanImportEmail('nao-e-email')).toBeNull();
  });

  it('telefone BR vira E.164 e rejeita curto/DDD inválido/celular sem 9', () => {
    expect(cleanImportPhoneBr('(11) 98765-4321')).toBe('+5511987654321');
    expect(cleanImportPhoneBr('+55 11 3456-7890')).toBe('+551134567890');
    expect(cleanImportPhoneBr('98765-4321')).toBeNull();
    expect(cleanImportPhoneBr('(01) 98765-4321')).toBeNull();
    expect(cleanImportPhoneBr('(11) 88765-4321')).toBeNull();
  });

  it('documento confere DV e repõe zero de planilha', () => {
    expect(cleanImportDocument('123.456.789-09')).toBe('12345678909');
    expect(cleanImportDocument('11.222.333/0001-81')).toBe('11222333000181');
    expect(cleanImportDocument('1234567890')).toBe('01234567890');
    expect(cleanImportDocument('123.456.789-00')).toBeNull();
    expect(cleanImportDocument('111.111.111-11')).toBeNull();
  });
});

describe('[48 · Jade] N84 parse + relatório', () => {
  it('CSV brasileiro com ;, BOM, CRLF, aspas e cabeçalhos pt-BR', () => {
    const csv =
      '\uFEFFNome;E-mail;Celular;Empresa;Observações\r\n' +
      '"Souza, Ana";ANA@exemplo.com;(11) 98765-4321;"ACME; Filial";"linha1\nlinha2"\r\n';
    const result = parseCsvLeadImport({ organizationId: ORG, csvText: csv });
    expect(result.delimiter).toBe(';');
    expect(result.report).toMatchObject({ totalDataRows: 1, accepted: 1, rejected: 0 });
    expect(result.accepted[0]).toMatchObject({
      line: 2,
      organizationId: ORG,
      name: 'Souza, Ana',
      email: 'ana@exemplo.com',
      phone: '+5511987654321',
      company: 'ACME; Filial',
      source: 'importacao-csv',
    });
  });

  it('detecta vírgula e tab; coluna desconhecida vai para extra', () => {
    const comma = parseCsvLeadImport({
      organizationId: ORG,
      csvText: 'name,email,segmento\nAna,ana@exemplo.com,industria\n',
    });
    expect(comma.delimiter).toBe(',');
    expect(comma.unknownHeaders).toEqual(['segmento']);
    expect(comma.accepted[0].extra).toEqual({ segmento: 'industria' });

    const tab = parseCsvLeadImport({
      organizationId: ORG,
      csvText: 'nome\ttelefone\nAna\t(11) 98765-4321\n',
    });
    expect(tab.delimiter).toBe('\t');
    expect(tab.accepted).toHaveLength(1);
  });

  it('rejeita por linha com código pt-BR e não ecoa PII no erro', () => {
    const csv = [
      'nome;email;telefone;cnpj',
      ';ana@exemplo.com;;',
      'Beto;email-ruim;;',
      'Cida;;123;',
      'Davi;davi@exemplo.com;;11.222.333/0001-00',
      'Eva;;;',
      'Fabio;fabio@exemplo.com',
    ].join('\n');
    const result = parseCsvLeadImport({ organizationId: ORG, csvText: csv });
    expect(result.accepted).toHaveLength(0);
    expect(result.rejected.map((r) => r.errors[0].code)).toEqual([
      'NOME_AUSENTE',
      'EMAIL_INVALIDO',
      'TELEFONE_INVALIDO',
      'DOCUMENTO_INVALIDO',
      'SEM_CONTATO',
      'COLUNAS_DIVERGENTES',
    ]);
    expect(JSON.stringify(result.rejected)).not.toContain('ana@exemplo.com');
  });

  it('duplicata intra-arquivo: primeira vence e mescla campos vazios', () => {
    const csv = [
      'nome;email;telefone;empresa;cargo',
      'Ana;ana@exemplo.com;;;',
      'Ana Souza;ANA@exemplo.com;(11) 98765-4321;ACME;Gerente',
      'Outra;outra@exemplo.com;(11) 98765-4321;;',
    ].join('\n');
    const result = parseCsvLeadImport({ organizationId: ORG, csvText: csv });
    expect(result.accepted).toHaveLength(1);
    expect(result.accepted[0]).toMatchObject({
      name: 'Ana',
      phone: '+5511987654321',
      company: 'ACME',
      role: 'Gerente',
    });
    expect(result.duplicates).toHaveLength(2);
    expect(result.duplicates[0]).toMatchObject({
      line: 3,
      matchedBy: 'email',
      keptLine: 2,
      maskedKey: 'a***@exemplo.com',
    });
    expect(result.duplicates[0].mergedFields).toEqual(
      expect.arrayContaining(['phone', 'company', 'role']),
    );
    // A terceira casa pelo telefone que a mesclagem trouxe para a linha mantida.
    expect(result.duplicates[1]).toMatchObject({ line: 4, matchedBy: 'phone', keptLine: 2 });
    expect(result.report.duplicatesInFile).toBe(2);
  });

  it('duplicata contra existente só do mesmo tenant; outro tenant é ignorado', () => {
    const csv = 'nome;email\nAna;ana@exemplo.com\nBeto;beto@exemplo.com\n';
    const result = parseCsvLeadImport({
      organizationId: ORG,
      csvText: csv,
      existingContacts: [
        { id: 'lead-1', organizationId: ORG, email: 'ANA@exemplo.com' },
        { id: 'lead-2', organizationId: 'org-2', email: 'beto@exemplo.com' },
      ],
    });
    expect(result.accepted.map((r) => r.name)).toEqual(['Beto']);
    expect(result.duplicates).toEqual([
      expect.objectContaining({ line: 2, existingContactId: 'lead-1', keptLine: null }),
    ]);
    expect(result.report.crossTenantExistingIgnored).toBe(1);
  });

  it('neutraliza formula-injection e limpa invisíveis/fullwidth', () => {
    const csv = 'nome;email;empresa\n＝Ana\u200B;ana@exemplo.com;=2+2\n';
    const result = parseCsvLeadImport({ organizationId: ORG, csvText: csv });
    expect(result.accepted[0].name).toBe("'=Ana");
    expect(result.accepted[0].company).toBe("'=2+2");
  });

  it('linhas vazias são contadas, não rejeitadas', () => {
    const result = parseCsvLeadImport({
      organizationId: ORG,
      csvText: 'nome;email\nAna;ana@exemplo.com\n\n;;\n',
    });
    expect(result.report).toMatchObject({ totalDataRows: 1, accepted: 1, emptyLines: 2 });
  });

  it('erros fatais: sem tenant, vazio, sem coluna nome/contato, limite, aspas', () => {
    const cases: Array<[Parameters<typeof parseCsvLeadImport>[0], string]> = [
      [{ organizationId: ' ', csvText: 'nome;email\nAna;a@b.com' }, 'TENANT_AUSENTE'],
      [{ organizationId: ORG, csvText: '  ' }, 'CSV_VAZIO'],
      [{ organizationId: ORG, csvText: 'email\nana@exemplo.com' }, 'SEM_COLUNA_NOME'],
      [{ organizationId: ORG, csvText: 'nome;empresa\nAna;ACME' }, 'SEM_COLUNA_CONTATO'],
      [
        { organizationId: ORG, csvText: 'nome;email\nAna;a@b.com\nBeto;b@b.com', maxRows: 1 },
        'LIMITE_EXCEDIDO',
      ],
      [{ organizationId: ORG, csvText: 'nome;email\n"Ana;ana@exemplo.com' }, 'ASPAS_NAO_FECHADAS'],
    ];
    for (const [input, code] of cases) {
      try {
        parseCsvLeadImport(input);
        throw new Error(`esperava CsvImportError ${code}`);
      } catch (error) {
        expect(error).toBeInstanceOf(CsvImportError);
        expect((error as CsvImportError).code).toBe(code);
      }
    }
  });
});
