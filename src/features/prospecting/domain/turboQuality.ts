import type { ProspectCandidate, ProspectCriteria } from './prospectTypes.js';

/** Score uses observed matches only; contact availability never adds ICP points. */
export function annotateTurboCandidate(
  candidate: ProspectCandidate,
  weights?: Record<string, number>,
): void {
  // Peso inválido (NaN/Infinity/negativo) não pontua nem contamina o total; critério duplicado
  // conta uma vez (primeira avaliação), senão o mesmo critério infla o score.
  const weightOf = (criterion: string): number => {
    const weight = weights?.[criterion] ?? 1;
    return Number.isFinite(weight) && weight >= 0 ? weight : 0;
  };
  const seenCriteria = new Set<string>();
  const evaluations = (candidate.requirementEvaluations ?? []).filter((e) => {
    if (seenCriteria.has(e.criterion)) return false;
    seenCriteria.add(e.criterion);
    return true;
  });
  const totalWeight = evaluations.reduce((sum, e) => sum + weightOf(e.criterion), 0);
  const factors = evaluations.map((e) => ({
    criterion: e.criterion,
    points:
      e.status === 'matched' && totalWeight > 0 ? (weightOf(e.criterion) / totalWeight) * 100 : 0,
    status: e.status,
  }));
  const rawScore = factors.reduce((sum, factor) => sum + factor.points, 0);
  const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 0;
  candidate.fitScoreEstimate = score;
  const fields = [
    candidate.legalNameGuess,
    candidate.cnpjGuess,
    candidate.phone,
    candidate.emails?.length,
    candidate.website,
    candidate.locationObserved !== false && candidate.location,
    candidate.segmentObserved && candidate.segment,
    candidate.decisionMakers?.length,
  ];
  candidate.metrics = {
    icpScore: score,
    completeness: Math.round((fields.filter(Boolean).length / fields.length) * 100),
    contactQuality: 0,
    identificationConfidence: candidate.companyData?.cnpj ? 95 : candidate.website ? 50 : 0,
    factors,
  };
  const queriedAt = new Date().toISOString();
  candidate.provenance ??= {};
  for (const [field, value] of Object.entries(candidate)) {
    if (
      [
        'website',
        'phone',
        'emails',
        'legalNameGuess',
        'cnpjGuess',
        'segment',
        'location',
        'annualRevenue',
        'foundedYear',
      ].includes(field) &&
      value &&
      !candidate.provenance[field]
    ) {
      candidate.provenance[field] = {
        source:
          field === 'emails' || field === 'cnpjGuess'
            ? 'unknown'
            : candidate.companyData
              ? 'brasilapi'
              : (candidate.source ?? 'unknown'),
        queriedAt,
        status:
          field === 'annualRevenue'
            ? 'estimated'
            : (field === 'segment' && !candidate.segmentObserved) ||
                (field === 'location' && candidate.locationObserved === false) ||
                field === 'cnpjGuess'
              ? 'unverified'
              : 'reported',
      };
    }
  }
}

export function getTurboFilterWarnings(criteria: ProspectCriteria, paidAllowed: boolean): string[] {
  const warnings: string[] = [];
  if (!paidAllowed)
    warnings.push(
      'Consultas pagas não autorizadas; Apollo, Google Places e enriquecimento de contatos não serão executados.',
    );
  const details = criteria.segmentoDetalhes;
  if (details?.cnaesSecundarios?.length)
    warnings.push(
      'Filtro de CNAEs secundários não suportado pelo contrato de listagem do catálogo; pesquisa não executada.',
    );
  if (
    details?.setorEconomico ||
    details?.tipoMercado ||
    details?.modeloNegocio ||
    details?.descricaoIdeal ||
    details?.descricaoPesquisa
  )
    warnings.push(
      'Descrição, setor, tipo de mercado e modelo de negócio são contexto de interpretação; use Interpretar para gerar filtros verificáveis.',
    );
  if (
    criteria.personas?.some(
      (p) => p.departamentos?.length || p.descricao || p.nome || p.palavrasChave,
    )
  )
    warnings.push(
      'Nome da persona, departamento e descrição são contexto; People API Search não documenta filtro de departamento. Cargos, senioridades e localização são aplicados separadamente.',
    );
  if (criteria.tecnologiasExcluir || criteria.apenasCapitalAberto)
    warnings.push(
      'Exclusão de tecnologia e capital aberto não constam no contrato atual Organization Search; não serão enviados como filtros suportados.',
    );
  return warnings;
}

export function hasUnavailableDiscoveryFilter(criteria: ProspectCriteria): boolean {
  return (
    !!criteria.segmentoDetalhes?.cnaesSecundarios?.length ||
    !!criteria.tecnologiasExcluir ||
    !!criteria.apenasCapitalAberto
  );
}

/** Artefato de cópia (PDF/planilha/página): NFKC dobra fullwidth/NBSP para ASCII e
 * zero-width/BOM/hífen suave saem antes do trim — nenhum faz parte de palavra real;
 * acento preservado. Só-invisível limpa para vazio (não é palavra fantasma). */
function cleanCopyText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim()
    .toLowerCase();
}

export function matchesTurboLocalFilters(
  candidate: ProspectCandidate,
  criteria: ProspectCriteria,
): boolean {
  const details = criteria.segmentoDetalhes;
  const observed = cleanCopyText(
    [
      candidate.tradeName,
      candidate.legalNameGuess,
      candidate.segmentObserved ? candidate.segment : '',
      candidate.rationale,
    ]
      .filter(Boolean)
      .join(' '),
  );
  // Palavra vazia casaria com tudo (includes('') === true) e excluiria todos os candidatos.
  const normalizeWords = (words?: string[]) =>
    (words ?? []).map((word) => cleanCopyText(word)).filter(Boolean);
  if (normalizeWords(details?.palavrasExcluir).some((word) => observed.includes(word)))
    return false;
  if (normalizeWords(details?.palavrasObrigatorias).some((word) => !observed.includes(word)))
    return false;
  if (details?.cnaePrincipal) {
    const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
    if (
      !digits(details.cnaePrincipal) ||
      digits(candidate.companyData?.cnae) !== digits(details.cnaePrincipal)
    )
      return false;
  }
  if (details?.cnaesSecundarios?.length) return false; // secondary CNAEs are not mapped by the current cadastral adapter
  return true;
}

/** Ranking determinístico: score válido desc, desempate por nome e CNPJ (score NaN vai ao fim). */
export function compareTurboCandidates(a: ProspectCandidate, b: ProspectCandidate): number {
  const scoreOf = (candidate: ProspectCandidate) =>
    Number.isFinite(candidate.fitScoreEstimate) ? candidate.fitScoreEstimate : -Infinity;
  return (
    scoreOf(b) - scoreOf(a) ||
    a.tradeName.localeCompare(b.tradeName) ||
    (a.cnpjGuess ?? '').localeCompare(b.cnpjGuess ?? '')
  );
}
