import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { detectImportFormat, extractXlsxRows } from '../xlsx.parser.js';

/** ZIP mínimo (store/deflate) para fixture XLSX sem dependência. */
function buildZip(entries: { name: string; content: string; deflate?: boolean }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.content, 'utf8');
    const data = entry.deflate ? deflateRawSync(raw) : raw;
    const method = entry.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

const SHARED =
  '<?xml version="1.0"?><sst><si><t>nome</t></si><si><t>email</t></si><si><t>Maria &amp; Cia</t></si><si><t>maria@exemplo.com</t></si></sst>';
const SHEET =
  '<?xml version="1.0"?><worksheet><sheetData>' +
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
  '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row>' +
  '<row r="3"><c r="A3" t="inlineStr"><is><t>João</t></is></c><c r="B3"><v>11999990000</v></c></row>' +
  '</sheetData></worksheet>';

describe('[28 · Milo] Importação 5ª frente: XLSX defensivo', () => {
  it('detecta formato por magic bytes, não pela extensão', () => {
    expect(detectImportFormat(Buffer.from('nome,email\n'))).toBe('csv');
    expect(detectImportFormat(buildZip([{ name: 'a.xml', content: '<x/>' }]))).toBe('xlsx');
    expect(
      detectImportFormat(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])),
    ).toBe('xls-legacy');
    expect(detectImportFormat(Buffer.from([0, 1, 2, 3]))).toBe('unknown');
  });

  it('extrai cabeçalhos e linhas (sharedStrings, inlineStr, número como texto)', () => {
    const buffer = buildZip([
      { name: 'xl/sharedStrings.xml', content: SHARED, deflate: true },
      { name: 'xl/worksheets/sheet1.xml', content: SHEET, deflate: true },
    ]);
    const { headers, rows } = extractXlsxRows(buffer);
    expect(headers).toEqual(['nome', 'email']);
    expect(rows).toEqual([
      { nome: 'Maria & Cia', email: 'maria@exemplo.com' },
      { nome: 'João', email: '11999990000' },
    ]);
  });

  it('rejeita macro, path traversal e zip-bomb antes de descomprimir', () => {
    const macro = buildZip([
      { name: 'xl/vbaProject.bin', content: 'x' },
      { name: 'xl/worksheets/sheet1.xml', content: SHEET },
    ]);
    expect(() => extractXlsxRows(macro)).toThrow(/macro/);

    const traversal = buildZip([{ name: '../evil.xml', content: 'x' }]);
    expect(() => extractXlsxRows(traversal)).toThrow(/caminho inseguro/);

    const bomb = buildZip([
      { name: 'xl/worksheets/sheet1.xml', content: 'A'.repeat(200_000), deflate: true },
    ]);
    expect(() => extractXlsxRows(bomb, { maxCompressionRatio: 10 })).toThrow(/zip-bomb|razão/);
    expect(() => extractXlsxRows(bomb, { maxUncompressedBytes: 1000 })).toThrow(/zip-bomb/);
  });

  it('rejeita não-XLSX e cabeçalho duplicado', () => {
    expect(() => extractXlsxRows(Buffer.from('nome,email\n'))).toThrow(/não é XLSX/);
    const dup = buildZip([
      {
        name: 'xl/worksheets/sheet1.xml',
        content:
          '<worksheet><sheetData><row><c r="A1" t="inlineStr"><is><t>nome</t></is></c><c r="B1" t="inlineStr"><is><t>Nome</t></is></c></row></sheetData></worksheet>',
      },
    ]);
    expect(() => extractXlsxRows(dup)).toThrow(/duplicados/);
  });
});

describe('[28 · Milo] Cobertura delta: XLSX inválido/limites', () => {
  it('rejeita ZIP sem diretório, sem planilha e acima do limite de entradas', () => {
    expect(() => extractXlsxRows(Buffer.from(`PK\x03\x04${'x'.repeat(64)}`))).toThrow(
      /diretório ZIP não encontrado/,
    );
    const semPlanilha = buildZip([{ name: 'xl/workbook.xml', content: '<workbook/>' }]);
    expect(() => extractXlsxRows(semPlanilha)).toThrow(/sem planilha/);
    const duas = buildZip([
      { name: 'xl/workbook.xml', content: '<workbook/>' },
      { name: 'xl/worksheets/sheet1.xml', content: SHEET },
    ]);
    expect(() => extractXlsxRows(duas, { maxEntries: 1 })).toThrow(/excede o limite de 1/);
    expect(() => extractXlsxRows(duas, { maxColumns: 1 })).toThrow(/excede o limite de 1 colunas/);
    expect(() => extractXlsxRows(duas, { maxCellLength: 2 })).toThrow(/excede 2 caracteres/);
  });
});
