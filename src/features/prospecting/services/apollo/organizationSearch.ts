// Ver domain/prospectTypes.ts para o porquê deste import vir de domain/, não de
// ../prospecting.service (quebra um ciclo real com services/apollo/*, ARCH-009 2026-08-28).

import { getPaidProspectingKey } from '../../../../config/prospecting-integrations.js';
import { fetchWithProviderRetry } from '../../../../lib/enrichment/providerFetch.js';
import { logger } from '../../../../lib/logger.js';
import { validContactEmails } from '../../../../shared/utils/contact-links.js';
import type { ProspectCandidate, ProspectCriteria } from '../../domain/prospectTypes.js';
import { ExclusionSet } from '../../utils/exclusionSet.js';
import { consumeProspectingProviderCredit } from '../providerBudget.js';
import { recordProviderCallCost } from '../providerCostMetrics.js';
import { checkProviderRateLimit } from '../providerRateLimit.js';
import { APOLLO_SEARCH_URL } from './client.js';
import { enrichCandidatesWithDecisionMakers } from './people.js';
import type { ApolloSearchResponse } from './types.js';

/**
 * As opções de "Região de Atuação (ampla)" do ICP (icp-options.ts) usam rótulos do playbook
 * comercial (ex: "Rio de Janeiro e Região", "Sul (PR, SC, RS)") que NÃO são geografias válidas
 * para a Apollo — testado contra a API real: "Rio de Janeiro e Região" devolve 0 resultados
 * (silenciosamente, sem erro), enquanto "Rio de Janeiro, Brazil" devolve resultados normalmente.
 * Este mapa traduz cada rótulo do playbook para o(s) nome(s) de estado que a Apollo reconhece.
 */
const REGION_TO_APOLLO_LOCATIONS: Record<string, string[]> = {
  'Rio de Janeiro e Região': ['Rio de Janeiro, Brazil'],
  'São Paulo e Grande SP': ['São Paulo, Brazil'],
  'Sul (PR, SC, RS)': ['Paraná, Brazil', 'Santa Catarina, Brazil', 'Rio Grande do Sul, Brazil'],
  'Sudeste (MG, ES)': ['Minas Gerais, Brazil', 'Espírito Santo, Brazil'],
  Nordeste: [
    'Bahia, Brazil',
    'Pernambuco, Brazil',
    'Ceará, Brazil',
    'Maranhão, Brazil',
    'Paraíba, Brazil',
    'Rio Grande do Norte, Brazil',
    'Alagoas, Brazil',
    'Sergipe, Brazil',
    'Piauí, Brazil',
  ],
  'Centro-Oeste': [
    'Mato Grosso, Brazil',
    'Mato Grosso do Sul, Brazil',
    'Goiás, Brazil',
    'Distrito Federal, Brazil',
  ],
  Norte: [
    'Amazonas, Brazil',
    'Pará, Brazil',
    'Acre, Brazil',
    'Amapá, Brazil',
    'Rondônia, Brazil',
    'Roraima, Brazil',
    'Tocantins, Brazil',
  ],
  'Brasil (todas as regiões)': ['Brazil'],
};

/**
 * Resolve a localização para o formato que a Apollo Organization Search realmente reconhece.
 * O sufixo ", Brazil" é obrigatório em qualquer combinação — sem ele a Apollo não reconhece a
 * geografia e ignora o filtro de localização silenciosamente (mesmo comportamento documentado
 * acima para as regiões amplas do playbook), fazendo a busca cair de volta na relevância pura por
 * keyword/indústria e devolver sempre as mesmas grandes empresas nacionais, independente da
 * cidade/estado escolhidos — bug real observado em produção antes desta correção.
 */
function resolveApolloLocations(criteria: ProspectCriteria): string[] {
  if (criteria.cidade && criteria.estado) return [`${criteria.cidade}, ${criteria.estado}, Brazil`];
  if (criteria.estado) return [`${criteria.estado}, Brazil`];
  return REGION_TO_APOLLO_LOCATIONS[criteria.localizacao] || [criteria.localizacao];
}

/**
 * Só os segmentos que São de fato sinônimos em inglês do que a Apollo reconhece como keyword tag
 * viram um termo fixo — qualquer outro segmento (ex: "loja de roupa", "mercado", carro-chefe de um
 * nicho fora do ICP logístico padrão) usa o texto exatamente como a pessoa digitou. Antes, todo
 * segmento não mapeado caía silenciosamente em 'logistics', então buscar qualquer coisa fora da
 * lista fixa (mercado, loja de roupa, restaurante...) devolvia sempre transportadoras/operadores
 * logísticos em vez do que foi pedido.
 */
function mapSegmentToKeyword(segmento: string): string | null {
  const s = segmento.toLowerCase();
  if (s.includes('transportadora')) return 'trucking';
  if (s.includes('embarcador')) return 'logistics';
  if (s.includes('3pl') || s.includes('operador logístico')) return 'third party logistics';
  if (s.includes('facilities') || s.includes('rh')) return 'facilities services';
  return null;
}

/**
 * A Atlas atende Transportadoras e Operadores Logísticos (3PL/4PL) como ICP primário — empresas
 * cuja atividade É o transporte/logística (ver "ICP, Segmentos, Personas" no Playbook Comercial
 * Birth Hub 360). A busca por palavra-chave da Apollo é ampla e pode incluir falsos positivos (ex: "Vale"
 * mineradora, "Localiza" locadora, empresas de TI) que só citam logística tangencialmente.
 * Usado só como sinal de ORDENAÇÃO (ver `rankByIcpAffinity`) — nunca para excluir um resultado. Uma
 * versão anterior descartava direto qualquer organização cujo `industry` não batesse aqui, o que
 * tornava a busca "fechada só pra logística" mesmo quando o segmento digitado era outra coisa
 * (feedback real de usuário) — a Apollo é quem decide o que entra; isto só decide a ordem.
 */
const ICP_TRANSPORT_INDUSTRY_KEYWORDS = [
  'logistics',
  'trucking',
  'transportation',
  'railroad',
  'warehousing',
  'maritime',
  'freight',
  'supply chain',
  'import',
  'export',
  'shipping',
  'courier',
];

function isTransportOperatorSegment(segmento: string): boolean {
  const s = segmento.toLowerCase();
  return s.includes('transportadora') || s.includes('3pl') || s.includes('operador log');
}

/** true = industry bate com o ICP logístico; false = não bate; null = Apollo não informou industry (neutro). */
function matchesIcpIndustry(industry: string | undefined): boolean | null {
  if (!industry) return null;
  const i = industry.toLowerCase();
  return ICP_TRANSPORT_INDUSTRY_KEYWORDS.some((k) => i.includes(k));
}

/**
 * Reordena (sem descartar nada) colocando primeiro as organizações cujo `industry` bate com o ICP
 * logístico, depois as com industry desconhecida, e por último as que claramente não batem — usa
 * um `sort` estável (garantido pelo spec do JS desde ES2019/V8), então dentro de cada grupo a
 * ordem de relevância original da Apollo é preservada.
 */
function rankByIcpAffinity<T extends { industry?: string }>(organizations: T[]): T[] {
  const rank = (org: T): number => {
    const match = matchesIcpIndustry(org.industry);
    return match === true ? 0 : match === null ? 1 : 2;
  };
  return [...organizations].sort((a, b) => rank(a) - rank(b));
}

/**
 * Busca real de empresas via Apollo.io (Organization Search API).
 * Opcional: só executa se APOLLO_API_KEY estiver configurada no ambiente.
 * Suporta os filtros firmográficos que a Apollo de fato reconhece nesse endpoint — validados
 * um a um contra a API real (confirmados pelo campo `breadcrumbs` do próprio response):
 * segmento/keywords, localização (cidade/estado/região, incl. exclusão), porte (faixa de
 * funcionários), faturamento estimado, nome da empresa e tecnologias (via UID, não nome livre).
 * IMPORTANTE: `founded_year_range` e `q_organization_technology_names` (nome livre) NÃO são
 * reconhecidos por este endpoint — a Apollo simplesmente os ignora sem erro. Ano de fundação é
 * por isso aplicado como pós-filtro local (ver abaixo), e tecnologia usa a lista de UIDs
 * confirmados em `icp-options.ts`.
 * Para os primeiros candidatos com domínio conhecido, também busca decisores reais
 * (Apollo People Search, com Hunter.io como fallback de e-mail) — ver enrichCandidatesWithDecisionMakers.
 */
export async function fetchApolloCandidates(
  criteria: ProspectCriteria,
  count: number,
  /** Empresas a excluir do resultado — já cadastradas no CRM do tenant, já rejeitadas, ou já
   * escolhidas nesta mesma descoberta. Sem isso, buscas repetidas com os mesmos filtros amplos
   * sempre resurfaceam as mesmas empresas (as de maior relevância/dado mais completo na Apollo),
   * mesmo depois que o vendedor já as salvou como lead. */
  exclusions: ExclusionSet = new ExclusionSet(),
): Promise<{ candidates: ProspectCandidate[]; error?: string }> {
  const apiKey = getPaidProspectingKey('APOLLO_API_KEY');
  if (!apiKey) return { candidates: [] };

  const rateLimit = checkProviderRateLimit('apollo');
  if (!rateLimit.allowed) return { candidates: [], error: rateLimit.message };

  // DEC-09 + RN-MKT-03: débito atômico do custo estimado no ledger do mês ANTES da chamada —
  // lança ProspectingBudgetExceededError de propósito quando o teto é atingido (ver
  // src/features/prospecting/services/providerBudget.ts).
  await consumeProspectingProviderCredit('apollo');

  const extraKeywords = criteria.palavrasChave
    ? criteria.palavrasChave
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
    : [];

  if (criteria.icp) extraKeywords.push(criteria.icp.trim());
  const details = criteria.segmentoDetalhes;
  extraKeywords.push(
    ...[
      details?.subsegmento,
      details?.nicho,
      ...(details?.produtos ?? []),
      ...(details?.servicos ?? []),
      ...(details?.palavrasObrigatorias ?? []),
      ...(details?.palavrasOpcionais ?? []),
    ].filter((v): v is string => !!v),
  );

  const needsFoundedYearFilter = criteria.anoFundacaoMin != null || criteria.anoFundacaoMax != null;
  const needsIcpAffinityRanking = isTransportOperatorSegment(criteria.segmento);
  // Ano de fundação e a exclusão de empresas já conhecidas não são filtráveis pela API — pedimos
  // mais candidatos do que o necessário para sobrar o suficiente depois do pós-filtro local. A
  // afinidade ICP também pede um pool maior: sem isso não haveria o que reordenar antes de cortar.
  // Apollo rejeita per_page acima de 100 com 422 "Per page not supported" — visto na prática com
  // count=100 (padrão da UI) + needsIcpAffinityRanking, que pedia 400 e quebrava a busca inteira.
  const requestSize = Math.min(
    needsFoundedYearFilter || needsIcpAffinityRanking || exclusions.size > 0
      ? Math.max(count * 4, 50)
      : count,
    100,
  );

  const mappedKeyword = mapSegmentToKeyword(criteria.segmento);
  // Se não há um mapeamento específico e não é "Qualquer Segmento", usamos o termo literal como keyword
  const segmentKeyword =
    mappedKeyword ||
    (criteria.segmento && criteria.segmento !== 'Qualquer Segmento' ? criteria.segmento : null);

  const keywords = [segmentKeyword, ...extraKeywords].filter(Boolean) as string[];

  const body: Record<string, unknown> = {
    organization_locations: resolveApolloLocations(criteria),
    per_page: requestSize,
    // Padrão 1 — o botão "Buscar mais resultados" do frontend incrementa isso pra trazer a
    // próxima fatia do mesmo ranking em vez de repetir sempre o topo (que é o que a Apollo
    // devolve por padrão a cada busca nova com os mesmos filtros).
    page: criteria.pagina && criteria.pagina > 0 ? criteria.pagina : 1,
  };

  if (keywords.length > 0) {
    body.q_organization_keyword_tags = keywords;
  }

  if (criteria.nomeEmpresa) {
    body.q_organization_name = criteria.nomeEmpresa;
  }

  if (criteria.porte) {
    body.organization_num_employees_ranges = [criteria.porte];
  }
  // A Apollo só reconhece faturamento ANUAL — o campo mensal da UI é convertido (×12) e combinado
  // com o anual por interseção (mais restritivo dos dois vence), nunca ignorado silenciosamente.
  const annualFromMonthlyMin =
    criteria.faturamentoMensalMin != null ? criteria.faturamentoMensalMin * 12 : undefined;
  const annualFromMonthlyMax =
    criteria.faturamentoMensalMax != null ? criteria.faturamentoMensalMax * 12 : undefined;
  const effectiveRevenueMin = [criteria.faturamentoMin, annualFromMonthlyMin].filter(
    (v): v is number => v != null,
  );
  const effectiveRevenueMax = [criteria.faturamentoMax, annualFromMonthlyMax].filter(
    (v): v is number => v != null,
  );
  if (effectiveRevenueMin.length > 0 || effectiveRevenueMax.length > 0) {
    body.revenue_range = {
      ...(effectiveRevenueMin.length > 0 ? { min: Math.max(...effectiveRevenueMin) } : {}),
      ...(effectiveRevenueMax.length > 0 ? { max: Math.min(...effectiveRevenueMax) } : {}),
    };
  }
  if (criteria.tecnologias) {
    // Espera-se uma lista de UIDs confirmados (ex: "salesforce,aws") — ver TECNOLOGIA_OPTIONS.
    body.currently_using_any_of_technology_uids = criteria.tecnologias
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
  }
  if (criteria.localizacaoExcluir) {
    body.organization_not_locations = criteria.localizacaoExcluir
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => (l.toLowerCase().endsWith('brazil') ? l : `${l}, Brazil`));
  }

  const filters = criteria.apolloFiltros;
  if (filters?.dominios?.length) body.q_organization_domains_list = filters.dominios;
  if (filters?.dominiosExcluir?.length)
    body.not_organization_websites_list = filters.dominiosExcluir;
  if (filters?.organizacaoIds?.length) body.organization_ids = filters.organizacaoIds;
  if (filters?.funcionariosFaixas?.length)
    body.organization_num_employees_ranges = filters.funcionariosFaixas;
  if (filters?.financiamentoTotalMin != null || filters?.financiamentoTotalMax != null)
    body.total_funding_range = {
      min: filters.financiamentoTotalMin,
      max: filters.financiamentoTotalMax,
    };
  if (filters?.ultimaRodadaMin != null || filters?.ultimaRodadaMax != null)
    body.latest_funding_amount_range = {
      min: filters.ultimaRodadaMin,
      max: filters.ultimaRodadaMax,
    };

  try {
    const res = await fetchWithProviderRetry(
      APOLLO_SEARCH_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache',
          'X-Api-Key': apiKey,
        },
        body: JSON.stringify(body),
      },
      {
        timeoutMs: 15_000,
        providerName: 'Apollo-OrganizationSearch',
        billable: true,
        allowedHosts: ['api.apollo.io'],
      },
    );

    if (!res.ok) {
      return { candidates: [], error: `Apollo API respondeu HTTP ${res.status}` };
    }

    recordProviderCallCost('apollo');
    const data = (await res.json()) as ApolloSearchResponse;
    // Payload fora do contrato não derruba a busca nem vaza campo fora do tipo:
    // itens não-objeto saem e os campos consumidos abaixo são coagidos ao tipo.
    const asString = (value: unknown): string | undefined =>
      typeof value === 'string' && value ? value : undefined;
    const asNumber = (value: unknown): number | undefined =>
      typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    let organizations = (Array.isArray(data?.organizations) ? data.organizations : [])
      .filter((org) => !!org && typeof org === 'object')
      .map((org) => ({
        ...org,
        name: asString(org.name),
        industry: asString(org.industry),
        estimated_num_employees: asNumber(org.estimated_num_employees),
        city: asString(org.city),
        state: asString(org.state),
        primary_domain: asString(org.primary_domain),
        website_url: asString(org.website_url),
        linkedin_url: asString(org.linkedin_url),
        phone: asString(org.phone),
        primary_phone:
          org.primary_phone && typeof org.primary_phone === 'object'
            ? { number: asString(org.primary_phone.number) }
            : undefined,
        founded_year: asNumber(org.founded_year),
        annual_revenue: asNumber(org.annual_revenue),
        technology_names: Array.isArray(org.technology_names)
          ? org.technology_names.filter((t): t is string => typeof t === 'string')
          : undefined,
      }));

    if (needsFoundedYearFilter) {
      organizations = organizations.filter((org) => {
        if (org.founded_year == null) return false;
        if (criteria.anoFundacaoMin != null && org.founded_year < criteria.anoFundacaoMin)
          return false;
        if (criteria.anoFundacaoMax != null && org.founded_year > criteria.anoFundacaoMax)
          return false;
        return true;
      });
    }
    if (exclusions.size > 0) {
      organizations = organizations.filter(
        (org) => !exclusions.has(org.name || '', org.primary_domain || org.website_url),
      );
    }
    if (needsIcpAffinityRanking) {
      organizations = rankByIcpAffinity(organizations);
    }
    organizations = organizations.slice(0, count);

    const candidates: ProspectCandidate[] = organizations.map((org) => ({
      tradeName: org.name || 'Empresa sem nome (Apollo)',
      legalNameGuess: null,
      cnpjGuess: null,
      segment: org.industry || criteria.segmento,
      source: 'apollo',
      // Requirement Engine (`domain/requirementEngine.ts`): só marca `segment` como observado
      // quando a Apollo realmente devolveu `industry` para esta organização — o fallback acima
      // (`|| criteria.segmento`) é o mesmo segmento PEDIDO ecoado, não um dado confirmado.
      segmentObserved: !!org.industry,
      size: org.estimated_num_employees
        ? `~${org.estimated_num_employees} funcionários`
        : 'Não informado',
      location: [org.city, org.state].filter(Boolean).join(', '),
      locationObserved: !!(org.city || org.state),
      fitScoreEstimate: needsIcpAffinityRanking
        ? matchesIcpIndustry(org.industry) === true
          ? 82
          : matchesIcpIndustry(org.industry) === false
            ? 55
            : 70
        : 70,
      suggestedContact: null,
      rationale: `Encontrado via Apollo.io (busca real de firmographic data)${org.primary_domain ? ` — domínio: ${org.primary_domain}` : ''}`,
      linkedinUrl: org.linkedin_url || null,
      phone: org.phone || org.primary_phone?.number || null,
      foundedYear: org.founded_year || null,
      annualRevenue: org.annual_revenue || null,
      technologies: org.technology_names?.slice(0, 6) || undefined,
      website: org.primary_domain ? `https://${org.primary_domain}` : org.website_url || null,
    }));

    // Busca decisores (nome, cargo, e-mail, telefone, LinkedIn) já na descoberta para até
    // MAX_DECISION_MAKER_LOOKUPS candidatos com domínio conhecido — cobre 100% de uma busca
    // padrão (quantidade ≤ 20); o vendedor não precisa clicar em nada para ver os dados prontos
    // na tela de resultados. Isso NUNCA deve derrubar
    // a busca principal: nem por erro (candidatos já vieram da Apollo com sucesso) nem por
    // demora (respeita um orçamento de tempo próprio, menor que o timeout do frontend).
    try {
      await enrichCandidatesWithDecisionMakers(candidates, organizations, criteria);
    } catch (decisionMakerError: any) {
      // Log e segue — os candidatos (já obtidos com sucesso) continuam válidos sem decisores.
      logger.error({ err: decisionMakerError }, 'Falha ao pré-buscar decisores na descoberta');
    }
    for (const candidate of candidates) {
      if (candidate.decisionMakers?.length) {
        candidate.emails = validContactEmails(candidate.decisionMakers.map((dm) => dm.email));
      }
    }

    return { candidates };
  } catch {
    return {
      candidates: [],
      error: 'Falha ao consultar Apollo.io; conexão ou orçamento indisponível',
    };
  }
}
