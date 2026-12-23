import { z } from 'zod';
import { isValidCnpj } from '../../../lib/cnpj.js';
import { MAX_LEADS_PER_SEARCH } from '../domain/searchIntent.js';

/**
 * Espelha `ProspectCriteria` (prospecting.service.ts) — sem isso, um filtro em formato errado
 * (ex: `quantidade` como string, `estado` como array) falhava silenciosamente lá dentro: nada
 * quebrava, mas o filtro em questão simplesmente não pegava, e o vendedor só via um resultado
 * estranho sem entender por quê. Todo campo é livre-texto/número solto de propósito — a Apollo é
 * quem de fato interpreta o valor; aqui só garantimos o tipo e um teto de tamanho.
 *
 * Compartilhado entre `/api/prospecting/discover` (multi-provider) e as ferramentas standalone de
 * `/api/prospecting/tools/*` (Google Places / Apollo isolados) — mesmo shape de critério em
 * qualquer um dos dois modos de busca.
 *
 * Artefato de cópia (fullwidth/zero-width): critério colado de planilha/IA com
 * `quantidade: '１５'`, `modoPesquisa: 'ｃｏｍｐｌｅｔｏ'` ou CNAE em variante reprovava na rota,
 * e texto só-invisível passava como filtro fantasma (`trim()` não remove zero-width). A forma
 * limpa (NFKC + invisível removido) casa o mesmo critério; só-invisível vale ausente em campo
 * opcional, e inválido/fora da faixa segue rejeitado — nunca default inventado.
 */
export function cleanDiscoverCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

function parseCopyNumber(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const cleaned = cleanDiscoverCopyText(value).replace(/\s+/g, '');
  if (!cleaned) return Number.NaN;
  // pt-BR: ponto de milhar + vírgula decimal ('1.000,50' -> 1000.5).
  return Number(cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned);
}

function parseCopyBoolean(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const cleaned = cleanDiscoverCopyText(value).toLowerCase();
  if (cleaned === 'true') return true;
  if (cleaned === 'false') return false;
  return value;
}

function cleanCopyList(value: unknown): unknown {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return value;
  return [...new Set(value.map(cleanDiscoverCopyText).filter(Boolean))];
}

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? cleanDiscoverCopyText(value) || undefined : value),
    z.string().max(max).optional(),
  );
const text = optionalText(1000);
const optionalValues = (maxItems = 30) =>
  z.preprocess(cleanCopyList, z.array(z.string().min(1).max(200)).max(maxItems).optional());
const values = optionalValues();
const optionalPatternList = (pattern: RegExp, maxItems: number) =>
  z.preprocess(cleanCopyList, z.array(z.string().regex(pattern)).max(maxItems).optional());
const optionalNumber = (schema: z.ZodNumber) => z.preprocess(parseCopyNumber, schema.optional());
const optionalBoolean = z.preprocess(parseCopyBoolean, z.boolean().optional());
const defaultText = (max: number) =>
  z.preprocess(
    (value) =>
      value === undefined ? '' : typeof value === 'string' ? cleanDiscoverCopyText(value) : value,
    z.string().max(max),
  );

const segmentDetails = z.object({
  subsegmento: text,
  nicho: text,
  produtos: values,
  servicos: values,
  descricaoIdeal: text,
  palavrasObrigatorias: values,
  palavrasOpcionais: values,
  palavrasExcluir: values,
  cnaePrincipal: z.preprocess(
    (value) => (typeof value === 'string' ? cleanDiscoverCopyText(value) || undefined : value),
    z
      .string()
      .regex(/^\d{7}$/)
      .optional(),
  ),
  cnaesSecundarios: optionalPatternList(/^\d{7}$/, 30),
  setorEconomico: text,
  tipoMercado: text,
  modeloNegocio: text,
  descricaoPesquisa: text,
});
const persona = z.object({
  nome: text,
  cargoPrincipal: text,
  cargosEquivalentes: values,
  cargosExcluir: values,
  departamentos: values,
  senioridades: values,
  localizacoes: values,
  palavrasChave: text,
  descricao: text,
  limite: optionalNumber(z.number().int().min(1).max(10)),
});
export const discoverCriteriaSchema = z
  .object({
    icpPesos: z.preprocess((value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      return Object.fromEntries(
        Object.entries(value)
          .map(([key, weight]) => [cleanDiscoverCopyText(key), parseCopyNumber(weight)] as const)
          .filter(([key]) => key),
      );
    }, z.record(z.string().max(50), z.number().min(0).max(100)).optional()),
    segmentoDetalhes: segmentDetails.optional(),
    personas: z.array(persona).max(10).optional(),
    cnpj: z.preprocess(
      (value) => (typeof value === 'string' ? cleanDiscoverCopyText(value) || undefined : value),
      z.string().refine(isValidCnpj, 'CNPJ inválido').optional(),
    ),
    modoPesquisa: z.preprocess(
      (value) =>
        typeof value === 'string' ? cleanDiscoverCopyText(value).toLowerCase() || undefined : value,
      z.enum(['economico', 'equilibrado', 'completo']).optional(),
    ),
    autorizarPagos: optionalBoolean,
    apolloFiltros: z
      .object({
        dominios: values,
        dominiosExcluir: values,
        organizacaoIds: values,
        funcionariosFaixas: optionalPatternList(/^\d+,\d+$/, 20),
        financiamentoTotalMin: optionalNumber(z.number().nonnegative()),
        financiamentoTotalMax: optionalNumber(z.number().nonnegative()),
        ultimaRodadaMin: optionalNumber(z.number().nonnegative()),
        ultimaRodadaMax: optionalNumber(z.number().nonnegative()),
      })
      .optional(),

    icp: optionalText(1000),
    decisorCargos: optionalValues(20),
    // Vazio = "todos os segmentos" (sem filtro) — ver `discovery.ts`/`organizationSearch.ts`, que já
    // tratam `segmento` vazio como ausência de filtro. Antes exigia min(1), forçando a UI a sempre
    // pré-selecionar um segmento logístico específico mesmo quando o ICP já não é mais vertical-específico.
    segmento: defaultText(200),
    localizacao: defaultText(200),
    // Teto de 20 — prioriza qualidade (CNPJ, decisores, notícias enriquecidos em todos os leads da
    // busca) em vez de volume. Mesma constante que `SearchIntent` usa para normalizar
    // `quantityRequested` (domain/searchIntent.ts) — uma única fonte de verdade, não mais um "20"
    // duplicado em cada lugar que precisa desse teto.
    quantidade: z.preprocess(
      (value) => (value === undefined ? MAX_LEADS_PER_SEARCH : parseCopyNumber(value)),
      z.number().int().min(1).max(MAX_LEADS_PER_SEARCH),
    ),
    estado: optionalText(100),
    cidade: optionalText(100),
    porte: optionalText(50),
    faturamentoMin: optionalNumber(z.number().nonnegative()),
    faturamentoMax: optionalNumber(z.number().nonnegative()),
    faturamentoMensalMin: optionalNumber(z.number().nonnegative()),
    faturamentoMensalMax: optionalNumber(z.number().nonnegative()),
    palavrasChave: optionalText(300),
    nomeEmpresa: optionalText(200),
    anoFundacaoMin: optionalNumber(z.number().int().min(1800).max(2100)),
    anoFundacaoMax: optionalNumber(z.number().int().min(1800).max(2100)),
    tecnologias: optionalText(500),
    tecnologiasExcluir: optionalText(500),
    localizacaoExcluir: optionalText(500),
    apenasCapitalAberto: optionalBoolean,
    pagina: optionalNumber(z.number().int().min(1).max(20)),
    excludeNames: values,
  })
  .superRefine((criteria, ctx) => {
    const ranges = [
      [criteria.faturamentoMin, criteria.faturamentoMax],
      [criteria.faturamentoMensalMin, criteria.faturamentoMensalMax],
      [criteria.anoFundacaoMin, criteria.anoFundacaoMax],
      [
        criteria.apolloFiltros?.financiamentoTotalMin,
        criteria.apolloFiltros?.financiamentoTotalMax,
      ],
      [criteria.apolloFiltros?.ultimaRodadaMin, criteria.apolloFiltros?.ultimaRodadaMax],
    ];
    if (ranges.some(([min, max]) => min != null && max != null && min > max))
      ctx.addIssue({
        code: 'custom',
        message: 'Intervalo mínimo deve ser menor ou igual ao máximo',
      });
  });
