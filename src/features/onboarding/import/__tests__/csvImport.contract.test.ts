import { describe, expect, it } from 'vitest';
import { decodeCsvBytes, detectCsvDelimiter, parseCsvText } from '../csv.core.js';
import {
  previewCsvImportRows,
  sanitizeReportCell,
  suggestColumnMapping,
  validateCsvImportRow,
} from '../csvImport.contract.js';

describe('[28 · Milo] CSV nativo etapa 1 — núcleo e contrato', () => {
  it('detecta delimitador ; do Excel PT-BR e parseia com aspas e quebra interna', () => {
    const text =
      'Nome;Empresa;E-mail\r\n"Ana; Maria";Transportes Sul;ana@exemplo.com\r\n"Beto\nLima";Norte Cargas;beto@exemplo.com';
    expect(detectCsvDelimiter(text)).toBe(';');
    const table = parseCsvText(text);
    expect(table.headers).toEqual(['Nome', 'Empresa', 'E-mail']);
    expect(table.rows).toEqual([
      ['Ana; Maria', 'Transportes Sul', 'ana@exemplo.com'],
      ['Beto\nLima', 'Norte Cargas', 'beto@exemplo.com'],
    ]);
  });

  it('renomeia cabeçalho duplicado/vazio em vez de sobrescrever', () => {
    const table = parseCsvText('nome,nome,\nAna,Bia,x');
    expect(table.headers).toEqual(['nome', 'nome (2)', 'col_3']);
  });

  it('decodifica Windows-1252 quando UTF-8 estrito falha', () => {
    const bytes = new Uint8Array([0x4a, 0x6f, 0xe3, 0x6f]); // "João" em cp1252
    expect(decodeCsvBytes(bytes)).toBe('João');
  });

  it('sugere mapeamento PT-BR sem reusar a mesma coluna', () => {
    const mapping = suggestColumnMapping(['Nome Completo', 'Empresa', 'E-mail', 'Celular', 'CNPJ']);
    expect(mapping).toMatchObject({ name: 0, companyName: 1, email: 2, phone: 3, companyCnpj: 4 });
  });

  it('valida obrigatórios, canal mínimo e normaliza e-mail/telefone', () => {
    const ok = validateCsvImportRow(
      {
        name: ' Ana ',
        companyName: 'Sul',
        email: 'ANA@Exemplo.com',
        phone: '(16) 99999-0000',
      },
      2,
    );
    expect('row' in ok && ok.row.email).toBe('ana@exemplo.com');
    expect('row' in ok && ok.row.phone).toBe('5516999990000');
    expect('row' in ok && ok.row.dedupKey).toBe('email:ana@exemplo.com');

    const bad = validateCsvImportRow({ name: '', companyName: '', email: 'invalido' }, 3);
    expect('errors' in bad && bad.errors.length).toBeGreaterThanOrEqual(3);
  });

  it('prévia separa válidas, erros e duplicadas dentro do lote', () => {
    const preview = previewCsvImportRows([
      { name: 'Ana', companyName: 'Sul', email: 'ana@exemplo.com' },
      { name: 'Ana 2', companyName: 'Sul', email: 'ana@exemplo.com' },
      { name: '', companyName: 'Sul', email: 'x@exemplo.com' },
    ]);
    expect(preview.validRows).toHaveLength(2);
    expect(preview.duplicateRowNumbers).toEqual([3]);
    expect(preview.errors).toHaveLength(1);
  });

  it('sanitiza célula de relatório contra fórmula', () => {
    expect(sanitizeReportCell('=2+2')).toBe("'=2+2");
    expect(sanitizeReportCell('a;b')).toBe('"a;b"');
  });
});
