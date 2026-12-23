/**
 * Catálogo de feature flags conhecidas pela plataforma — definido em código (revisado em PR),
 * não criável livremente via API. `FeatureFlagsUseCases.syncRegistry()` garante, no boot do
 * servidor, que toda chave aqui existe como linha em `FeatureFlag` (upsert idempotente); o valor
 * default global fica ali. O que É alterável em runtime, sem deploy, é o override por
 * organização (`OrganizationFeatureFlag`, via PUT/DELETE /api/feature-flags/:key, só ADMIN).
 * Rollout percentual (`rolloutPercentage`) também é decisão deste catálogo, sincronizada no
 * boot; o kill-switch global de emergência vem da env `FEATURE_KILL_SWITCHES` (quem opera o
 * deploy), sem rota — nenhum dos dois é editável por ADMIN de tenant.
 *
 * DEC-06 (ativações dormentes): as flags de Eixo nascem DESLIGADAS (`enabledByDefault: false`).
 * Ativação é uma a uma, por override de organização piloto, com ID e pré-condições próprios —
 * nunca em bloco e nunca por nascimento em banco/ambiente novo. Só `bug_report_module`
 * (botão de UI, sem efeito em produção/credencial) nasce ligado.
 *
 * Isto é deliberadamente mais restrito que "qualquer ADMIN pode criar/editar o default global de
 * qualquer flag": um ADMIN de uma organização não deve conseguir mudar o comportamento de TODAS
 * as outras organizações só alterando o catálogo global — só o próprio tenant.
 */
export interface FeatureFlagDefinition {
  key: string;
  description: string;
  enabledByDefault: boolean;
  /**
   * Rollout percentual por organização (inteiro 0–100): percentual de organizações com a
   * flag ligada, resolvido por hash determinístico (ver rolloutBucket.ts). Ausente = sem
   * rollout (`null` no banco), valendo o default global. É decisão de plataforma versionada
   * neste catálogo (mudar percentual é deploy revisado em PR) — nunca editável por ADMIN de
   * tenant. Override da organização e kill-switch global vencem o percentual.
   */
  rolloutPercentage?: number;
   * Governança (R3): dono responsável pela flag e data-limite de revisão (AAAA-MM-DD).
   * Owner aqui é o dono de GOVERNANÇA do catálogo (27 VIC) enquanto os donos por Eixo
   * não forem nomeados — trocar pelo dono do domínio quando ele existir. Flag vencida
   * não desliga sozinha: ela aparece no relatório de integridade para decisão humana.
  owner: string;
  reviewBy: string;
}

export const FEATURE_FLAG_REGISTRY: readonly FeatureFlagDefinition[] = [
  {
    key: 'API_KEY_ACCESS_ENABLED',
    description:
      'Habilita o acesso máquina-a-máquina por API key (/api/v1) para a organização. Default desligado; exige também o kill switch global API_KEY_ACCESS_ENABLED=true no ambiente.',
    enabledByDefault: false,
  },
  {
    key: 'bug_report_module',
    description: 'Exibe o botão flutuante "Reportar problema" no frontend, para todas as marcas.',
    enabledByDefault: true,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'BEHAVIORAL_ENGINE_ENABLED',
    description:
      'Ativa o motor de gamificação adaptativa e missões baseadas em gargalos comerciais (Eixo 4).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'ADAPTIVE_CADENCE_ENABLED',
    description:
      'Ativa a otimização inteligente de cadências e resgate de leads estagnados do Self-Driving CRM (Eixo 7).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'ROI_SIMULATOR_ENABLED',
    description:
      'Ativa a simulação econômica determinística em 3 cenários e geração de Business Cases (Eixo 17).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'VALUE_REALIZATION_ENABLED',
    description:
      'Ativa o acompanhamento contínuo pós-venda de promessas e valor entregue ao cliente (Eixo 17).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'REVENUE_ORACLE_ENABLED',
    description:
      'Ativa o Cockpit Executivo de projeção de receita, backtesting e simulação What-If (Eixo 20).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'TERRITORY_RECOMMENDATIONS_ENABLED',
    description:
      'Ativa as recomendações supervisionadas de redistribuição equilibrada de contas e leads (Eixo 20).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'BIMODAL_LIVE_VOICE_ENABLED',
    description:
      'Ativa o copiloto de voz bidirecional em tempo real para VoiceHub e Roleplay com suporte a barge-in (Eixo 5).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'METHODOLOGICAL_TWINS_ENABLED',
    description:
      'Ativa os Digital Twins Metodológicos agregados e mentoria de técnicas comerciais de alta performance (Eixo 8).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'MOBILE_EDGE_AI_ENABLED',
    description:
      'Ativa inteligência local no mobile, cache de briefings de visita e geofencing consentido (Eixo 9).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'WAR_ROOM_ARENA_ENABLED',
    description:
      'Ativa a War Room Arena para duelos e treinamentos colaborativos de superação de objeções com gamificação (Eixo 14).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
  {
    key: 'SHADOW_COPYWRITING_ENABLED',
    description:
      'Ativa o Shadow Copywriting para personalização de abordagens comerciais por vendedor com revisão humana obrigatória (Eixo 15).',
    enabledByDefault: false,
    owner: '27 VIC (governança de flags)',
    reviewBy: '2027-01-15',
  },
];

/** Origem do valor efetivo, na ordem de resolução do servidor (kill-switch > override >
 *  rollout percentual > default global). Só leitura: explica por que a flag está
 *  ligada/desligada para esta organização. */
export type FeatureFlagSource = 'kill-switch' | 'override' | 'rollout' | 'default';
/**
 * Exceções formais à convenção SCREAMING_SNAKE_CASE das chaves (R4 da auditoria DEC-06).
 * `bug_report_module` é chave legada já persistida; renomear exige migração de dados e
 * decisão própria — até lá ela é exceção declarada, não descuido silencioso.
 */
export const FEATURE_FLAG_KEY_EXCEPTIONS: readonly string[] = ['bug_report_module'];

const FEATURE_FLAG_KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;

export interface FeatureFlagRegistryProblem {
  key: string;
  problem: 'duplicada' | 'fora_do_padrao' | 'sem_descricao' | 'sem_dono' | 'revisao_vencida';
}

/**
 * Integridade do catálogo (R3/R4): chaves únicas, no padrão SCREAMING_SNAKE_CASE
 * (salvo exceções declaradas) e com descrição. Puro e somente leitura — quem chama
 * decide o que fazer com os problemas; nada é ativado ou apagado aqui.
 */
export function validateFeatureFlagRegistry(
  registry: readonly FeatureFlagDefinition[] = FEATURE_FLAG_REGISTRY,
  today: string = new Date().toISOString().slice(0, 10),
): FeatureFlagRegistryProblem[] {
  const problems: FeatureFlagRegistryProblem[] = [];
  const seen = new Set<string>();
  for (const flag of registry) {
    if (seen.has(flag.key)) problems.push({ key: flag.key, problem: 'duplicada' });
    seen.add(flag.key);
    if (
      !FEATURE_FLAG_KEY_PATTERN.test(flag.key) &&
      !FEATURE_FLAG_KEY_EXCEPTIONS.includes(flag.key)
    ) {
      problems.push({ key: flag.key, problem: 'fora_do_padrao' });
    }
    if (!flag.description?.trim()) problems.push({ key: flag.key, problem: 'sem_descricao' });
    if (!flag.owner?.trim()) problems.push({ key: flag.key, problem: 'sem_dono' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(flag.reviewBy ?? '') || flag.reviewBy < today) {
      problems.push({ key: flag.key, problem: 'revisao_vencida' });
    }
  }
  return problems;
}

/**
 * Chaves presentes no banco mas fora do catálogo em código (órfãs). O sync de boot não
 * apaga órfãs de propósito; esta função só as lista para relatório — remoção exige G4.
 */
export function findOrphanFlagKeys(
  databaseKeys: readonly string[],
  registry: readonly FeatureFlagDefinition[] = FEATURE_FLAG_REGISTRY,
): string[] {
  const known = new Set(registry.map((flag) => flag.key));
  return databaseKeys.filter((key) => !known.has(key));
}

/**
 * Liberação gradual determinística por organização (rollout percentual).
 * Bucket estável 0-99 derivado de `flagKey:organizationId` (FNV-1a): a mesma organização
 * cai sempre no mesmo bucket para a mesma flag, sem sorteio por requisição e sem estado.
 * Fail-closed: percentual inválido (NaN, <0, >100), chave ou organização vazias => fora
 * do rollout. Percentual 0 => ninguém; 100 => todas as organizações válidas.
 * Função pura e dormente: nenhum caller a usa ainda; ativação exige despacho próprio.
 */
export function rolloutBucket(flagKey: string, organizationId: string): number | null {
  const key = flagKey?.trim();
  const org = organizationId?.trim();
  if (!key || !org) return null;
  let hash = 0x811c9dc5;
  const input = `${key}:${org}`;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 100;
}

export function isOrganizationInRollout(
  flagKey: string,
  organizationId: string,
  rolloutPercent: number,
): boolean {
  if (!Number.isFinite(rolloutPercent) || rolloutPercent < 0 || rolloutPercent > 100) {
    return false;
  }
  const bucket = rolloutBucket(flagKey, organizationId);
  if (bucket === null) return false;
  return bucket < rolloutPercent;
}

export interface ResolvedFeatureFlag {
  key: string;
  description: string;
  enabled: boolean;
  /** true somente quando existe override da organização — mesmo que o kill-switch global
   *  esteja vencendo o valor efetivo (`source: 'kill-switch'`). */
  isOverridden: boolean;
  source: FeatureFlagSource;
  /** Percentual de rollout configurado no catálogo, ou null quando a flag não usa rollout. */
  rolloutPercentage: number | null;
  /** Id do ADMIN que fez a última alteração do override — só presente quando `isOverridden` é
   *  true (o default global do catálogo não tem "quem alterou"). Sem FK (ver
   *  OrganizationFeatureFlag no schema): pode apontar para um usuário já removido. */
  updatedByUserId?: string | null;
  /** Quando o override foi alterado pela última vez — mesma condição de `updatedByUserId`. */
  updatedAt?: Date | null;
}

export interface FeatureFlagRecord {
  id: string;
  key: string;
  description: string;
  enabled: boolean;
  rolloutPercentage: number | null;
}

export interface OrganizationOverride {
  enabled: boolean;
  updatedByUserId?: string | null;
  updatedAt?: Date;
}

export interface FeatureFlagRepository {
  upsertCatalogEntry(flag: FeatureFlagDefinition): Promise<void>;
  findByKey(key: string): Promise<FeatureFlagRecord | null>;
  findByKeyWithOrganizationOverride(
    key: string,
    organizationId: string,
  ): Promise<(FeatureFlagRecord & { organizationOverride: OrganizationOverride | null }) | null>;
  findAllWithOrganizationOverride(
    organizationId: string,
  ): Promise<Array<FeatureFlagRecord & { organizationOverride: OrganizationOverride | null }>>;
  upsertOrganizationOverride(
    organizationId: string,
    featureFlagId: string,
    enabled: boolean,
    updatedByUserId: string,
  ): Promise<void>;
  deleteOrganizationOverride(organizationId: string, featureFlagId: string): Promise<void>;
}
