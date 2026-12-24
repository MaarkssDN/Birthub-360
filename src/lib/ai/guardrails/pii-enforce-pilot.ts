/**
 * Enforce piloto controlado de PII — gateway de saída para externos.
 *
 * Decisão do Marcelo (2026-12-13 10:19, via Astra): shadow → enforce
 * piloto controlado, isolado e sintético, após 7 dias de shadow diário
 * satisfatório + CI verde. Produção ampla continua só com decisão dele.
 *
 * Travas deste módulo (fail-closed, dúvida restritiva):
 * - Desligado por padrão: sem `enabled`, nada é liberado por aqui.
 * - Sem 7 dias de shadow satisfatório registrados e CI verde declarado,
 *   bloqueia — o piloto não se autoautoriza.
 * - Só ambiente `synthetic-pilot`: texto real/produção não entra por este
 *   caminho até decisão própria do Marcelo.
 * - Sem base legal registrada, com erro de detecção, acima do teto, com
 *   dado sensível ou com span em banda de revisão: bloqueia o envio.
 * - Preservação aprovada: organização sem pessoa, cidade genérica, e-mail
 *   institucional genérico e endereço comercial público sem residência/
 *   pessoa. Redige e-mail pessoal, endereço residencial e documentos.
 * - Relatório só com contadores e códigos; nunca texto, span ou valor.
 */
import {
  PII_ACTION_THRESHOLD,
  PII_REVIEW_THRESHOLD,
  PiiBlockedError,
  type PiiEntityType,
  type PiiSpan,
  detectPiiBr,
} from './pii-recognizers-br.js';

export interface EnforcePilotOptions {
  /** Flag do piloto; padrão desligado. */
  enabled?: boolean;
  /** Só o piloto sintético isolado é aceito nesta fase. */
  environment?: 'synthetic-pilot' | 'production';
  /**
   * Base legal/consentimento registrado. DECLARAÇÃO do chamador, não
   * verificação: este módulo não consulta registro algum. Chamador futuro
   * deve ligar ao registro real (pendência G4 R2, decisão do Marcelo).
   * Só true estrito libera; qualquer outro valor bloqueia.
   */
  legalBasisRegistered: boolean;
  /**
   * Dias de shadow diário satisfatório já registrados. DECLARAÇÃO do
   * chamador (ligar a assessShadowLedger no chamador futuro — G4 R2).
   * Precisa ser número finito >= 7; NaN/±Infinity/não-número bloqueiam.
   */
  shadowDaysSatisfactory: number;
  /**
   * CI verde no head exato. DECLARAÇÃO de quem publica, não verificação
   * de CI (G4 R2). Só true estrito libera.
   */
  ciGreen: boolean;
  /** Teto opcional; se informado, precisa ser número finito > 0. */
  maxChars?: number;
  /** Detector injetável para teste de falha. */
  detect?: (text: string, threshold: number) => PiiSpan[];
}

export interface EnforcePilotResult {
  /** Texto redigido pronto para o destino externo do piloto. */
  redacted: string;
  redactedCounts: Partial<Record<PiiEntityType, number>>;
  preservedCounts: Partial<Record<PiiEntityType, number>>;
}

export const ENFORCE_PILOT_REQUIRED_SHADOW_DAYS = 7;
export const ENFORCE_PILOT_MAX_CHARS = 10_000;

const GENERIC_EMAIL_LOCALPARTS = new Set([
  'contato',
  'suporte',
  'comercial',
  'vendas',
  'atendimento',
  'info',
  'noreply',
  'no-reply',
  'financeiro',
  'sac',
  'ouvidoria',
  'usuario',
  'exemplo',
]);
const COMPANY_SUFFIXES =
  /\b(?:ltda|gerenciadora|transportes|logistica|logística|comercio|comércio|industria|indústria|servicos|serviços|tecnologia|consultoria|distribuidora|atacado|varejo|holding|participacoes|participações)\b/i;
const COMMERCIAL_ADDRESS_CONTEXT =
  /\b(?:filial|loja|escritorio|escritório|sede|endereco comercial|endereço comercial|centro de distribuicao|centro de distribuição|galpao|galpão)\b/i;
const RESIDENTIAL_MARKERS =
  /\b(?:residencia|residência|residencial|casa|apartamento|apto|bloco|condominio|condomínio|moradia)\b/i;
const SENSITIVE_TERMS =
  /\b(?:diagnostico|diagnóstico|prontuario|prontuário|biometria|impressao digital|impressão digital|reconhecimento facial|doenca|doença|tratamento medico|tratamento médico|exame clinico|exame clínico|religiao|religião|orientacao sexual|orientação sexual)\b/i;

type SpanAction = 'redact' | 'preserve';

function classifySpan(text: string, span: PiiSpan): SpanAction {
  const value = text.slice(span.start, span.end);
  const context = text.slice(Math.max(0, span.start - 45), span.start);
  if (span.entity === 'EMAIL_ADDRESS') {
    const [local, domain] = value.toLowerCase().split('@');
    if (
      GENERIC_EMAIL_LOCALPARTS.has(local) ||
      domain === 'example.com' ||
      domain?.endsWith('.example')
    ) {
      return 'preserve';
    }
    return 'redact';
  }
  if (span.entity === 'PERSON' && COMPANY_SUFFIXES.test(value)) return 'preserve';
  if (span.entity === 'ADDRESS') {
    if (RESIDENTIAL_MARKERS.test(context) || RESIDENTIAL_MARKERS.test(value)) return 'redact';
    if (COMMERCIAL_ADDRESS_CONTEXT.test(context)) return 'preserve';
    // Dúvida restritiva: endereço sem contexto comercial claro redige.
    return 'redact';
  }
  return 'redact';
}

function count(spans: PiiSpan[]): Partial<Record<PiiEntityType, number>> {
  const counts: Partial<Record<PiiEntityType, number>> = {};
  for (const span of spans) counts[span.entity] = (counts[span.entity] ?? 0) + 1;
  return counts;
}

/**
 * Aplica o enforce do piloto ou lança `PiiBlockedError`. Nunca devolve o
 * texto original com PII acionável e nunca libera por falha.
 */
export function enforceExternalPilot(text: string, opts: EnforcePilotOptions): EnforcePilotResult {
  if (opts.enabled !== true) {
    throw new PiiBlockedError('Enforce piloto desligado: envio externo bloqueado.');
  }
  if (opts.environment !== 'synthetic-pilot') {
    throw new PiiBlockedError('Enforce piloto só aceita ambiente sintético isolado.');
  }
  if (opts.legalBasisRegistered !== true) {
    throw new PiiBlockedError('Base legal/consentimento não registrado: envio externo bloqueado.');
  }
  // G4 R1 (bloqueante): NaN < 7 é false — sem Number.isFinite a trava
  // furava com NaN/Infinity. Não-finito ou não-número bloqueia.
  if (
    !Number.isFinite(opts.shadowDaysSatisfactory) ||
    opts.shadowDaysSatisfactory < ENFORCE_PILOT_REQUIRED_SHADOW_DAYS
  ) {
    throw new PiiBlockedError('Shadow diário satisfatório incompleto: enforce bloqueado.');
  }
  if (opts.ciGreen !== true) {
    throw new PiiBlockedError('CI verde no head exato não declarado: enforce bloqueado.');
  }
  const maxChars = opts.maxChars ?? ENFORCE_PILOT_MAX_CHARS;
  if (!Number.isFinite(maxChars) || maxChars <= 0) {
    throw new PiiBlockedError('Teto de análise inválido: envio externo bloqueado.');
  }
  if (typeof text !== 'string' || text.length === 0 || text.length > maxChars) {
    throw new PiiBlockedError('Texto vazio ou acima do teto de análise: envio externo bloqueado.');
  }
  if (SENSITIVE_TERMS.test(text)) {
    throw new PiiBlockedError('Dado sensível detectado: envio externo bloqueado.');
  }
  let action: PiiSpan[];
  let withReview: PiiSpan[];
  try {
    const detect = opts.detect ?? detectPiiBr;
    action = detect(text, PII_ACTION_THRESHOLD);
    withReview = detect(text, PII_REVIEW_THRESHOLD);
  } catch {
    throw new PiiBlockedError('Falha na detecção de PII: envio externo bloqueado.');
  }
  const actionKeys = new Set(action.map((s) => `${s.start}:${s.end}:${s.entity}`));
  // Span de revisão sobreposto a um span de ação já resolvido (ex.: CPF
  // 0,3 sob telefone 0,88) não é dúvida nova: a ação já redige o trecho.
  const reviewOnly = withReview.filter(
    (s) =>
      !actionKeys.has(`${s.start}:${s.end}:${s.entity}`) &&
      !action.some((a) => s.start < a.end && a.start < s.end),
  );
  // Dúvida restritiva: span só em revisão não sai para externo sem decisão.
  // Exceção: formato sem contexto já decidido como revisão (CEP/placa/RG)
  // também bloqueia aqui — quem quiser liberar decide fora do piloto.
  if (reviewOnly.length > 0) {
    throw new PiiBlockedError('Span em banda de revisão: envio externo bloqueado por dúvida.');
  }
  const redact: PiiSpan[] = [];
  const preserve: PiiSpan[] = [];
  for (const span of action) {
    (classifySpan(text, span) === 'preserve' ? preserve : redact).push(span);
  }
  let redacted = text;
  for (const span of [...redact].reverse()) {
    redacted = `${redacted.slice(0, span.start)}[${span.entity}]${redacted.slice(span.end)}`;
  }
  return { redacted, redactedCounts: count(redact), preservedCounts: count(preserve) };
}

/**
 * Critérios aprovados pelo Marcelo para o piloto (2026-12-13).
 * ciGreen e shadowDaysSatisfactory são DECLARAÇÕES do chamador, não
 * verificação (G4 R2): chamador futuro deve ligar a registros reais (CI no
 * head exato e assessShadowLedger). Aprovação aqui não liga enforce real.
 */
export interface EnforceCriteriaInput {
  tier1Recall: number;
  evaluationLeakage: number;
  falsePositiveRate: number;
  syntheticCanaryLeakage: number;
  legacyLossRate: number;
  shadowDaysSatisfactory: number;
  ciGreen: boolean;
}

export function assessEnforceCriteria(input: EnforceCriteriaInput): {
  approved: boolean;
  failures: string[];
} {
  const failures: string[] = [];
  // G4 R1 (bloqueante): toda entrada numérica precisa ser finita; NaN em
  // comparação dá false e aprovaria por omissão. Não-finito reprova.
  const numeric: Array<keyof EnforceCriteriaInput> = [
    'tier1Recall',
    'evaluationLeakage',
    'falsePositiveRate',
    'syntheticCanaryLeakage',
    'legacyLossRate',
    'shadowDaysSatisfactory',
  ];
  const invalid = numeric.filter((key) => !Number.isFinite(input[key]));
  if (invalid.length > 0) {
    for (const key of invalid) failures.push(`entrada não finita: ${key}`);
    if (input.ciGreen !== true) failures.push('CI verde não declarado');
    return { approved: false, failures };
  }
  if (input.tier1Recall < 0.99) failures.push('recall Tier 1 abaixo de 99%');
  if (input.evaluationLeakage > 0.01) failures.push('vazamento de avaliação acima de 1%');
  if (input.falsePositiveRate > 0.02) failures.push('falsos positivos acima de 2%');
  if (input.syntheticCanaryLeakage > 0) failures.push('canário sintético com vazamento');
  if (input.legacyLossRate > 0) failures.push('perda vs. legado acima de 0%');
  if (input.shadowDaysSatisfactory < ENFORCE_PILOT_REQUIRED_SHADOW_DAYS) {
    failures.push('shadow diário satisfatório abaixo de 7 dias');
  }
  if (input.ciGreen !== true) failures.push('CI verde não declarado');
  return { approved: failures.length === 0, failures };
}
