import { fetchWithProviderRetry } from '../../../../lib/enrichment/providerFetch.js';
import { HttpTimeoutError } from '../../../../lib/http.js';
import type { RntrcUfRisk } from '../../../../shared/services/rntrcTerritorialRisk.service.js';
import { formatCnpj, isValidCnpj, sanitizeCnpj } from '../cnpj.util.js';
import { BrasilApiCnpjCache, competenciaOf } from './brasilApiCache.js';

const BRASIL_API_BASE = 'https://brasilapi.com.br/api';

const BRASIL_API_HEADERS = { Accept: 'application/json', 'User-Agent': 'BirthHub360/1.0' };

// Mapeia código de porte da Receita Federal para uma faixa de funcionários estimada.
// A Receita não expõe headcount real, então isso é uma estimativa explícita — nunca
// apresentada como dado oficial.
const PORTE_TO_EMPLOYEE_ESTIMATE: Record<number, { label: string; count: number }> = {
  1: { label: '1-9 (estimado)', count: 5 },
  2: { label: '1-9 (estimado)', count: 5 },
  3: { label: '10-49 (estimado)', count: 25 },
  5: { label: '50-500+ (estimado)', count: 120 },
};

interface BrasilApiCnpjResponse {
  cnpj: string;
  razao_social: string;
  nome_fantasia: string;
  descricao_situacao_cadastral: string;
  natureza_juridica: string;
  capital_social: number;
  data_inicio_atividade: string;
  cnae_fiscal: number;
  cnae_fiscal_descricao: string;
  porte: string;
  codigo_porte: number;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  ddd_telefone_1: string;
  ddd_telefone_2: string;
  email: string | null;
  qsa: Array<{ nome_socio: string; qualificacao_socio: string }>;
}

export interface CnpjLookupResult {
  found: boolean;
  cnpj: string;
  source: 'BrasilAPI-CNPJ';
  data?: {
    legalName: string;
    tradeName: string;
    situacaoCadastral: string;
    naturezaJuridica: string;
    capitalSocial: number;
    dataAbertura: string;
    cnae: string;
    cnaeDescription: string;
    size: string;
    /** null quando o codigo_porte é desconhecido — nunca inventar o maior porte. */
    employeeCountEstimate: number | null;
    address: string;
    city: string;
    state: string;
    zipCode: string;
    phones: string[];
    emails: string[];
    qsa: Array<{ nome: string; qualificacao: string }>;
  };
  raw?: BrasilApiCnpjResponse;
  error?: string;
  /**
   * Preenchido pela rota (`prospecting.routes.ts`), não por esta função — `fetchCnpjData` só
   * fala com a BrasilAPI. Indicador territorial RNTRC/ANTT (reaproveitado de Market
   * Intelligence, ver `rntrcRiskByUf`) para a UF da empresa; `null` quando a UF não foi
   * encontrada ou o indicador não está disponível.
   */
  marketRisk?: RntrcUfRisk | null;
}

/**
 * Fetch com timeout + retry com backoff+jitter, distinguindo 429/5xx (transitório — BrasilAPI
 * ocasionalmente rate-limita ou fica instável) de outro 4xx definitivo (ex: 404 = CNPJ não
 * encontrado, não deve ser retentado). Antes, o retry local aqui só cobria erro de
 * rede/timeout e 5xx — um 429 real da BrasilAPI já caía direto em `upstream_error_429` sem
 * nenhuma nova tentativa, e sem nenhum backoff entre tentativas (risco de piorar o rate limit).
 * Delegado a `fetchWithProviderRetry` (lib/enrichment/providerFetch.ts), compartilhado com
 * Apollo/Hunter/Google Places.
 */
async function fetchWithRetry(
  url: string,
  init: RequestInit,
  attempts = 2,
  timeoutMs = 8000,
): Promise<Response> {
  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'brasilapi.com.br') {
    throw new Error('invalid_upstream_url');
  }

  return fetchWithProviderRetry(url, init, {
    retries: Math.max(0, attempts - 1),
    timeoutMs,
    providerName: 'BrasilAPI',
    allowedHosts: ['brasilapi.com.br'],
  });
}

function formatPhone(ddd_telefone: string): string | null {
  const digits = (ddd_telefone || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const ddd = digits.slice(0, 2);
  const rest = digits.slice(2);
  return rest.length === 9
    ? `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}`
    : `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
}

// CodeQL (achado real, PR #454): "server-side request forgery" — `cnpj` chega aqui a partir de 3
// pontos de entrada com texto livre do usuário (CompanyController.enrichCompany `req.body.cnpj`,
// POST /enrich-cnpj `req.body.cnpj`, POST /companies/:id/enrich-cascade `req.body.cnpj` via
// CascadeEnrichmentOptions) e é interpolado direto no path da URL da BrasilAPI. `isValidCnpj`
// (lib/cnpj.ts) já faz a validação de negócio real (dígito verificador) antes de qualquer uso,
// mas por rodar num helper externo o CodeQL não consegue provar, só a partir da chamada, que o
// valor usado depois está restrito a dígitos — por isso a checagem abaixo repete o mesmo requisito
// (14 dígitos, exatamente o que `isValidCnpj` já exige) como um regex inline, direto na condição
// que guarda o uso de `cnpj` na URL.
const CNPJ_DIGITS_ONLY = /^\d{14}$/;

const sharedBrasilApiCache = new BrasilApiCnpjCache<CnpjLookupResult>();

export interface FetchCnpjDataOptions {
  /** Competência do cache (YYYY-MM); padrão: mês atual UTC. */
  competencia?: string;
  /** Cache injetado (testes); padrão: compartilhado em memória do processo. */
  cache?: BrasilApiCnpjCache<CnpjLookupResult>;
  /** Relógio injetado (testes). */
  now?: () => Date;
}

/**
 * Consulta dados cadastrais reais de um CNPJ na Receita Federal via BrasilAPI
 * (fonte oficial, gratuita, sem chave), com cache por CNPJ+competência (F3):
 * encontrado vale até o fim da competência, 404 vale 24h, erro transitório
 * nunca é cacheado.
 */
export async function fetchCnpjData(
  cnpjRaw: string,
  options: FetchCnpjDataOptions = {},
): Promise<CnpjLookupResult> {
  const cnpj = sanitizeCnpj(cnpjRaw);
  if (!CNPJ_DIGITS_ONLY.test(cnpj) || !isValidCnpj(cnpj)) {
    return { found: false, cnpj: cnpjRaw, source: 'BrasilAPI-CNPJ', error: 'invalid_format' };
  }
  const competencia = options.competencia ?? competenciaOf((options.now ?? (() => new Date()))());
  const cache = options.cache ?? sharedBrasilApiCache;
  return cache.getOrFetch(cnpj, competencia, () => fetchCnpjDataUncached(cnpj));
}

async function fetchCnpjDataUncached(cnpjRaw: string): Promise<CnpjLookupResult> {
  const cnpj = sanitizeCnpj(cnpjRaw);
  if (!CNPJ_DIGITS_ONLY.test(cnpj) || !isValidCnpj(cnpj)) {
    return { found: false, cnpj: cnpjRaw, source: 'BrasilAPI-CNPJ', error: 'invalid_format' };
  }

  let res: Response;
  try {
    res = await fetchWithRetry(`${BRASIL_API_BASE}/cnpj/v1/${cnpj}`, {
      headers: BRASIL_API_HEADERS,
    });
  } catch (error: any) {
    const reason =
      error instanceof HttpTimeoutError || (error instanceof Error && error.name === 'AbortError')
        ? 'timeout'
        : 'network_error';
    return { found: false, cnpj: formatCnpj(cnpj), source: 'BrasilAPI-CNPJ', error: reason };
  }
  if (res.status === 404) {
    return { found: false, cnpj: formatCnpj(cnpj), source: 'BrasilAPI-CNPJ', error: 'not_found' };
  }
  if (!res.ok) {
    return {
      found: false,
      cnpj: formatCnpj(cnpj),
      source: 'BrasilAPI-CNPJ',
      error: `upstream_error_${res.status}`,
    };
  }

  let raw: BrasilApiCnpjResponse;
  try {
    raw = (await res.json()) as BrasilApiCnpjResponse;
    if (
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw) ||
      typeof raw.razao_social !== 'string' ||
      !raw.razao_social.trim() ||
      sanitizeCnpj(typeof raw.cnpj === 'string' ? raw.cnpj : '') !== cnpj ||
      (raw.capital_social !== undefined &&
        raw.capital_social !== null &&
        !Number.isFinite(raw.capital_social)) ||
      (raw.cnae_fiscal !== undefined &&
        raw.cnae_fiscal !== null &&
        !Number.isFinite(raw.cnae_fiscal))
    )
      return {
        found: false,
        cnpj: formatCnpj(cnpj),
        source: 'BrasilAPI-CNPJ',
        error: 'invalid_response',
      };
  } catch {
    return {
      found: false,
      cnpj: formatCnpj(cnpj),
      source: 'BrasilAPI-CNPJ',
      error: 'invalid_response',
    };
  }
  const employeeEstimate = PORTE_TO_EMPLOYEE_ESTIMATE[raw.codigo_porte] ?? null;

  const asText = (v: unknown): string => (typeof v === 'string' ? v : '');
  const addressParts = [raw.logradouro, raw.numero, raw.complemento, raw.bairro]
    .map(asText)
    .filter(Boolean);
  const qsa = (Array.isArray(raw.qsa) ? raw.qsa : [])
    .filter(
      (s): s is { nome_socio: string; qualificacao_socio: string } =>
        !!s && typeof s === 'object' && typeof s.nome_socio === 'string' && !!s.nome_socio.trim(),
    )
    .map((s) => ({
      nome: s.nome_socio,
      qualificacao: typeof s.qualificacao_socio === 'string' ? s.qualificacao_socio : '',
    }));
  const phones = [formatPhone(raw.ddd_telefone_1), formatPhone(raw.ddd_telefone_2)].filter(
    (p): p is string => !!p,
  );

  return {
    found: true,
    cnpj: formatCnpj(cnpj),
    source: 'BrasilAPI-CNPJ',
    raw,
    data: {
      legalName: raw.razao_social,
      tradeName: raw.nome_fantasia || raw.razao_social,
      situacaoCadastral: raw.descricao_situacao_cadastral,
      naturezaJuridica: raw.natureza_juridica,
      capitalSocial: raw.capital_social,
      dataAbertura: raw.data_inicio_atividade,
      cnae: String(raw.cnae_fiscal),
      cnaeDescription: raw.cnae_fiscal_descricao,
      size: raw.porte,
      employeeCountEstimate: employeeEstimate?.count ?? null,
      address: addressParts.join(', '),
      city: raw.municipio,
      state: raw.uf,
      zipCode: raw.cep,
      phones,
      emails: raw.email ? [raw.email] : [],
      qsa,
    },
  };
}

export interface CepLookupResult {
  found: boolean;
  source: 'BrasilAPI-CEP';
  street?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
}

/** Consulta endereço real por CEP via BrasilAPI (Correios), usada quando o CNPJ não traz endereço completo. */
export async function fetchCepData(cepRaw: string): Promise<CepLookupResult> {
  const cep = (cepRaw || '').replace(/\D/g, '');
  if (cep.length !== 8) return { found: false, source: 'BrasilAPI-CEP' };

  try {
    const res = await fetchWithRetry(`${BRASIL_API_BASE}/cep/v2/${cep}`, {
      headers: BRASIL_API_HEADERS,
    });
    if (!res.ok) return { found: false, source: 'BrasilAPI-CEP' };
    const data = await res.json();
    // found:true só com forma mínima comprovada — corpo vazio/inesperado não é endereço.
    if (
      !data ||
      typeof data !== 'object' ||
      typeof data.city !== 'string' ||
      !data.city.trim() ||
      typeof data.state !== 'string' ||
      !data.state.trim()
    ) {
      return { found: false, source: 'BrasilAPI-CEP' };
    }
    return {
      found: true,
      source: 'BrasilAPI-CEP',
      street: data.street,
      neighborhood: data.neighborhood,
      city: data.city,
      state: data.state,
    };
  } catch {
    return { found: false, source: 'BrasilAPI-CEP' };
  }
}
