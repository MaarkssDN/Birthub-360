/**
 * Reconhecedores de PII brasileiros (porte do spike Presidio, braço P4).
 *
 * Origem: spike local da Agente 07 (Blueprint 45, Onda 1) que mediu
 * Presidio + reconhecedores BR customizados contra os regex existentes.
 * O ganho veio dos reconhecedores estruturados (checksum/contexto), não de
 * NER — modelo spaCy pt (CC BY-SA 4.0) NÃO é adotado sem análise jurídica.
 * Este módulo porta os reconhecedores para TypeScript, sem dependência nova,
 * mantendo o anti-encoding de `encoding.ts`.
 *
 * Limites declarados:
 * - PERSON/ADDRESS são regras de gatilho/contexto, não NER: nome sem gatilho
 *   ou sem caixa pode escapar. Não é garantia de detecção total.
 * - Dado sensível (LGPD art. 5º, II) não é detectado aqui.
 * - Redigir não é anonimizar nem cria base legal: o gate de
 *   consentimento/base legal continua sendo a barreira primária.
 */
import { findEncodedTokenSpans } from './encoding.js';

export type PiiEntityType =
  | 'BR_CPF'
  | 'BR_CNPJ'
  | 'EMAIL_ADDRESS'
  | 'PHONE_BR'
  | 'CREDIT_CARD'
  | 'PIX_KEY'
  | 'BR_RG'
  | 'BR_CEP'
  | 'BR_PLATE'
  | 'DATE_OF_BIRTH'
  | 'PERSON'
  | 'ADDRESS';

export interface PiiSpan {
  start: number;
  end: number;
  entity: PiiEntityType;
  /** 0..1, score de política (não é probabilidade calibrada). */
  score: number;
}

/** Limiar de ação automática (redigir/bloquear). */
export const PII_ACTION_THRESHOLD = 0.5;
/** Limiar da banda de revisão: span aparece p/ revisão, sem ação automática. */
export const PII_REVIEW_THRESHOLD = 0.3;

export class PiiBlockedError extends Error {
  readonly code = 'PII_BLOCKED';
  constructor(message: string) {
    super(message);
    this.name = 'PiiBlockedError';
  }
}

const PRIORITY: Record<PiiEntityType, number> = {
  BR_CPF: 0,
  BR_CNPJ: 0,
  CREDIT_CARD: 0,
  PIX_KEY: 0,
  EMAIL_ADDRESS: 1,
  BR_RG: 1,
  BR_CEP: 1,
  BR_PLATE: 1,
  DATE_OF_BIRTH: 1,
  PHONE_BR: 2,
  ADDRESS: 3,
  PERSON: 3,
};

function hasContext(text: string, start: number, words: string[], window = 18): boolean {
  const trecho = text.slice(Math.max(0, start - window), start).toLowerCase();
  return words.some((w) => trecho.includes(w));
}

export function isValidCpf(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  const dv = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(digits[i]) * (len + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return dv(9) === Number(digits[9]) && dv(10) === Number(digits[10]);
}

/** CNPJ numérico e alfanumérico (12 posições alfanuméricas + 2 DV numéricos). */
export function isValidCnpj(chars: string): boolean {
  const c = chars.toUpperCase();
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c)) return false;
  const vals = [...c.slice(0, 12)].map((ch) => ch.charCodeAt(0) - 48);
  const calc = (v: number[], pesos: number[]) => {
    const r = v.reduce((acc, n, i) => acc + n * pesos[i], 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return (
    calc(vals, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(c[12]) &&
    calc([...vals, Number(c[12])], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(c[13])
  );
}

function isValidLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

interface Recognizer {
  entity: PiiEntityType;
  pattern: RegExp;
  score: (text: string, m: RegExpExecArray) => number;
}

const RECOGNIZERS: Recognizer[] = [
  {
    entity: 'BR_CPF',
    pattern: /\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b/g,
    score: (text, m) => {
      const digitos = m[0].replace(/\D/g, '');
      // 11 dígitos nus com contexto de telefone são telefone, mesmo que o
      // checksum de CPF coincida por acaso (FN medido na validação Fase 1).
      if (
        !/[.\-\s]/.test(m[0]) &&
        hasContext(text, m.index, ['telefone', 'celular', 'whatsapp', 'zap'], 25) &&
        !hasContext(text, m.index, ['cpf', 'documento'])
      ) {
        return 0.3;
      }
      return isValidCpf(digitos)
        ? 0.95
        : hasContext(text, m.index, ['cpf', 'documento'])
          ? 0.65
          : 0.3;
    },
  },
  {
    entity: 'BR_CNPJ',
    pattern:
      /\b[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}\b|\b(?=[0-9A-Z]*\d)[0-9A-Z]{14}\b/g,
    score: (text, m) =>
      isValidCnpj(m[0].replace(/[^0-9A-Za-z]/g, ''))
        ? 0.95
        : hasContext(text, m.index, ['cnpj', 'empresa'])
          ? 0.65
          : 0.3,
  },
  {
    entity: 'EMAIL_ADDRESS',
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    score: () => 0.95,
  },
  {
    entity: 'CREDIT_CARD',
    pattern: /(?<![0-9A-Za-z-])\d{4}[-.\s]?\d{4}[-.\s]?\d{4}[-.\s]?\d{4}(?![0-9A-Za-z-])/g,
    score: (text, m) => {
      // Chave de NF-e/linha digitável agrupada em 4x4 passa no Luhn por
      // acaso (~10%) e viraria cartão acionável: contexto fiscal rebaixa
      // para a banda de revisão, salvo contexto explícito de cartão.
      if (
        hasContext(text, m.index, ['nota fiscal', 'nfe', 'danfe', 'chave de acesso'], 30) &&
        !hasContext(text, m.index, ['cartão', 'cartao', 'fatura'])
      ) {
        return 0.3;
      }
      return isValidLuhn(m[0].replace(/\D/g, ''))
        ? 0.95
        : hasContext(text, m.index, ['cartão', 'cartao', 'fatura'])
          ? 0.65
          : 0.3;
    },
  },
  {
    entity: 'PHONE_BR',
    pattern:
      /(?<![0-9A-Za-z-])(?:\+55\s?)?\(?[1-9][1-9]\)?[\s.-]?9\d{4}[-.\s]?\d{4}(?![0-9A-Za-z-])|(?<![0-9A-Za-z-])\(?[1-9][1-9]\)?[\s.-]?[2-5]\d{3}-\d{4}(?![0-9A-Za-z-])|(?<![0-9A-Za-z-])[1-9][1-9]9\d{8}(?![0-9A-Za-z-])/g,
    score: (text, m) => {
      let d = m[0].replace(/\D/g, '');
      if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
      if (
        d.length === 11 &&
        isValidCpf(d) &&
        !hasContext(text, m.index, ['telefone', 'celular', 'whatsapp', 'zap', 'pix', 'contato'], 25)
      ) {
        return 0.3;
      }
      return 0.88;
    },
  },
  {
    entity: 'PIX_KEY',
    pattern: /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g,
    // UUID só é chave Pix com contexto; UUID interno é preservado.
    score: (text, m) => (hasContext(text, m.index, ['pix', 'chave'], 45) ? 0.95 : 0),
  },
  {
    entity: 'BR_RG',
    pattern: /\b\d{1,2}\.\d{3}\.\d{3}-[\dXx]\b|\b\d{7,9}-[\dXx]\b/g,
    score: (text, m) => (hasContext(text, m.index, ['rg', 'identidade']) ? 0.85 : 0.3),
  },
  {
    entity: 'BR_CEP',
    pattern: /\b\d{5}-\d{3}\b/g,
    // Sem contexto: banda de revisão (decisão Marcelo 2026-12-12).
    score: (text, m) => (hasContext(text, m.index, ['cep', 'endereço', 'endereco']) ? 0.85 : 0.4),
  },
  {
    entity: 'BR_PLATE',
    pattern: /\b[A-Z]{3}\d[A-Z]\d{2}\b|\b[A-Z]{3}-\d{4}\b/g,
    score: (text, m) => (hasContext(text, m.index, ['placa', 'veículo', 'veiculo']) ? 0.9 : 0.4),
  },
  {
    entity: 'DATE_OF_BIRTH',
    pattern: /\b\d{2}\/\d{2}\/\d{4}\b/g,
    score: (text, m) =>
      hasContext(text, m.index, ['nascimento', 'nasceu', 'aniversário']) ? 0.85 : 0,
  },
];

const NOME_CAP =
  '[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+(?:\\s+(?:de|da|do|das|dos|e)\\s+[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+|\\s+[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+){1,4}';
const NOME_LOW = '[a-zà-öø-ÿ]+(?:\\s+(?:de|da|do|das|dos)\\s+[a-zà-öø-ÿ]+|\\s+[a-zà-öø-ÿ]+){1,3}';
// JS não suporta modificador inline de caixa: o gatilho é case-insensitive
// por classes de caracteres, mantendo NOME_CAP sensível à caixa.
const GATILHOS = [
  'cliente',
  'contato',
  'lead qualificado',
  'motorista',
  'contratante',
  'cadastro',
  'atendimento',
  'aberto por',
  'prezado(a)',
  'senhor',
  'senhora',
  'sr.',
  'sra.',
  'dr.',
  'dra.',
  'nome completo? cliente',
];
const GATILHO = `(?:${GATILHOS.map((g) =>
  g
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`)
    .replace(/ /g, '\\s+'),
).join('|')})\\s*:?\\s*`;
const PERSON_PATTERNS: Array<{ pattern: RegExp; score: number }> = [
  { pattern: new RegExp(`${GATILHO}(${NOME_CAP})`, 'g'), score: 0.8 },
  { pattern: new RegExp(`(?:aqui é|cliente:)\\s*(${NOME_LOW})`, 'g'), score: 0.7 },
  { pattern: new RegExp(`(?:^|\\n)(${NOME_CAP})\\n`, 'g'), score: 0.75 },
];
const ADDRESS_PATTERN = /\b(?:rua|avenida|av\.|travessa|alameda|estrada|rodovia)\s+[^.\n]{3,110}/gi;
const PERSON_STOP_TAIL = /\s+(?:relatou|pediu|informou|chegou|sócio|relatando|atendente|cliente)\b/;
const PERSON_STOP_HEAD = new Set([
  'rua',
  'avenida',
  'av.',
  'travessa',
  'alameda',
  'estrada',
  'rodovia',
  'informou',
  'cartão',
]);

function detectRaw(text: string, threshold: number): PiiSpan[] {
  const spans: PiiSpan[] = [];
  for (const rec of RECOGNIZERS) {
    for (const m of text.matchAll(rec.pattern)) {
      const score = rec.score(text, m);
      if (score >= threshold) {
        let entity = rec.entity;
        // Chave Pix pode ser telefone, e-mail ou CPF: com contexto Pix, o
        // rótulo é PIX_KEY (o span já seria redigido, muda a semântica).
        if (
          (entity === 'PHONE_BR' || entity === 'EMAIL_ADDRESS' || entity === 'BR_CPF') &&
          hasContext(text, m.index, ['chave pix', 'pix'], 30)
        ) {
          entity = 'PIX_KEY';
        }
        spans.push({ start: m.index, end: m.index + m[0].length, entity, score });
      }
    }
  }
  for (const { pattern, score } of PERSON_PATTERNS) {
    if (score < threshold) continue;
    for (const m of text.matchAll(pattern)) {
      const nomeBruto = m[1];
      const nome = nomeBruto.split(PERSON_STOP_TAIL)[0].trim();
      if (nome.split(/\s+/).length < 2) continue;
      if (PERSON_STOP_HEAD.has(nome.split(/\s+/)[0].toLowerCase())) continue;
      const start = m.index + m[0].indexOf(nomeBruto);
      spans.push({ start, end: start + nome.length, entity: 'PERSON', score });
    }
  }
  if (0.8 >= threshold) {
    for (const m of text.matchAll(ADDRESS_PATTERN)) {
      const trecho = m[0].replace(/[\s,;-]+$/, '');
      spans.push({ start: m.index, end: m.index + trecho.length, entity: 'ADDRESS', score: 0.8 });
    }
  }
  // CEP dentro do endereço é componente dele, não entidade separada:
  // sem isto, a prioridade do CEP bloquearia o span ADDRESS inteiro.
  const enderecos = spans.filter((s) => s.entity === 'ADDRESS');
  const filtrados = spans.filter(
    (s) => s.entity !== 'BR_CEP' || !enderecos.some((a) => a.start <= s.start && s.end <= a.end),
  );
  return resolveOverlaps(filtrados);
}

/** Fusão determinística: prioridade de entidade, depois span mais longo. */
export function resolveOverlaps(spans: PiiSpan[]): PiiSpan[] {
  const sorted = [...spans].sort(
    (a, b) => PRIORITY[a.entity] - PRIORITY[b.entity] || b.end - b.start - (a.end - a.start),
  );
  const aceitos: PiiSpan[] = [];
  for (const s of sorted) {
    if (aceitos.some((a) => s.start < a.end && a.start < s.end)) continue;
    aceitos.push(s);
  }
  return aceitos.sort((a, b) => a.start - b.start);
}

/**
 * Detecta PII brasileira no texto, incluindo token codificado
 * (Base64/hex via `encoding.ts`): se o conteúdo decodificado contém PII,
 * o span cobre o token inteiro no texto original.
 */
export function detectPiiBr(text: string, threshold = 0.5): PiiSpan[] {
  const spans = detectRaw(text, threshold);
  // findEncodedTokenSpans deduplica pelo conteúdo decodificado: ocorrência
  // repetida do mesmo token precisa gerar span em cada posição (R1 do G4).
  for (const { raw, decoded } of findEncodedTokenSpans(text)) {
    const internos = detectRaw(decoded, threshold);
    if (internos.length === 0) continue;
    let start = text.indexOf(raw);
    while (start >= 0) {
      spans.push({
        start,
        end: start + raw.length,
        entity: internos[0].entity,
        score: internos[0].score,
      });
      start = text.indexOf(raw, start + raw.length);
    }
  }
  return resolveOverlaps(spans);
}

export function redactPiiBr(text: string, threshold = 0.5): { redacted: string; spans: PiiSpan[] } {
  const spans = detectPiiBr(text, threshold);
  let redacted = text;
  for (const s of [...spans].reverse()) {
    redacted = `${redacted.slice(0, s.start)}[${s.entity}]${redacted.slice(s.end)}`;
  }
  return { redacted, spans };
}

/**
 * Fail-closed para provedor externo: sem base legal/consentimento registrado
 * ou com qualquer erro de detecção, lança `PiiBlockedError` e nada é enviado.
 * Com gate liberado, devolve o texto redigido — nunca o original com PII.
 */
export function prepareForExternalProvider(
  text: string,
  opts: { legalBasisRegistered: boolean; threshold?: number },
): { redacted: string; spans: PiiSpan[] } {
  if (!opts.legalBasisRegistered) {
    throw new PiiBlockedError('Base legal/consentimento não registrado: envio externo bloqueado.');
  }
  try {
    return redactPiiBr(text, opts.threshold);
  } catch (err) {
    throw new PiiBlockedError(
      `Falha na detecção de PII (${err instanceof Error ? err.message : 'erro desconhecido'}): envio externo bloqueado.`,
    );
  }
}
