// Nome de aba de planilha (.xlsx) seguro para o ExcelJS e para o Excel.
//
// Vive em src/lib/ porque o nome de aba vem de texto livre do usuário/LLM em mais de um módulo
// (intelligence: ferramenta e rota de geração Office). O ExcelJS LANÇA erro em `addWorksheet`
// quando o nome tem `* ? : \ / [ ]`, começa/termina com apóstrofo, é vazio ou é "History" — e
// isso virava 500 em POST /api/agent/ecosystem/office/generate (Schemathesis ST101, run da main
// de 2026-12-10, job 149519151956: título "Ligacao: …" com dois-pontos). O título do documento
// continua livre; só o nome da aba é saneado.

const ILLEGAL_SHEET_CHARS = /[*?:/\\[\]]/g;
// Caracteres de controle C0/C1 não são válidos em XML 1.0 (o .xlsx é XML) e o Excel recusa.
// biome-ignore lint/suspicious/noControlCharactersInRegex: remoção intencional de caracteres de controle
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
// Surrogate UTF-16 sem par (high sem low ou low sem high): vira U+FFFD, senão o XML sai inválido.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const MAX_SHEET_NAME_LENGTH = 31;

export function toSafeSheetName(raw: string | null | undefined, fallback = 'Dados'): string {
  const cleaned = (raw ?? '')
    .replace(LONE_SURROGATE, '\uFFFD')
    .replace(CONTROL_CHARS, ' ')
    .replace(ILLEGAL_SHEET_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Corta por code point (não por unidade UTF-16) para nunca partir um par surrogate ao meio.
  let name = Array.from(cleaned).slice(0, MAX_SHEET_NAME_LENGTH).join('');
  name = name.replace(/^'+|'+$/g, '').trim();

  if (!name || name.toLowerCase() === 'history') return fallback;
  return name;
}
