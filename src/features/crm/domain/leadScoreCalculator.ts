import type { PlaybookKey } from '../../../config/playbooks.js';

export interface BantQualificationData {
  budget?: 'aprovado' | 'em_planejamento' | 'indefinido' | 'sem_verba' | string;
  authority?:
    | 'decisor_clevel'
    | 'influenciador_gerente'
    | 'usuario_operacional'
    | 'sem_autoridade'
    | string;
  need?:
    | 'critica_urgente'
    | 'moderada_otimizacao'
    | 'curiosidade_benchmarking'
    | 'sem_dor'
    | string;
  timing?: 'imediato_30d' | 'curto_60d' | 'medio_90d' | 'longo_prazo' | string;
  // Campos adicionais opcionais (SPIN / Telemetria)
  fleetSize?: number;
  telematicsProvider?: string;
  fuelCostPain?: boolean;
  theftRiskPain?: boolean;
  /**
   * Não entra mais no cálculo do score. ACH-05-07 usava este campo pra só bonificar
   * fuelCostPain/theftRiskPain quando o playbook ativo era o de risco de carga/logística
   * ('birthhub360') — a unificação de playbook comercial em `'geral'` (decisão do usuário, ver
   * CLAUDE.md seção 1) removeu a única forma de saber se uma organização era desse vertical.
   * Campo mantido na interface só para não quebrar chamadores que ainda o preenchem.
   */
  activePlaybook?: PlaybookKey;
}

export interface LeadScoreResult {
  score: number; // 0 a 100
  temperature: 'Quente' | 'Morno' | 'Frio';
  breakdown: {
    budgetScore: number; // 0 a 25
    authorityScore: number; // 0 a 25
    needScore: number; // 0 a 25
    timingScore: number; // 0 a 25
  };
  recommendation: string;
}

/**
 * FIX-LEADS-61 / FIX-PIPELINES-54: valor BANT gravado/importado com artefato de cópia
 * (fullwidth, zero-width, BOM, hífen suave, NBSP) casa a forma limpa — antes 'ａｐｒｏｖａｄｏ'
 * caía no default 0 de cada switch e um lead quente virava Frio em silêncio. Só-invisível vale
 * ausente (undefined, pontuação 0, sem inventar qualificação). Caixa preservada em
 * `cleanBantCopyText`; `calculateLeadScore` normaliza caixa, acento e separador antes do switch.
 */
export function cleanBantCopyText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned === '' ? undefined : cleaned;
}

export function normalizeBantQualification<T extends Record<string, unknown>>(
  draft: T | null | undefined,
): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(draft ?? {})) {
    const cleanKey = cleanBantCopyText(key);
    if (!cleanKey) continue;
    if (typeof value === 'string') {
      const cleanValue = cleanBantCopyText(value);
      if (!cleanValue) continue;
      out[cleanKey] = cleanValue;
    } else if (value != null) {
      out[cleanKey] = value;
    }
  }
  return out as T;
}

function normalizeBantValue(value: unknown): string {
  const cleaned = cleanBantCopyText(value);
  if (!cleaned) return '';
  return cleaned
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');
}

/**
 * Calcula determinística e auditavelmente o Lead Score (0 a 100) baseado no framework BANT/SPIN
 */
export function calculateLeadScore(data: BantQualificationData = {}): LeadScoreResult {
  let budgetScore: number;
  let authorityScore: number;
  let needScore: number;
  let timingScore: number;

  // 1. Budget (0 a 25)
  switch (normalizeBantValue(data.budget)) {
    case 'aprovado':
      budgetScore = 25;
      break;
    case 'em_planejamento':
      budgetScore = 15;
      break;
    case 'indefinido':
      budgetScore = 5;
      break;
    default:
      budgetScore = 0;
      break;
  }

  // 2. Authority (0 a 25)
  switch (normalizeBantValue(data.authority)) {
    case 'decisor_clevel':
    case 'decisor':
      authorityScore = 25;
      break;
    case 'influenciador_gerente':
    case 'influenciador':
      authorityScore = 18;
      break;
    case 'usuario_operacional':
    case 'usuario':
      authorityScore = 10;
      break;
    default:
      authorityScore = 0;
      break;
  }

  // 3. Need (0 a 25)
  switch (normalizeBantValue(data.need)) {
    case 'critica_urgente':
    case 'alto':
      needScore = 25;
      break;
    case 'moderada_otimizacao':
    case 'medio':
      needScore = 15;
      break;
    case 'curiosidade_benchmarking':
    case 'baixo':
      needScore = 5;
      break;
    default:
      needScore = 0;
      break;
  }

  // ACH-05-07 restringia este bônus ao playbook de risco de carga/logística ('birthhub360'); a
  // unificação de playbook em 'geral' removeu a forma de saber se o lead é desse vertical, então
  // o bônus não é mais aplicado (ver comentário de `activePlaybook` acima).

  // 4. Timing (0 a 25)
  switch (normalizeBantValue(data.timing)) {
    case 'imediato_30d':
      timingScore = 25;
      break;
    case 'curto_60d':
      timingScore = 18;
      break;
    case 'medio_90d':
      timingScore = 10;
      break;
    default:
      timingScore = 0;
      break;
  }

  const totalScore = Math.min(
    100,
    Math.max(0, budgetScore + authorityScore + needScore + timingScore),
  );

  let temperature: 'Quente' | 'Morno' | 'Frio' = 'Frio';
  let recommendation = 'Qualificar dores e mapear decisor antes de avançar para proposta.';

  if (totalScore >= 70) {
    temperature = 'Quente';
    recommendation =
      'Alta propensão de fechamento! Agendar demonstração técnica ou enviar proposta comercial.';
  } else if (totalScore >= 40) {
    temperature = 'Morno';
    recommendation =
      'Lead qualificado com potencial. Aprofundar diagnóstico de ROI e validar orçamento.';
  }

  return {
    score: totalScore,
    temperature,
    breakdown: {
      budgetScore,
      authorityScore,
      needScore,
      timingScore,
    },
    recommendation,
  };
}
