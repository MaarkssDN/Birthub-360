import { z } from 'zod';

/**
 * Utilitários de sanitização anti-injeção e anti-XSS para schemas Zod
 * Agente 21 (Zara)
 */

/**
 * Minúsculas apenas ASCII: preserva o comprimento da string (toLowerCase() pode alterar
 * o tamanho com certos caracteres Unicode e desalinhar os índices usados abaixo).
 */
function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

/**
 * Remove blocos <tag ...>conteúdo</tag ...> (incluindo o conteúdo) sem regex com
 * quantificadores sobre texto não confiável: varredura linear por indexOf. Blocos sem
 * fechamento são preservados aqui e tratados pela remoção genérica de tags.
 */
function removeTagBlocks(input: string, tag: string): string {
  const lower = asciiLower(input);
  const open = '<' + tag;
  const close = '</' + tag;
  let result = '';
  let index = 0;
  let hasNoClose = false;
  while (index < input.length) {
    const start = lower.indexOf(open, index);
    if (start < 0) break;
    const after = lower.charAt(start + open.length);
    if (/[a-z0-9]/.test(after)) {
      result += input.slice(index, start + open.length);
      index = start + open.length;
      continue;
    }
    const closeStart = hasNoClose ? -1 : lower.indexOf(close, start + open.length);
    const closeEnd = closeStart < 0 ? -1 : lower.indexOf('>', closeStart);
    if (closeEnd < 0) {
      hasNoClose = true;
      result += input.slice(index, start + open.length);
      index = start + open.length;
      continue;
    }
    result += input.slice(index, start);
    index = closeEnd + 1;
  }
  return result + input.slice(index);
}

/**
 * Remove qualquer trecho <...> (equivalente a /<[^>]+>/g) por varredura linear: a regex
 * reescaneia até o fim da string a cada '<' sem '>' e é quadrática em entrada hostil.
 */
function removeAngleTags(input: string): string {
  let result = '';
  let index = 0;
  while (index < input.length) {
    const open = input.indexOf('<', index);
    if (open < 0) break;
    const close = input.indexOf('>', open + 1);
    if (close < 0) break;
    if (close === open + 1) {
      result += input.slice(index, open + 1);
      index = open + 1;
      continue;
    }
    result += input.slice(index, open);
    index = close + 1;
  }
  return result + input.slice(index);
}

/**
 * Remove tags HTML e scripts suspeitos de qualquer entrada de texto.
 */
export function stripHtmlTags(input: string): string {
  if (!input || typeof input !== 'string') return '';
  // CodeQL js/bad-tag-filter, js/incomplete-multi-character-sanitization e ReDoS: blocos
  // script/style saem por varredura linear (removeTagBlocks) e a remoção repete até
  // estabilizar, para que <scr<script></script>ipt> não reconstitua uma tag.
  let output = input;
  let previous: string;
  do {
    previous = output;
    output = removeAngleTags(removeTagBlocks(removeTagBlocks(output, 'script'), 'style'));
  } while (output !== previous);
  return output.trim();
}

/**
 * Escapa caracteres especiais HTML para prevenir renderização não-segura.
 */
export function escapeHtmlChars(input: string): string {
  if (!input || typeof input !== 'string') return '';
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#x27;',
    '/': '&#x2F;',
  };
  return input.replace(/[&<>"'/]/g, (match) => map[match] || match);
}

/**
 * Sanitiza texto completo: remove tags perigosas, remove caracteres de controle nulos e dá trim.
 */
export function sanitizePlainText(input: string): string {
  if (!input || typeof input !== 'string') return '';
  // Remove bytes nulos e caracteres de controle invisíveis
  // biome-ignore lint/suspicious/noControlCharactersInRegex: a classe remove de propósito os caracteres de controle ASCII (sanitização de entrada)
  const clean = input.replace(/\0/g, '').replace(/[\u0000-\u0008\u000B-\u000C\u000E-\u001F]/g, '');
  return stripHtmlTags(clean);
}

/**
 * Zod helper para string sanitizada obrigatória (trim e remoção de tags).
 */
export const sanitizedString = (minLength = 1, message?: string) =>
  z
    .string()
    .transform((val) => sanitizePlainText(val))
    .refine((val) => val.length >= minLength, {
      message: message || `Campo deve ter no mínimo ${minLength} caracteres após sanitização`,
    });

/**
 * Zod helper para string sanitizada opcional / nullable.
 */
export const sanitizedOptionalString = () =>
  z
    .string()
    .optional()
    .nullable()
    .transform((val) => {
      if (!val) return null;
      const cleaned = sanitizePlainText(val);
      return cleaned.length > 0 ? cleaned : null;
    });
