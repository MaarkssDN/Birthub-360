import { extractCnpjCandidatesByName } from '../cnpj.util.js';
import { type CnpjLookupResult, fetchCnpjData } from './cnpjLookup.js';

/**
 * ONDA-021 P0-02 — descoberta de CNPJ por nome COM verificação de identidade.
 *
 * Bug corrigido: a antiga `discoverCnpjByName` (cnpj.util.ts) devolvia o PRIMEIRO CNPJ com
 * formato válido encontrado numa página de busca DuckDuckGo — sem nenhuma checagem de que o
 * CNPJ pertencia à empresa procurada. O resultado alimentava `runEnrichment`, que então
 * gravava os dados cadastrais da empresa ERRADA na `Company` e logava `dataOrigin:
 * 'confirmado'` (dado "oficial da Receita") — contaminação silenciosa de dado cadastral.
 *
 * Este módulo substitui aquela decisão por um pipeline em 3 estágios, cada um observável:
 *   1. extração de TODOS os candidatos válidos (dígito verificador) da página de busca;
 *   2. consulta de cada candidato (capado) na BrasilAPI — fonte oficial da Receita;
 *   3. comparação de identidade entre o nome buscado e `razao_social`/`nome_fantasia`
 *      devolvidos, produzindo um ESTADO explícito — nunca um CNPJ "às cegas".
 *
 * Regra de ouro (gate da onda): `dataOrigin: 'confirmado'` só existe quando o estado é
 * 'confirmado' — ou seja, quando a fonte oficial devolveu dados E a identidade bateu.
 */

export type CnpjDiscoveryState =
  /** Um único candidato cuja razão social/nome fantasia confirma a empresa buscada. */
  | 'confirmado'
  /** Um único candidato com correspondência parcial de nome — provável, mas sem evidência plena. */
  | 'provavel'
  /** Dois ou mais candidatos plausíveis — nenhum pode ser escolhido sem julgamento humano. */
  | 'ambiguo'
  /** Candidatos encontrados, mas a razão social devolvida claramente não é a empresa buscada. */
  | 'divergente'
  /** Nenhum CNPJ com dígito verificador válido na página de resultados. */
  | 'nao-encontrado'
  /** Candidatos existem mas a verificação na fonte oficial não pôde ser concluída
   * (BrasilAPI fora/erro) — exige revisão humana antes de qualquer uso. */
  | 'aguardando-humano';

export interface CnpjDiscoveryResult {
  state: CnpjDiscoveryState;
  /** CNPJ pontuado (formato BrasilAPI) — só presente em 'confirmado' (fail-closed DEC-02). */
  cnpj?: string;
  /** Lookup oficial já executado para o CNPJ escolhido — evita uma segunda chamada à BrasilAPI
   * quando o chamador for aplicar os dados (runEnrichment). */
  lookup?: CnpjLookupResult;
  /** Todos os CNPJs candidatos extraídos da busca (rastreabilidade/auditoria). */
  candidates: string[];
  /** Melhor score de similaridade de nome observado (0..1) — evidência do estado. */
  bestScore?: number;
  /** Motivo legível do estado, para logs/UI. */
  reason?: string;
}

// ── Similaridade de nome (pura, testável) ────────────────────────────────────────────────

/**
 * Normaliza um nome empresarial para comparação: minúsculas, sem acentos, sem pontuação e sem
 * as formas societárias genéricas (LTDA, S.A., MEI, EPP, EI, EIRELI, CIA etc.) — "TRANSPORTADORA
 * RODOVIÁRIA SÃO JOSÉ LTDA" e "Transportadora Rodoviaria Sao Jose" devem casar.
 *
 * Não remove palavras de atividade ("transportes", "comércio", "logística") — elas carregam
 * identidade real da empresa e removê-las aumentaria falso positivo entre homônimas.
 */
export function normalizeCompanyNameForMatch(name: string): string {
  return (name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // combining diacritical marks U+0300–U+036F
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(
      /\b(ltda|ltd|sa|s a|epp|mei|me|ei|eireli|cia|company|co|grupo|holding|participacoes|participação)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function tokensOf(normalized: string): Set<string> {
  return new Set(normalized.split(' ').filter((t) => t.length > 0));
}

/**
 * Jaccard sobre tokens normalizados, com um reforço de contenção: se um conjunto de tokens é
 * subconjunto do outro (ex.: razão social tem "filial centro" a mais), ainda conta como forte.
 * Retorna 0..1 — quanto maior, mais provável que seja a mesma empresa.
 */
export function scoreCompanyNameMatch(queryName: string, candidateName: string): number {
  const a = tokensOf(normalizeCompanyNameForMatch(queryName));
  const b = tokensOf(normalizeCompanyNameForMatch(candidateName));
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const t of a) if (b.has(t)) intersection++;
  const union = a.size + b.size - intersection;
  const jaccard = union === 0 ? 0 : intersection / union;
  const containment = intersection / Math.min(a.size, b.size);
  // Média ponderada: Jaccard pune excesso de tokens (filiais/palavras a mais), contenção
  // reconhece quando um nome é estritamente contido no outro.
  return Math.max(jaccard, containment * 0.9);
}

// Limiares do classificador — explícitos para auditoria. 'confirmado' exige evidência forte
// dos DOIS lados (razão social E nome fantasia quando ambos existem na resposta da Receita).
const SCORE_CONFIRMADO = 0.6;
const SCORE_PROVAVEL = 0.34;
/** Máximo de CNPJs candidatos consultados na BrasilAPI por descoberta — bound de custo/latência. */
const MAX_CANDIDATES_TO_VERIFY = 3;

interface VerifiedCandidate {
  cnpj: string;
  lookup: CnpjLookupResult;
  score: number;
}

function classifyVerified(verified: VerifiedCandidate[]): {
  state: CnpjDiscoveryState;
  best?: VerifiedCandidate;
  reason: string;
} {
  const usable = verified.filter((v) => v.lookup.found && v.lookup.data);
  if (usable.length === 0) {
    return {
      state: 'aguardando-humano',
      reason:
        verified.length > 0
          ? 'Candidatos encontrados, mas a fonte oficial (BrasilAPI/Receita) não devolveu dados para nenhum deles — revisão humana necessária.'
          : 'Nenhum candidato pôde ser verificado na fonte oficial.',
    };
  }

  const scored = [...usable].sort((a, b) => b.score - a.score);

  const best = scored[0];
  const second = scored[1];

  // Múltiplos candidatos com score plausível → ambiguidade real: escolher um seria chute.
  if (second && second.score >= SCORE_PROVAVEL && best.score - second.score < 0.15) {
    return {
      state: 'ambiguo',
      best,
      reason: `${scored.length} CNPJs plausíveis com scores próximos (${best.score.toFixed(2)} vs ${second.score.toFixed(2)}) — nenhum pode ser escolhido sem revisão humana.`,
    };
  }

  if (best.score >= SCORE_CONFIRMADO) {
    return {
      state: 'confirmado',
      best,
      reason: `Razão social/nome fantasia na Receita Federal confere com o nome buscado (score ${best.score.toFixed(2)}).`,
    };
  }
  if (best.score >= SCORE_PROVAVEL) {
    return {
      state: 'provavel',
      best,
      reason: `Correspondência parcial de nome (score ${best.score.toFixed(2)}) — provável, mas sem evidência plena de identidade.`,
    };
  }
  return {
    state: 'divergente',
    best,
    reason: `Melhor candidato tem razão social divergente do nome buscado (score ${best.score.toFixed(2)}).`,
  };
}

/**
 * Descobre o CNPJ de uma empresa pelo nome, com verificação de identidade na fonte oficial.
 *
 * Nunca lança: qualquer falha de rede/provider degrada para um estado explícito
 * ('nao-encontrado'/'aguardando-humano'), nunca para um CNPJ não verificado.
 */
export async function discoverCnpjByName(
  companyName: string,
  tradeNameHint?: string | null,
): Promise<CnpjDiscoveryResult> {
  if (!companyName?.trim()) {
    return { state: 'nao-encontrado', candidates: [], reason: 'Nome de empresa vazio.' };
  }

  // Contrato "nunca lança": falha da busca degrada para estado explícito, sem
  // derrubar o enriquecimento inteiro por um provider de descoberta fora do ar.
  let candidates: string[];
  try {
    candidates = await extractCnpjCandidatesByName(companyName.trim());
  } catch {
    return {
      state: 'aguardando-humano',
      candidates: [],
      reason: 'Busca de candidatos falhou — revisão humana necessária.',
    };
  }
  if (candidates.length === 0) {
    return {
      state: 'nao-encontrado',
      candidates: [],
      reason: 'Nenhum CNPJ com dígito verificador válido na página de resultados.',
    };
  }

  // Verifica cada candidato (capado) na BrasilAPI — fonte oficial. `tradeNameHint` é o nome
  // fantasia conhecido da empresa (quando existe), usado como segunda evidência de identidade.
  const namesToMatch = [companyName, tradeNameHint].filter(
    (n): n is string => !!n && n.trim().length > 0,
  );

  const verified: VerifiedCandidate[] = [];
  for (const cnpj of candidates.slice(0, MAX_CANDIDATES_TO_VERIFY)) {
    // Falha de rede num candidato não derruba os demais nem o enriquecimento.
    const lookup = await fetchCnpjData(cnpj).catch(() => null);
    if (!lookup) continue;
    if (!lookup.found || !lookup.data) continue;
    // Evidência de identidade = melhor score entre razão social e nome fantasia contra
    // qualquer um dos nomes conhecidos da empresa.
    const score = Math.max(
      ...namesToMatch.map((n) =>
        Math.max(
          scoreCompanyNameMatch(n, lookup.data!.legalName),
          scoreCompanyNameMatch(n, lookup.data!.tradeName),
        ),
      ),
    );
    verified.push({ cnpj, lookup, score });
  }

  const classification = classifyVerified(verified);
  const best = classification.best;
  // Fail-closed estrito (DEC-02/PEND-117, frente 6): SÓ 'confirmado' carrega
  // cnpj/lookup aplicável. 'provavel' também não — nenhum caller futuro pode aplicar
  // por engano um CNPJ não confirmado; evidência fica em candidates/bestScore/reason.
  const applicable = classification.state === 'confirmado';
  return {
    state: classification.state,
    cnpj: applicable ? best?.cnpj : undefined,
    lookup: applicable ? best?.lookup : undefined,
    candidates,
    bestScore: best?.score,
    reason: classification.reason,
  };
}
