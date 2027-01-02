// N16 — Fonte-da-verdade configurável (55 Ícaro, Squad 50).
//
// O cliente decide quem manda, por entidade (e, se precisar, por campo):
// o Birthub ou o CRM externo conectado. Sem essa decisão explícita, o sync
// bidirecional (N12) trata os dois lados como iguais e uma edição no lado
// "errado" pode sobrescrever o sistema que o cliente considera oficial.
//
//   authority = 'birthub' ....... Birthub manda: mudança vinda do CRM não
//                                 importa; vira drift sinalizado (nunca
//                                 sobrescreve, nunca some em silêncio).
//   authority = 'crm' ........... CRM manda: edição no Birthub não propaga
//                                 para o CRM; o campo é somente-leitura no
//                                 Birthub e o drift fica sinalizado até a
//                                 próxima sincronização restaurar o valor.
//   authority = 'bidirectional' . Os dois mandam (padrão): quem decide
//                                 conflito é o merge de três vias do N12.
//
// Este módulo é puro (sem rede, sem banco, sem relógio próprio): quem chama
// persiste a configuração, aplica o plano e grava a trilha. A trilha guarda
// nomes de campo e autoridade aplicada, nunca valores (PII fora do log).

/** Quem manda numa entidade/campo. Padrão seguro: 'bidirectional' (N12 decide). */
export type Authority = 'birthub' | 'crm' | 'bidirectional';

/** Lado onde uma mudança nasceu. */
export type ChangeOrigin = 'birthub' | 'crm';

export interface SourceOfTruthConfig {
  tenantId: string;
  connectionId: string;
  /** Autoridade geral da conexão. Omitido = 'bidirectional'. */
  defaultAuthority?: Authority;
  /** Sobrescreve por entidade semântica (ex.: { deal: 'crm', contact: 'birthub' }). */
  entityAuthorities?: Record<string, Authority>;
  /**
   * Sobrescreve por campo semântico dentro da entidade
   * (ex.: { deal: { valor: 'birthub' } }). Campo vence entidade, que vence o padrão.
   */
  fieldAuthorities?: Record<string, Record<string, Authority>>;
}

export type AuthoritySource = 'field' | 'entity' | 'default';

export interface ResolvedAuthority {
  authority: Authority;
  source: AuthoritySource;
  entityKind: string;
  field?: string;
}

const AUTHORITIES: ReadonlySet<string> = new Set(['birthub', 'crm', 'bidirectional']);

function assertAuthority(value: unknown, where: string): asserts value is Authority {
  if (typeof value !== 'string' || !AUTHORITIES.has(value)) {
    throw new Error(`source-of-truth: autoridade inválida em ${where}: ${JSON.stringify(value)} (esperado birthub|crm|bidirectional)`);
  }
}

function assertName(value: unknown, where: string): asserts value is string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`source-of-truth: nome vazio ou inválido em ${where}`);
  }
}

/**
 * Valida a configuração inteira, falhando fechado: autoridade desconhecida,
 * entidade/campo vazio ou tenant/conexão ausentes são erro — configuração
 * pela metade nunca é aplicada em silêncio.
 */
export function validateSourceOfTruthConfig(config: SourceOfTruthConfig): SourceOfTruthConfig {
  assertName(config?.tenantId, 'tenantId');
  assertName(config?.connectionId, 'connectionId');
  if (config.defaultAuthority !== undefined) assertAuthority(config.defaultAuthority, 'defaultAuthority');
  for (const [entityKind, authority] of Object.entries(config.entityAuthorities ?? {})) {
    assertName(entityKind, 'entityAuthorities (chave)');
    assertAuthority(authority, `entityAuthorities.${entityKind}`);
  }
  for (const [entityKind, fields] of Object.entries(config.fieldAuthorities ?? {})) {
    assertName(entityKind, 'fieldAuthorities (chave)');
    for (const [field, authority] of Object.entries(fields ?? {})) {
      assertName(field, `fieldAuthorities.${entityKind} (chave)`);
      assertAuthority(authority, `fieldAuthorities.${entityKind}.${field}`);
    }
  }
  return config;
}

/** Resolve quem manda: campo > entidade > padrão da conexão > 'bidirectional'. */
export function resolveAuthority(config: SourceOfTruthConfig, entityKind: string, field?: string): ResolvedAuthority {
  validateSourceOfTruthConfig(config);
  assertName(entityKind, 'entityKind');
  if (field !== undefined) {
    assertName(field, 'field');
    const byField = config.fieldAuthorities?.[entityKind]?.[field];
    if (byField !== undefined) return { authority: byField, source: 'field', entityKind, field };
  }
  const byEntity = config.entityAuthorities?.[entityKind];
  if (byEntity !== undefined) return { authority: byEntity, source: 'entity', entityKind, field };
  return { authority: config.defaultAuthority ?? 'bidirectional', source: 'default', entityKind, field };
}

export type SyncAction =
  /** Mudança nasceu no lado que manda (ou bidirecional): pode propagar. */
  | 'propagate'
  /** CRM manda e a edição nasceu no Birthub: não enviar; campo é somente-leitura aqui. */
  | 'block-local-edit'
  /** Birthub manda e a mudança veio do CRM: não importar; registrar drift. */
  | 'ignore-remote-change';

export interface FieldSyncPlan {
  action: SyncAction;
  authority: Authority;
  source: AuthoritySource;
  entityKind: string;
  field: string;
  origin: ChangeOrigin;
  /** Explicação em pt-BR para tela/log, sem valor de campo. */
  reason: string;
}

/**
 * Decide o destino de UMA mudança de campo conforme a fonte-da-verdade.
 * Edição no lado que não manda nunca propaga — e nunca é descartada em
 * silêncio: a ação bloqueada/ignorada é o sinal para a UI e para a trilha.
 */
export function planFieldSync(
  config: SourceOfTruthConfig,
  input: { entityKind: string; field: string; origin: ChangeOrigin },
): FieldSyncPlan {
  const { entityKind, field, origin } = input;
  if (origin !== 'birthub' && origin !== 'crm') {
    throw new Error(`source-of-truth: origem inválida: ${JSON.stringify(origin)} (esperado birthub|crm)`);
  }
  const { authority, source } = resolveAuthority(config, entityKind, field);
  const base = { authority, source, entityKind, field, origin };
  if (authority === 'bidirectional' || authority === origin) {
    return {
      ...base,
      action: 'propagate',
      reason:
        authority === 'bidirectional'
          ? `Entidade ${entityKind}, campo ${field}: os dois lados mandam; conflito é decidido pelo merge do N12.`
          : `Entidade ${entityKind}, campo ${field}: quem manda é ${authority === 'birthub' ? 'o Birthub' : 'o CRM'} e a mudança nasceu lá.`,
    };
  }
  if (authority === 'crm') {
    return {
      ...base,
      action: 'block-local-edit',
      reason: `Entidade ${entityKind}, campo ${field}: quem manda é o CRM; edição no Birthub não é enviada e o campo fica somente-leitura aqui.`,
    };
  }
  return {
    ...base,
    action: 'ignore-remote-change',
    reason: `Entidade ${entityKind}, campo ${field}: quem manda é o Birthub; mudança vinda do CRM não é importada e fica registrada como drift.`,
  };
}

/** Valor de campo já mapeado (mesmo contrato do N12): JSON-serializável. */
export type SyncFieldValue = string | number | boolean | null | SyncFieldValue[] | { [key: string]: SyncFieldValue };

export interface AuthorityRecordInput {
  tenantId: string;
  connectionId: string;
  entityKind: string;
  externalId: string;
  /** Campos semânticos do lado Birthub. */
  localFields: Record<string, SyncFieldValue>;
  /** Campos semânticos do lado CRM. */
  remoteFields: Record<string, SyncFieldValue>;
}

export interface AuthorityApplication {
  /**
   * Campos resultantes dos lados com autoridade definida. Campo bidirecional
   * divergente NÃO entra aqui: ele é do N12 (pendingBidirectional).
   */
  mergedFields: Record<string, SyncFieldValue>;
  /** Campos onde o lado que não manda divergiu do que manda (drift, sem valores). */
  driftFields: string[];
  /** Campos bidirecionais divergentes aguardando o merge de três vias (N12). */
  pendingBidirectionalFields: string[];
  /** Autoridade aplicada por campo, para a trilha (nomes, sem valores). */
  appliedAuthorities: Record<string, Authority>;
}

function canonical(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`);
  return `{${entries.join(',')}}`;
}

/**
 * Aplica a fonte-da-verdade a um registro inteiro: campo com dono definido
 * fica com o valor do dono; divergência do outro lado vira drift sinalizado;
 * campo bidirecional divergente é entregue ao N12, nunca decidido aqui.
 * Registro de outro tenant/conexão é erro (isolamento, §26).
 */
export function applyAuthorityToRecord(config: SourceOfTruthConfig, record: AuthorityRecordInput): AuthorityApplication {
  validateSourceOfTruthConfig(config);
  assertName(record?.entityKind, 'entityKind');
  assertName(record?.externalId, 'externalId');
  if (record.tenantId !== config.tenantId || record.connectionId !== config.connectionId) {
    throw new Error(
      `source-of-truth: registro de outro tenant/conexão ` +
        `(${record.tenantId}/${record.connectionId} ≠ ${config.tenantId}/${config.connectionId})`,
    );
  }

  const mergedFields: Record<string, SyncFieldValue> = {};
  const driftFields: string[] = [];
  const pendingBidirectionalFields: string[] = [];
  const appliedAuthorities: Record<string, Authority> = {};

  const fields = new Set([...Object.keys(record.localFields), ...Object.keys(record.remoteFields)]);
  for (const field of fields) {
    const { authority } = resolveAuthority(config, record.entityKind, field);
    appliedAuthorities[field] = authority;
    const local = record.localFields[field];
    const remote = record.remoteFields[field];
    const diverged = canonical(local) !== canonical(remote);

    if (authority === 'bidirectional') {
      if (!diverged) {
        if (local !== undefined) mergedFields[field] = local;
      } else {
        pendingBidirectionalFields.push(field);
      }
      continue;
    }
    const winner = authority === 'birthub' ? local : remote;
    if (winner !== undefined) mergedFields[field] = winner;
    if (diverged) driftFields.push(field);
  }

  return {
    mergedFields,
    driftFields: driftFields.sort(),
    pendingBidirectionalFields: pendingBidirectionalFields.sort(),
    appliedAuthorities,
  };
}

export interface AuthorityChange {
  entityKind: string;
  field?: string;
  from: Authority;
  to: Authority;
}

export interface AuthorityConfigDiff {
  changes: AuthorityChange[];
  /**
   * Trocar quem manda muda o destino das próximas sincronizações: exige
   * reconciliação/backfill guiado (N13) antes de valer, nunca troca silenciosa.
   */
  requiresReconciliation: boolean;
}

/** Compara duas configurações da MESMA conexão e lista o que mudou de dono. */
export function diffSourceOfTruthConfigs(
  before: SourceOfTruthConfig,
  after: SourceOfTruthConfig,
): AuthorityConfigDiff {
  validateSourceOfTruthConfig(before);
  validateSourceOfTruthConfig(after);
  if (before.tenantId !== after.tenantId || before.connectionId !== after.connectionId) {
    throw new Error('source-of-truth: diff só entre configurações do mesmo tenant/conexão');
  }

  const changes: AuthorityChange[] = [];
  const entities = new Set([
    ...Object.keys(before.entityAuthorities ?? {}),
    ...Object.keys(after.entityAuthorities ?? {}),
    ...Object.keys(before.fieldAuthorities ?? {}),
    ...Object.keys(after.fieldAuthorities ?? {}),
  ]);
  // Entidade sem regra própria segue o padrão: mudança de padrão aparece nela.
  const defaultChanged = (before.defaultAuthority ?? 'bidirectional') !== (after.defaultAuthority ?? 'bidirectional');
  if (defaultChanged) {
    changes.push({
      entityKind: '*',
      from: before.defaultAuthority ?? 'bidirectional',
      to: after.defaultAuthority ?? 'bidirectional',
    });
  }
  for (const entityKind of entities) {
    const fromEntity = resolveAuthority(before, entityKind).authority;
    const toEntity = resolveAuthority(after, entityKind).authority;
    if (fromEntity !== toEntity) changes.push({ entityKind, from: fromEntity, to: toEntity });

    const fieldNames = new Set([
      ...Object.keys(before.fieldAuthorities?.[entityKind] ?? {}),
      ...Object.keys(after.fieldAuthorities?.[entityKind] ?? {}),
    ]);
    for (const field of fieldNames) {
      const from = resolveAuthority(before, entityKind, field).authority;
      const to = resolveAuthority(after, entityKind, field).authority;
      if (from !== to) changes.push({ entityKind, field, from, to });
    }
  }

  changes.sort((a, b) => `${a.entityKind}.${a.field ?? ''}`.localeCompare(`${b.entityKind}.${b.field ?? ''}`));
  return { changes, requiresReconciliation: changes.length > 0 };
}

/** Resumo legível da configuração para a tela de conexão (pt-BR, sem valores). */
export function summarizeSourceOfTruth(config: SourceOfTruthConfig): string[] {
  validateSourceOfTruthConfig(config);
  const label = (a: Authority): string =>
    a === 'birthub' ? 'Birthub manda' : a === 'crm' ? 'CRM manda' : 'os dois mandam (conflito vai para revisão)';
  const lines: string[] = [`Padrão da conexão: ${label(config.defaultAuthority ?? 'bidirectional')}.`];
  for (const entityKind of Object.keys(config.entityAuthorities ?? {}).sort()) {
    lines.push(`Entidade ${entityKind}: ${label(config.entityAuthorities![entityKind])}.`);
  }
  for (const entityKind of Object.keys(config.fieldAuthorities ?? {}).sort()) {
    for (const field of Object.keys(config.fieldAuthorities![entityKind]).sort()) {
      lines.push(`Entidade ${entityKind}, campo ${field}: ${label(config.fieldAuthorities![entityKind][field])}.`);
    }
  }
  return lines;
}
