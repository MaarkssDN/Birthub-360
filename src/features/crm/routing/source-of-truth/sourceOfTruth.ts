/**
 * N16 — Fonte-da-verdade configurável por entidade (47 Dante, Squad 40).
 *
 * O cliente decide, por entidade, quem manda: o Birthub ou o CRM externo
 * conectado. Esta é a regra de AUTORIDADE (quem pode escrever e em que
 * direção o sync anda); ela é anterior e complementar ao N12
 * (sync-conflicts, 53 Vega), que resolve o que acontece quando os dois
 * lados mudaram o mesmo campo. Sem autoridade definida, roteamento e sync
 * não sabem se aplicam ou apenas sugerem — e aplicar no sistema errado
 * sobrescreve o dado do cliente no CRM que ele já usa.
 *
 * Padrão seguro (fail-closed): sem configuração do tenant, quem manda é o
 * CRM externo e o Birthub é espelho somente-leitura daquela entidade.
 * Write-back nasce desligado; só liga quando o cliente escolhe
 * explicitamente 'birthub' para a entidade (ou como padrão do tenant).
 *
 * Módulo puro: decide e explica em pt-BR; quem chama persiste a config,
 * aplica a escrita ou enfileira a sugestão. Sem PII na decisão.
 */

export const SOURCE_OF_TRUTH_ENTITIES = [
  'lead',
  'contact',
  'company',
  'deal',
  'activity',
] as const;

export type SourceOfTruthEntity = (typeof SOURCE_OF_TRUTH_ENTITIES)[number];

/** Quem manda na entidade: o Birthub ou o CRM externo conectado. */
export type SourceOfTruthAuthority = 'birthub' | 'external-crm';

export interface SourceOfTruthConfig {
  tenantId: string;
  /** Conexão do CRM externo à qual a config se refere, quando houver. */
  connectionId?: string;
  /** Autoridade padrão do tenant para entidades sem escolha própria. */
  defaultAuthority?: SourceOfTruthAuthority;
  /** Escolha explícita do cliente por entidade; vence o padrão do tenant. */
  byEntity?: Partial<Record<SourceOfTruthEntity, SourceOfTruthAuthority>>;
}

export type SourceOfTruthOrigin = 'entity' | 'tenant-default' | 'safe-default';

export interface ResolvedSourceOfTruth {
  tenantId: string;
  entity: SourceOfTruthEntity;
  authority: SourceOfTruthAuthority;
  origin: SourceOfTruthOrigin;
  /** Birthub pode gravar a entidade (e fazer write-back ao CRM externo). */
  birthubCanWrite: boolean;
  /** CRM externo é a origem; Birthub mantém espelho somente-leitura. */
  birthubIsMirror: boolean;
  syncDirection: 'birthub-to-external-crm' | 'external-crm-to-birthub';
  reason: string;
}

export type WriteActor = SourceOfTruthAuthority;

export type WriteOperation =
  | 'create'
  | 'update'
  | 'delete'
  | 'assign-owner'
  | 'change-stage';

export type WriteAction =
  /** Ator é a autoridade: aplicar a escrita. */
  | 'apply'
  /** Não aplicar: registrar sugestão para humano/autoridade decidir. */
  | 'suggest-only'
  /** Criar direto na autoridade e espelhar de volta (ex.: lead capturado). */
  | 'forward-to-authority'
  /** Escrita proibida nesta direção (ex.: apagar registro da autoridade). */
  | 'reject';

export interface WriteDecision {
  allowed: boolean;
  action: WriteAction;
  entity: SourceOfTruthEntity;
  authority: SourceOfTruthAuthority;
  actor: WriteActor;
  operation: WriteOperation;
  reason: string;
}

export class SourceOfTruthViolationError extends Error {
  readonly code = 'SOURCE_OF_TRUTH_VIOLATION';
  readonly decision: WriteDecision;

  constructor(decision: WriteDecision) {
    super(decision.reason);
    this.name = 'SourceOfTruthViolationError';
    this.decision = decision;
  }
}

const ENTITY_LABELS: Record<SourceOfTruthEntity, string> = {
  lead: 'leads',
  contact: 'contatos',
  company: 'empresas',
  deal: 'negócios',
  activity: 'atividades',
};

function isEntity(value: string): value is SourceOfTruthEntity {
  return (SOURCE_OF_TRUTH_ENTITIES as readonly string[]).includes(value);
}

function isAuthority(value: unknown): value is SourceOfTruthAuthority {
  return value === 'birthub' || value === 'external-crm';
}

/**
 * Config vem de banco/JSON do tenant: entidade ou autoridade desconhecida é
 * erro observável, nunca fallback silencioso — um typo ('deals', 'crm')
 * não pode inverter quem manda sem ninguém perceber.
 */
function assertValidConfig(config: SourceOfTruthConfig): string {
  const tenantId = config.tenantId?.trim() ?? '';
  if (tenantId.length === 0) {
    throw new Error('Configuração de fonte-da-verdade sem tenantId válido.');
  }
  if (
    config.defaultAuthority !== undefined &&
    !isAuthority(config.defaultAuthority)
  ) {
    throw new Error(
      `defaultAuthority inválida: ${String(config.defaultAuthority)} (esperado 'birthub' ou 'external-crm').`,
    );
  }
  for (const [entity, authority] of Object.entries(config.byEntity ?? {})) {
    if (!isEntity(entity)) {
      throw new Error(
        `Entidade desconhecida na fonte-da-verdade: '${entity}' (esperado uma de ${SOURCE_OF_TRUTH_ENTITIES.join(', ')}).`,
      );
    }
    if (!isAuthority(authority)) {
      throw new Error(
        `Autoridade inválida para '${entity}': ${String(authority)} (esperado 'birthub' ou 'external-crm').`,
      );
    }
  }
  return tenantId;
}

function assertValidEntity(entity: SourceOfTruthEntity): void {
  if (!isEntity(entity)) {
    throw new Error(
      `Entidade desconhecida na fonte-da-verdade: '${String(entity)}' (esperado uma de ${SOURCE_OF_TRUTH_ENTITIES.join(', ')}).`,
    );
  }
}

/** Resolve quem manda numa entidade para o tenant, com a origem da escolha. */
export function resolveSourceOfTruth(
  config: SourceOfTruthConfig,
  entity: SourceOfTruthEntity,
): ResolvedSourceOfTruth {
  const tenantId = assertValidConfig(config);
  assertValidEntity(entity);

  const label = ENTITY_LABELS[entity];
  const chosen = config.byEntity?.[entity];
  const authority: SourceOfTruthAuthority =
    chosen ?? config.defaultAuthority ?? 'external-crm';
  const origin: SourceOfTruthOrigin =
    chosen !== undefined
      ? 'entity'
      : config.defaultAuthority !== undefined
        ? 'tenant-default'
        : 'safe-default';

  const birthubCanWrite = authority === 'birthub';
  const reason = birthubCanWrite
    ? `O Birthub manda em ${label}: grava e faz write-back ao CRM externo; edição lá não sobrescreve (vira conflito, N12).`
    : origin === 'safe-default'
      ? `Sem escolha do cliente, o CRM externo manda em ${label} e o Birthub é espelho somente-leitura (padrão seguro, write-back desligado).`
      : `O CRM externo manda em ${label}: o Birthub é espelho somente-leitura e não faz write-back.`;

  return {
    tenantId,
    entity,
    authority,
    origin,
    birthubCanWrite,
    birthubIsMirror: !birthubCanWrite,
    syncDirection: birthubCanWrite
      ? 'birthub-to-external-crm'
      : 'external-crm-to-birthub',
    reason,
  };
}

/**
 * Decide uma escrita concreta. Ator que não é a autoridade nunca aplica:
 * - create: encaminha para criar na autoridade e espelhar de volta
 *   (lead capturado no Birthub nasce no CRM que manda, sem duplicar);
 * - update / assign-owner / change-stage: só sugere — em especial o
 *   roteamento (47) calcula o dono, mas quem grava é a autoridade;
 * - delete: rejeitado — apagar registro alheio não vira sugestão.
 */
export function decideWrite(
  config: SourceOfTruthConfig,
  params: {
    tenantId: string;
    entity: SourceOfTruthEntity;
    actor: WriteActor;
    operation: WriteOperation;
  },
): WriteDecision {
  const resolved = resolveSourceOfTruth(config, params.entity);

  // Isolamento: config de um tenant nunca decide escrita de outro (§26).
  if (params.tenantId.trim() !== resolved.tenantId) {
    throw new Error(
      'Fonte-da-verdade de outro tenant não decide esta escrita (isolamento por tenant).',
    );
  }
  if (!isAuthority(params.actor)) {
    throw new Error(
      `Ator de escrita inválido: ${String(params.actor)} (esperado 'birthub' ou 'external-crm').`,
    );
  }

  const label = ENTITY_LABELS[params.entity];
  const base = {
    entity: params.entity,
    authority: resolved.authority,
    actor: params.actor,
    operation: params.operation,
  };

  if (params.actor === resolved.authority) {
    return {
      ...base,
      allowed: true,
      action: 'apply',
      reason: `Quem manda em ${label} é ${params.actor === 'birthub' ? 'o Birthub' : 'o CRM externo'}: escrita aplicada e espelhada para o outro lado.`,
    };
  }

  if (params.operation === 'delete') {
    return {
      ...base,
      allowed: false,
      action: 'reject',
      reason: `Apagar ${label} só na autoridade (${resolved.authority === 'birthub' ? 'Birthub' : 'CRM externo'}); o espelho não apaga o registro original.`,
    };
  }

  if (params.operation === 'create') {
    return {
      ...base,
      allowed: false,
      action: 'forward-to-authority',
      reason: `Criar ${label} direto na autoridade (${resolved.authority === 'birthub' ? 'Birthub' : 'CRM externo'}) e espelhar de volta, para não nascer duplicado nos dois sistemas.`,
    };
  }

  const verb =
    params.operation === 'assign-owner'
      ? 'O roteamento pode sugerir o dono'
      : params.operation === 'change-stage'
        ? 'A mudança de etapa pode ser sugerida'
        : 'A edição pode ser sugerida';
  return {
    ...base,
    allowed: false,
    action: 'suggest-only',
    reason: `${verb}, mas quem grava ${label} é ${resolved.authority === 'birthub' ? 'o Birthub' : 'o CRM externo'}; nada é aplicado no espelho.`,
  };
}

/** Igual a decideWrite, mas lança SourceOfTruthViolationError se não aplicar. */
export function assertWriteAllowed(
  config: SourceOfTruthConfig,
  params: {
    tenantId: string;
    entity: SourceOfTruthEntity;
    actor: WriteActor;
    operation: WriteOperation;
  },
): WriteDecision {
  const decision = decideWrite(config, params);
  if (!decision.allowed) {
    throw new SourceOfTruthViolationError(decision);
  }
  return decision;
}

export interface SourceOfTruthSummary {
  tenantId: string;
  entities: ResolvedSourceOfTruth[];
  birthubOwns: SourceOfTruthEntity[];
  externalCrmOwns: SourceOfTruthEntity[];
  /** Combinações válidas, mas que cruzam autoridade e pedem atenção. */
  warnings: string[];
}

/** Visão completa da config para a tela do cliente e para auditoria. */
export function summarizeSourceOfTruth(
  config: SourceOfTruthConfig,
): SourceOfTruthSummary {
  const entities = SOURCE_OF_TRUTH_ENTITIES.map((entity) =>
    resolveSourceOfTruth(config, entity),
  );
  const owns = (authority: SourceOfTruthAuthority) =>
    entities.filter((e) => e.authority === authority).map((e) => e.entity);
  const authorityOf = (entity: SourceOfTruthEntity) =>
    entities.find((e) => e.entity === entity)?.authority;

  const warnings: string[] = [];
  if (authorityOf('lead') !== authorityOf('deal')) {
    warnings.push(
      'Leads e negócios têm autoridades diferentes: a conversão lead→negócio cruza sistemas e precisa nascer na autoridade de negócios.',
    );
  }
  if (authorityOf('contact') !== authorityOf('company')) {
    warnings.push(
      'Contatos e empresas têm autoridades diferentes: o vínculo contato↔empresa pode ficar só de um lado; confira o mapeamento.',
    );
  }
  if (entities.every((e) => e.origin === 'safe-default')) {
    warnings.push(
      'Nenhuma escolha registrada: tudo no padrão seguro (CRM externo manda, write-back desligado).',
    );
  }

  return {
    tenantId: entities[0].tenantId,
    entities,
    birthubOwns: owns('birthub'),
    externalCrmOwns: owns('external-crm'),
    warnings,
  };
}
