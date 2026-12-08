/**
 * Extração de texto visível de HTML em tempo linear.
 *
 * Substitui a cadeia de regex que vivia em `knowledge.routes.ts` (CodeQL js/polynomial-redos:
 * `<!--[\s\S]*?-->`, `<(script|style)\b[^>]*>[\s\S]*?<\/\1>` e `\n\s*\n+` degradavam para O(n²)
 * com `<!--`/`<script>` repetidos sem fechamento). Aqui cada índice é percorrido uma vez e
 * a ausência de um delimitador de fechamento é memorizada, então `indexOf` nunca é repetido em vão.
 *
 * Não é um sanitizador de segurança (o resultado nunca é re-renderizado como HTML) — serve só
 * para não indexar markup/JS/CSS junto do conteúdo na busca semântica.
 */

const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const BLOCK_CLOSE_TAG = /^\/(?:p|div|li|tr|h[1-6]|br)\s*$/i;
const BR_TAG = /^br\s*\/?$/i;
const RAW_TEXT_OPEN_TAG = /^(script|style)(?![A-Za-z0-9_])/i;

/** Minúsculas só em ASCII: preserva o comprimento, então índices valem na string original. */
function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

function stripMarkup(html: string): string {
  const lower = asciiLower(html);
  const out: string[] = [];
  // Memoriza delimitadores de fechamento ausentes: sem isso, N aberturas sem fechamento
  // custariam N varreduras completas (O(n²)).
  let noMoreCommentEnd = false;
  let noMoreGt = false;
  const noMoreRawClose = new Set<string>();

  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      out.push(html.slice(i));
      break;
    }
    if (lt > i) out.push(html.slice(i, lt));

    if (!noMoreCommentEnd && html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      if (end !== -1) {
        out.push(' ');
        i = end + 3;
        continue;
      }
      noMoreCommentEnd = true;
    }

    const gt = noMoreGt ? -1 : html.indexOf('>', lt + 1);
    if (gt === -1) {
      noMoreGt = true;
      out.push('<');
      i = lt + 1;
      continue;
    }
    if (gt === lt + 1) {
      // `<>` não é tag: mantém o texto literal.
      out.push('<');
      i = lt + 1;
      continue;
    }

    const tag = html.slice(lt + 1, gt);
    const raw = RAW_TEXT_OPEN_TAG.exec(tag);
    if (raw) {
      const name = raw[1].toLowerCase();
      const closer = `</${name}>`;
      const close = noMoreRawClose.has(name) ? -1 : lower.indexOf(closer, gt + 1);
      if (close !== -1) {
        out.push(' ');
        i = close + closer.length;
        continue;
      }
      noMoreRawClose.add(name);
    }

    out.push(BLOCK_CLOSE_TAG.test(tag) || BR_TAG.test(tag) ? '\n' : ' ');
    i = gt + 1;
  }
  return out.join('');
}

export function htmlToPlainText(html: string): string {
  return stripMarkup(html)
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
      if (code[0] === '#') {
        const codePoint =
          code[1]?.toLowerCase() === 'x'
            ? parseInt(code.slice(2), 16)
            : parseInt(code.slice(1), 10);
        // Fora do intervalo Unicode, `String.fromCodePoint` lançaria RangeError.
        return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : match;
      }
      return HTML_ENTITIES[code.toLowerCase()] ?? match;
    })
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+/g, (run) => {
      // Equivale a `\n\s*\n+ → \n\n` sem a sobreposição \s*/\n: o resto após a última quebra é mantido.
      const first = run.indexOf('\n');
      const last = run.lastIndexOf('\n');
      return first === -1 || first === last
        ? run
        : `${run.slice(0, first)}\n\n${run.slice(last + 1)}`;
    })
    .trim();
}

/** Remove a última extensão (`a.b.pdf` → `a.b`) sem regex ancorada em `$` (polinomial com muitos `.`). */
export function stripExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot === -1 || dot === fileName.length - 1 ? fileName : fileName.slice(0, dot);
}
