export interface TemplateVariableInput {
  templateBody: string;
  allowedVariables: readonly string[];
  variables: Record<string, string>;
}

export interface SanitizedTemplateResult {
  renderedText: string;
  redactedVariables: string[];
  blockedForbiddenVariables: string[];
  /** Categorias de PII detectadas no corpo renderizado (nunca o valor — LGPD-safe para logs). */
  redactedPiiCategories: PiiCategory[];
}

export type PiiCategory =
  | 'cpf'
  | 'cnpj'
  | 'document'
  | 'credit_card'
  | 'token'
  | 'clinical_data'
  | 'email'
  | 'phone';

// CPF com separadores alternativos (espaço/hífen) também é CPF: "123 456 789 01".
const CPF_REGEX = /\b\d{3}[. -]?\d{3}[. -]?\d{3}[- ]?\d{2}\b/g;
// CNPJ só com checksum válido (Íris 07: redigir em outbound; número de pedido
// com 14 dígitos e checksum inválido não é CNPJ e não pode virar falso positivo).
const CNPJ_REGEX = /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g;
// Candidato a cartão: 13–19 dígitos com separadores esparsos. A validação real é Luhn
// (ver `isLuhnValidCard`) — sem isso, telefones BR com DDI (+55 ...) casavam como cartão.
// ONDA-029-T02 (ReDoS / CodeQL js/polynomial-redos): `(?:\d[ -]*?){13,19}` tinha
// quantificador preguiçoso dentro de repetição limitada — backtracking polinomial.
// `\d(?:[ -]*\d){12,18}` é equivalente na linguagem aceita (13–19 dígitos com
// separadores espaço/hífen entre eles) e determinístico: cada iteração termina em
// dígito, sem ambiguidade de partição dos separadores.
const CREDIT_CARD_CANDIDATE_REGEX = /\b\d(?:[ .-]*\d){12,18}\b/g;
const BEARER_OR_JWT_REGEX =
  /\b(?:Bearer\s+[A-Za-z0-9\-._~+/]+=*|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/gi;
// Financeiro rotulado: chave Pix aleatória (UUID) e linha digitável de boleto.
// Ancorado no rótulo p/ não redigir UUID de booking nem sequência comum; a linha
// digitável precisa ser consumida inteira (antes só um trecho casava como CPF).
// Documento de identidade rotulado (RG): sem rótulo o formato colide com pedido.
const LABELED_DOCUMENT_REGEX =
  /\b(?:rg|documento\s+de\s+identidade|identidade)\s*[:=-]?\s*\d{1,2}\.?\d{3}\.?\d{3}-?[\dxX]\b|\b(?:data\s+de\s+nascimento|nascimento|nascido\s+em|nascida\s+em)\s*[:=-]?\s*\d{2}\/\d{2}\/\d{4}\b|\bplaca\s*[:=-]?\s*[A-Z]{3}-?\d[A-Z0-9]\d{2}\b|\bpassaporte\s*[:=-]?\s*[A-Z]{2}\d{6}\b|\bt[ií]tulo\s+de\s+eleitor\s*[:=-]?\s*\d{4}\s?\d{4}\s?\d{4}\b|\bcnh\s*[:=-]?\s*\d{11}\b|\b(?:pis|pasep|nis)\s*[:=-]?\s*\d{3}\.?\d{5}\.?\d{2}-?\d\b|\bcart[aã]o\s+sus\s*[:=-]?\s*\d{3}\s?\d{4}\s?\d{4}\s?\d{4}\b|\bctps\s*[:=-]?\s*\d{7}\/\d{3}-[A-Z]{2}\b|\brenavam\s*[:=-]?\s*\d{9,11}\b|\bchassi\s*[:=-]?\s*[A-HJ-NPR-Z0-9]{17}\b|\b(?:rnm|rne)\s*[:=-]?\s*[A-Z]\d{6}-?\d\b|\b(?:benef[ií]cio\s+inss|nb)\s*[:=-]?\s*\d{3}\.?\d{3}\.?\d{3}-?\d\b|\b(?:matr[ií]cula\s+da\s+certid[aã]o|certid[aã]o\s+matr[ií]cula)\s*[:=-]?\s*(?:\d{6}\s?\d{2}\s?\d{2}\s?\d{4}\s?\d\s?\d{5}\s?\d{3}\s?\d{7}\s?\d{2})\b|\b(?:carteirinha\s+do\s+conv[eê]nio|carteirinha\s+do\s+plano(?:\s+de\s+sa[uú]de)?|plano\s+de\s+sa[uú]de\s+carteirinha)\s*[:=-]?\s*[\d][\d ]{11,17}\d\b|\b(?:processo|n[uú]mero\s+do\s+processo)\s*[:=-]?\s*(?:\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4})\b|\bnome\s+da\s+m[aã]e\s*[:=-]\s*[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+(?:\s+(?:de|da|do|das|dos|[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+)){1,5}|\bendere[cç]o\s+residencial\s*[:=-]\s*(?:rua|avenida|av\.|travessa|alameda|estrada|rodovia)\s+[^,.;\n]+,\s*\d+[a-z]?\b|\b(?:coordenadas(?:\s+do\s+cliente)?|localiza[cç][aã]o|gps)\s*[:=-]\s*-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}\b|\bimei\s*[:=-]?\s*\d{2}[ -]?\d{6}[ -]?\d{6}[ -]?\d\b/gi;
const LABELED_FINANCIAL_REGEX =
  /(?:chave\s+pix|pix)\s*[:=-]\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|linha\s+digit[aá]vel\s*[:=-]\s*[\d][\d. ]{28,}[\d]\b|(?:senha|password|c[oó]digo\s+de\s+verifica[cç][aã]o|otp|api\s*key|chave\s+de\s+api|token\s+de\s+acesso)\s*[:=-]\s*\S+|\bAKIA[0-9A-Z]{16}\b|https?:\/\/[^\s/@:]+:[^\s/@]+@[^\s/]+|-----BEGIN [A-Z ]*PRIVATE KEY-----|ag[eê]ncia\s*[:=-]?\s*\d{3,5}(?:-\d)?\s+conta(?:\s+corrente)?\s*[:=-]?\s*[\d.]+-?[\dxX]\b|conta(?:\s+corrente)?\s*[:=-]\s*[\d.]+-?[\dxX]\b|\bcvv\s*[:=-]\s*\d{3,4}\b|\bpin(?:\s+do\s+cart[aã]o)?\s*[:=-]\s*\d{4,6}\b|\bvalidade\s+do\s+cart[aã]o\s*[:=-]\s*(?:0[1-9]|1[0-2])\/\d{2,4}\b|\b(?:frase\s+de\s+recupera[cç][aã]o|seed\s+phrase|frase\s+semente)\s*[:=-]\s*[a-zà-ÿ]+(?:\s+[a-zà-ÿ]+){2,23}|\bIBAN\s*[:=-]?\s*[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}\s?[A-Z0-9]{1,4}\b/gi;
const MEDICAL_RECORD_SECRET_REGEX =
  /\b(?:prontuario|prontuário|cid|diagnostico|diagnóstico)\s*[:=-]\s*[^\n,;]+/gi;
// E-mail em texto livre — mascarado fail-closed em variáveis de template e no corpo final.
// Inclui forma ofuscada "[at]"/"(at)"/"{at}" — domínio com TLD exigido p/ não
// casar texto comum ("reunião at 10h").
const EMAIL_REGEX =
  /\b[A-Za-z0-9._%+-]+(?:@|\s*[[({]at[\])}]\s*|\s+arroba\s+)[A-Za-z0-9.-]+(?:\.|\s+ponto\s+)[A-Za-z]{2,}\b/gi;
// Telefone BR — fail-closed mas com âncora de formato para não mascarar números de
// pedido/documento nem intervalos de data (ex.: "2024-2025"). Cobre: DDD entre
// parênteses ou seguido de separador ("(11) 99999-8888", "11 3333-4444", "+55 11 ..."),
// celular nacional iniciado por 9 com separador ("99999-8888") e celular com DDD sem
// separadores ("11999998888", "+5511999998888").
const PHONE_REGEX =
  /(?:\+?55[\s().-]?)?(?:\(\d{2}\)\s?|\b\d{2}[\s.-])9?\d{4}[\s.-]\d{4}\b|\b9\d{4}[\s.-]\d{4}\b|\+?55[\s.-]?\d{2}[\s.-]?9\d{8}\b|\b\d{2}9\d{8}\b|(?:\(\d{2}\)\s?|\b\d{2}\s)9\s\d{4}[\s.-]\d{4}\b/g;

/** Remove pares de chaves com uma pilha, inclusive quando ficam adjacentes na saída. */
function stripTemplateBraces(text: string): string {
  const output: string[] = [];
  for (const char of text) {
    if ((char === '{' || char === '}') && output.at(-1) === char) {
      output.pop();
    } else {
      output.push(char);
    }
  }
  return output.join('');
}

/**
 * Normalização pré-varredura de PII para texto simples, não um sanitizador de HTML.
 * Varre somente para frente. Mantém sinais de comparação quando o caractere após
 * "<" é um espaço ASCII ou um algarismo, e mantém um "<" sem fechamento.
 */
function stripMarkup(text: string): string {
  // Anti-encoding: NFKC dobra fullwidth ("１２３"→"123", "＠"→"@") e a remoção de
  // caracteres de formato (zero-width, soft hyphen, bidi) desfaz fragmentação
  // invisível de PII ("123.456.789\u200b-01") antes da varredura — fail-closed.
  const input = stripTemplateBraces(
    text.normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, ''),
  );
  const parts: string[] = [];
  let from = 0;
  let start = input.indexOf('<');
  while (start !== -1) {
    const next = input.charCodeAt(start + 1);
    const isLiteral = next === 32 || (next >= 9 && next <= 13) || (next >= 48 && next <= 57);
    if (isLiteral) {
      start = input.indexOf('<', start + 1);
      continue;
    }

    const end = input.indexOf('>', start + 1);
    if (end === -1) break;
    parts.push(input.slice(from, start));
    from = end + 1;
    start = input.indexOf('<', from);
  }

  parts.push(input.slice(from));
  // Número dígito a dígito ("1 1 9 9 9 9 9 8 8 8 8") colapsa p/ a varredura
  // classificar (CPF/telefone/cartão); sequências curtas ficam intactas.
  return stripTemplateBraces(parts.join('')).replace(
    /\b\d(?: \d){10,}\b/g,
    (run) => run.replace(/ /g, ''),
  );
}

/** Algoritmo de Luhn para validar candidatos a cartão de crédito. */
function isLuhnValidCard(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (doubleDigit) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}

function isCreditCardMatch(match: string): boolean {
  const digits = match.replace(/\D/g, '');
  return isLuhnValidCard(digits);
}

/** Dígitos verificadores do CNPJ (módulo 11, pesos 2–9 cíclicos). */
function isValidCnpjMatch(match: string): boolean {
  const digits = match.replace(/\D/g, '');
  if (digits.length !== 14 || /^(\d)\1+$/.test(digits)) return false;
  const checkDigit = (length: number): number => {
    let sum = 0;
    let weight = length - 7;
    for (let i = 0; i < length; i++) {
      sum += Number(digits[i]) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  return checkDigit(12) === Number(digits[12]) && checkDigit(13) === Number(digits[13]);
}

interface PiiPattern {
  category: PiiCategory;
  regex: RegExp;
  placeholder: string;
  /** Validador opcional por ocorrência — evita falso positivo de padrão amplo. */
  validate?: (match: string) => boolean;
}

// Ordem importa: padrões mais específicos primeiro. `phone` precede `credit_card`
// para que "+55 11 99999-8888" não seja classificado como cartão; o Luhn do cartão
// resolve a sobreposição residual em `detectPiiCategories`.
const PII_PATTERNS: readonly PiiPattern[] = [
  { category: 'token', regex: LABELED_FINANCIAL_REGEX, placeholder: '[TOKEN_REDACTED]' },
  { category: 'document', regex: LABELED_DOCUMENT_REGEX, placeholder: '[DOCUMENT_REDACTED]' },
  {
    category: 'cnpj',
    regex: CNPJ_REGEX,
    placeholder: '[CNPJ_REDACTED]',
    validate: isValidCnpjMatch,
  },
  { category: 'cpf', regex: CPF_REGEX, placeholder: '[CPF_REDACTED]' },
  { category: 'token', regex: BEARER_OR_JWT_REGEX, placeholder: '[TOKEN_REDACTED]' },
  {
    category: 'clinical_data',
    regex: MEDICAL_RECORD_SECRET_REGEX,
    placeholder: '[DADO_CLINICO_REDACTED]',
  },
  { category: 'phone', regex: PHONE_REGEX, placeholder: '[PHONE_REDACTED]' },
  {
    category: 'credit_card',
    regex: CREDIT_CARD_CANDIDATE_REGEX,
    placeholder: '[CARD_REDACTED]',
    validate: isCreditCardMatch,
  },
  { category: 'email', regex: EMAIL_REGEX, placeholder: '[EMAIL_REDACTED]' },
];

/** Aplica todos os padrões PII sobre um texto já normalizado (sem marcação). */
function applyPiiPatterns(input: string): { text: string; categories: Set<PiiCategory> } {
  let text = input;
  const categories = new Set<PiiCategory>();
  for (const { category, regex, placeholder, validate } of PII_PATTERNS) {
    regex.lastIndex = 0;
    text = text.replace(regex, (match) => {
      if (validate && !validate(match)) return match;
      categories.add(category);
      return placeholder;
    });
  }
  return { text, categories };
}

/** Coleta categorias presentes num texto (matchAll + validate), sem retornar valores. */
function collectPiiCategories(text: string): Set<PiiCategory> {
  const categories = new Set<PiiCategory>();
  for (const { category, regex, validate } of PII_PATTERNS) {
    regex.lastIndex = 0;
    for (const match of text.matchAll(regex)) {
      if (validate && !validate(match[0])) continue;
      categories.add(category);
      break;
    }
  }
  return categories;
}

/**
 * Detecta categorias de PII presentes em um texto SEM retornar os valores encontrados.
 * Uso seguro para logs/auditoria LGPD — o retorno nunca contém o dado pessoal em si.
 * Varre o texto original e a versão sem marcação HTML/`{{ }}`: PII fragmentada por tags
 * (ex.: `123.<b>456</b>.789-01`) também é reportada — fail-closed.
 */
export function detectPiiCategories(text: string): PiiCategory[] {
  if (!text) return [];
  const found = new Set<PiiCategory>([
    ...collectPiiCategories(text),
    ...collectPiiCategories(stripMarkup(text)),
  ]);
  return [...found];
}

export function sanitizeFreeTextVariable(rawValue: string): {
  cleanValue: string;
  wasRedacted: boolean;
  redactedCategories: PiiCategory[];
} {
  // Normalização ANTES da varredura: tags HTML e `{{ }}`podem fragmentar o PII
  // (`123.<b>456</b>.789-01`) e impedir o match — fail-closed exige remover primeiro.
  const normalized = stripMarkup(rawValue);
  const { text: cleanValue, categories } = applyPiiPatterns(normalized);

  return {
    cleanValue: cleanValue.trim(),
    wasRedacted: categories.size > 0,
    redactedCategories: [...categories],
  };
}

export interface SanitizedBodyResult {
  sanitizedBody: string;
  redactedPiiCategories: PiiCategory[];
}

/**
 * Passada final fail-closed sobre o corpo JÁ renderizado de uma mensagem outbound
 * (WhatsApp, SMS, e-mail texto). Redige PII residual que tenha entrado pelo próprio
 * templateBody (não só por variáveis) e remove tags HTML e restos de `{{ }}`.
 *
 * `stripHtml=false` preserva HTML APENAS quando não há PII ocultada por marcação:
 * se a versão sem tags revelar categorias ausentes na varredura direta, o corpo é
 * devolvido já sem marcação (fail-closed vence preservação de HTML).
 *
 * Retorna as categorias detectadas para auditoria — nunca os valores.
 */
export function sanitizeOutboundMessageBody(
  renderedBody: string,
  options: { stripHtml?: boolean } = {},
): SanitizedBodyResult {
  const stripHtml = options.stripHtml ?? true;

  if (stripHtml) {
    const normalized = stripMarkup(renderedBody);
    const { text, categories } = applyPiiPatterns(normalized);
    return {
      sanitizedBody: text.trim(),
      redactedPiiCategories: [...categories],
    };
  }

  // stripHtml=false: HTML é preservado, mas a detecção roda também sobre a versão
  // sem marcação — PII fragmentada por tags não pode escapar.
  const braceNormalized = stripTemplateBraces(renderedBody);
  const direct = applyPiiPatterns(braceNormalized);
  const shadow = applyPiiPatterns(stripMarkup(renderedBody));

  const hiddenCategories = [...shadow.categories].filter((c) => !direct.categories.has(c));
  const merged = new Set<PiiCategory>([...direct.categories, ...shadow.categories]);

  if (hiddenCategories.length > 0) {
    // PII estava ofuscada por marcação → devolve versão normalizada (sem tags).
    return {
      sanitizedBody: shadow.text.trim(),
      redactedPiiCategories: [...merged],
    };
  }

  return {
    sanitizedBody: direct.text.trim(),
    redactedPiiCategories: [...merged],
  };
}

export function sanitizeWhatsAppTemplatePayload(
  input: TemplateVariableInput,
): SanitizedTemplateResult {
  const allowedSet = new Set(input.allowedVariables);
  const redactedVariables: string[] = [];
  const blockedForbiddenVariables: string[] = [];
  const allRedactedCategories = new Set<PiiCategory>();

  for (const key of Object.keys(input.variables)) {
    if (!allowedSet.has(key)) {
      blockedForbiddenVariables.push(key);
    }
  }

  if (blockedForbiddenVariables.length > 0) {
    throw new Error(
      `Variáveis não autorizadas na whitelist do template de mensagem: ${blockedForbiddenVariables.join(', ')}`,
    );
  }

  const renderedText = input.templateBody.replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (_, varName) => {
      const key = String(varName);
      if (!allowedSet.has(key)) {
        blockedForbiddenVariables.push(key);
        return '';
      }
      const rawVal = input.variables[key] ?? '';
      const { cleanValue, wasRedacted, redactedCategories } = sanitizeFreeTextVariable(
        String(rawVal),
      );
      if (wasRedacted) {
        redactedVariables.push(key);
      }
      for (const category of redactedCategories) {
        allRedactedCategories.add(category);
      }
      return cleanValue;
    },
  );

  // Fail-closed: o corpo final também passa pela varredura de PII — o templateBody em si
  // pode conter dado pessoal literal, restos de interpolação ou PII fragmentada por tags.
  const bodyScan = sanitizeOutboundMessageBody(renderedText);

  return {
    renderedText: bodyScan.sanitizedBody,
    redactedVariables,
    blockedForbiddenVariables,
    redactedPiiCategories: [
      ...new Set<PiiCategory>([...allRedactedCategories, ...bodyScan.redactedPiiCategories]),
    ],
  };
}

/**
 * Decisão final de envio outbound (desenho 67 + G4 Silas R1 + revisão LGPD Dora):
 * - PII comum no corpo renderizado: redigir e enviar (`action: 'send'` com o corpo
 *   já redigido — o mesmo texto deve ir para o canal e para a persistência).
 * - Dado clínico/sensível detectado (`clinical_data`): bloquear e escalar ao
 *   operador (`action: 'block'`); redigir não basta para esse risco.
 * - Placeholder `{{variavel}}` residual (variável desconhecida/não resolvida):
 *   bloquear — nunca enviar literal ao cliente (fail-closed).
 * O retorno de bloqueio NÃO carrega o corpo, para o chamador não enviar por engano;
 * categorias são seguras para log/auditoria (nunca valores).
 */
export type OutboundMessageDecision =
  | { action: 'send'; body: string; redactedPiiCategories: PiiCategory[] }
  | {
      action: 'block';
      reason: 'sensitive_data' | 'unresolved_placeholder';
      redactedPiiCategories: PiiCategory[];
    };

const UNRESOLVED_PLACEHOLDER_REGEX = /\{\{\s*[a-zA-Z0-9_.]+\s*(?:\|[^}]*)?\}\}/;

export function prepareOutboundMessage(
  renderedBody: string,
  options: { stripHtml?: boolean } = {},
): OutboundMessageDecision {
  const { sanitizedBody, redactedPiiCategories } = sanitizeOutboundMessageBody(
    renderedBody,
    options,
  );

  if (UNRESOLVED_PLACEHOLDER_REGEX.test(renderedBody)) {
    return { action: 'block', reason: 'unresolved_placeholder', redactedPiiCategories };
  }
  if (redactedPiiCategories.includes('clinical_data')) {
    return { action: 'block', reason: 'sensitive_data', redactedPiiCategories };
  }
  return { action: 'send', body: sanitizedBody, redactedPiiCategories };
}
