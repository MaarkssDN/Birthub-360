// N16 — Fonte-da-verdade configurável por entidade.
//
// O cliente decide quem manda: o Birthub ou o CRM externo, por entidade
// (lead/deal/contact/company) e, opcionalmente, por campo. Este módulo é o
// núcleo puro dessa decisão: dada a configuração do tenant/conexão e uma
// intenção de sincronização (entrada = CRM → Birthub; saída = Birthub → CRM),
// ele diz o que pode fluir e o que fica barrado, com motivo em pt-BR.
//
// Relação com o N12 (sync-conflicts): o N16 decide a DIREÇÃO permitida antes
// de qualquer conflito existir. Só quando a autoridade é `bidirectional` os
// dois lados podem editar — e aí quem resolve a divergência é o N12.
//
// Padrão seguro: sem configuração, o CRM externo manda (`crm`). É o mesmo
// padrão do write-back desligado (frente 07 §5.1): nada é escrito no CRM do
// cliente sem ele escolher explicitamente `birthub` ou `bidirectional`.
//
// Sem rede, sem banco, sem relógio, sem segredo: quem chama persiste a
// configuração (11/12/13), aplica o fluxo (52/53) e mostra a tela (Squad 30).

import type { CrmEntityKind } from '../types';

export type { CrmEntityKind };

/** Quem é a fonte da verdade de uma entidade/campo. */
export type Authority = 'birthub' | 'crm' | 'bidirectional';

export const AUTHORITIES: readonly Authority[] = ['birthub', 'crm', 'bidirectional'];

export const ENTITY_KINDS: readonly CrmEntityKind[] = ['lead', 'deal', 'contact', 'company'];

/** Autoridade quando nada foi configurado: o CRM externo manda. */
export const FALLBACK_AUTHORITY: Authority = 'crm';

export interface EntityAuthorityConfig {
  authority: Authority;
  /** Exceções por campo semântico (nome já mapeado, 54 Rita). Campo listado
   * aqui segue a própria autoridade, não a da entidade. */
  fields?: Record<string, Authority>;
}

export interface SourceOfTruthConfig {
  tenantId: string;
  connectionId: string;
  /** Vale para entidades sem configuração própria. Ausente = FALLBACK. */
  defaultAuthority?: Authority;
  entities?: Partial<Record<CrmEntityKind, Authority | EntityAuthorityConfig>>;
}

export type AuthoritySource = 'field' | 'entity' | 'default' | 'fallback';

export interface ResolvedAuthority {
  authority: Authority;
  source: AuthoritySource;
}

function entityConfig(
  config: SourceOfTruthConfig,
  entity: CrmEntityKind,
): EntityAuthorityConfig | undefined {
  const raw = config.entities?.[entity];
  if (raw === undefined) return undefined;
  return typeof raw === 'string' ? { authority: raw } : raw;
}

/** Resolve a autoridade efetiva de uma entidade (e campo, se informado).
 * Precedência: campo > entidade > padrão do tenant > fallback seguro. */
export function resolveAuthority(
  config: SourceOfTruthConfig,
  entity: CrmEntityKind,
  field?: string,
): ResolvedAuthority {
  const own = entityConfig(config, entity);
  if (field !== undefined && own?.fields?.[field] !== undefined) {
    return { authority: own.fields[field], source: 'field' };
  }
  if (own !== undefined) return { authority: own.authority, source: 'entity' };
  if (config.defaultAuthority !== undefined) {
    return { authority: config.defaultAuthority, source: 'default' };
  }
  return { authority: FALLBACK_AUTHORITY, source: 'fallback' };
}

export type SyncDirection = 'inbound' | 'outbound';

export interface SyncIntent {
  tenantId: string;
  connectionId: string;
  entity: CrmEntityKind;
  /** inbound = CRM externo → Birthub; outbound = Birthub → CRM externo. */
  direction: SyncDirection;
  /** Campos semânticos que a sincronização quer gravar. Ausente/vazio =
   * registro inteiro (decisão só pela autoridade da entidade). */
  changedFields?: readonly string[];
}

export interface SyncDecision {
  /** true se ao menos parte do fluxo pode seguir (ver allowedFields). */
  allowed: boolean;
  /** true se NADA foi barrado. */
  fullyAllowed: boolean;
  entity: CrmEntityKind;
  direction: SyncDirection;
  authority: Authority;
  authoritySource: AuthoritySource;
  /** Campos liberados nesta direção (vazio quando registro inteiro liberado
   * sem lista de campos — ver fullyAllowed). */
  allowedFields: string[];
  /** Campos barrados pela fonte-da-verdade, com a autoridade de cada um. */
  blockedFields: { field: string; authority: Authority }[];
  /** Motivo legível para tela/log, em pt-BR, sem dado pessoal. */
  reason: string;
  /** Quando bidirectional, divergência dos dois lados vai para o N12. */
  conflictsGoTo: 'sync-conflicts' | null;
}

function directionAllowed(authority: Authority, direction: SyncDirection): boolean {
  if (authority === 'bidirectional') return true;
  // crm manda: só entra (CRM → Birthub). birthub manda: só sai.
  return authority === 'crm' ? direction === 'inbound' : direction === 'outbound';
}

const AUTHORITY_LABEL: Record<Authority, string> = {
  birthub: 'o Birthub é a fonte da verdade',
  crm: 'o CRM externo é a fonte da verdade',
  bidirectional: 'os dois lados podem editar (bidirecional)',
};

/**
 * Decide se uma sincronização pode fluir na direção pedida.
 * Registro de outro tenant/conexão é erro (isolamento), nunca decisão.
 */
export function decideSync(config: SourceOfTruthConfig, intent: SyncIntent): SyncDecision {
  if (intent.tenantId !== config.tenantId || intent.connectionId !== config.connectionId) {
    throw new Error('source-of-truth: intenção de outro tenant/conexão (isolamento)');
  }
  if (!ENTITY_KINDS.includes(intent.entity)) {
    throw new Error(`source-of-truth: entidade desconhecida "${String(intent.entity)}"`);
  }

  const resolved = resolveAuthority(config, intent.entity);
  const fields = [...new Set(intent.changedFields ?? [])].filter((f) => f.trim() !== '');

  const allowedFields: string[] = [];
  const blockedFields: { field: string; authority: Authority }[] = [];
  for (const field of fields) {
    const fieldAuthority = resolveAuthority(config, intent.entity, field).authority;
    if (directionAllowed(fieldAuthority, intent.direction)) allowedFields.push(field);
    else blockedFields.push({ field, authority: fieldAuthority });
  }

  const wholeRecord = fields.length === 0;
  const entityAllowed = directionAllowed(resolved.authority, intent.direction);
  const allowed = wholeRecord ? entityAllowed : allowedFields.length > 0;
  const fullyAllowed = wholeRecord ? entityAllowed : blockedFields.length === 0;

  const directionLabel =
    intent.direction === 'inbound' ? 'CRM externo → Birthub' : 'Birthub → CRM externo';
  let reason: string;
  if (fullyAllowed) {
    reason = `${directionLabel} liberado: ${AUTHORITY_LABEL[resolved.authority]} para ${intent.entity}.`;
  } else if (allowed) {
    reason =
      `${directionLabel} parcial para ${intent.entity}: ` +
      `${blockedFields.length} campo(s) barrado(s) pela fonte-da-verdade ` +
      `(${blockedFields.map((b) => b.field).join(', ')}).`;
  } else {
    reason =
      `${directionLabel} barrado para ${intent.entity}: ` +
      `${AUTHORITY_LABEL[resolved.authority]}. Nada foi gravado no lado que não manda.`;
  }

  return {
    allowed,
    fullyAllowed,
    entity: intent.entity,
    direction: intent.direction,
    authority: resolved.authority,
    authoritySource: resolved.source,
    allowedFields,
    blockedFields,
    reason,
    conflictsGoTo: resolved.authority === 'bidirectional' ? 'sync-conflicts' : null,
  };
}

export interface ConfigIssue {
  level: 'error' | 'warning';
  code: string;
  message: string;
}

/** Valida a configuração antes de salvar (tela de onboarding / de-para).
 * Erro = não salvar. Aviso = salvar, mas mostrar ao cliente. */
export function validateSourceOfTruthConfig(config: SourceOfTruthConfig): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  if (!config.tenantId?.trim()) {
    issues.push({ level: 'error', code: 'tenant-vazio', message: 'tenantId é obrigatório.' });
  }
  if (!config.connectionId?.trim()) {
    issues.push({
      level: 'error',
      code: 'conexao-vazia',
      message: 'connectionId é obrigatório.',
    });
  }
  if (
    config.defaultAuthority !== undefined &&
    !AUTHORITIES.includes(config.defaultAuthority)
  ) {
    issues.push({
      level: 'error',
      code: 'autoridade-invalida',
      message: `Autoridade padrão inválida: "${String(config.defaultAuthority)}".`,
    });
  }
  for (const [entity, raw] of Object.entries(config.entities ?? {})) {
    if (!ENTITY_KINDS.includes(entity as CrmEntityKind)) {
      issues.push({
        level: 'error',
        code: 'entidade-desconhecida',
        message: `Entidade desconhecida: "${entity}".`,
      });
      continue;
    }
    const own = typeof raw === 'string' ? { authority: raw } : raw;
    if (!AUTHORITIES.includes(own.authority)) {
      issues.push({
        level: 'error',
        code: 'autoridade-invalida',
        message: `Autoridade inválida para ${entity}: "${String(own.authority)}".`,
      });
    }
    for (const [field, authority] of Object.entries(own.fields ?? {})) {
      if (field.trim() === '') {
        issues.push({
          level: 'error',
          code: 'campo-vazio',
          message: `Nome de campo vazio na configuração de ${entity}.`,
        });
      }
      if (!AUTHORITIES.includes(authority)) {
        issues.push({
          level: 'error',
          code: 'autoridade-invalida',
          message: `Autoridade inválida para ${entity}.${field}: "${String(authority)}".`,
        });
      } else if (authority === own.authority) {
        issues.push({
          level: 'warning',
          code: 'excecao-redundante',
          message: `${entity}.${field} repete a autoridade da entidade; a exceção pode ser removida.`,
        });
      }
    }
    if (own.authority === 'bidirectional') {
      issues.push({
        level: 'warning',
        code: 'bidirecional-conflitos',
        message:
          `${entity} bidirecional: edições dos dois lados podem divergir e ` +
          'vão para a fila de conflitos (N12) quando não houver regra automática.',
      });
    }
  }
  return issues;
}

/** Resumo em pt-BR da configuração efetiva, para tela de revisão do cliente. */
export function describeSourceOfTruth(config: SourceOfTruthConfig): string[] {
  return ENTITY_KINDS.map((entity) => {
    const { authority, source } = resolveAuthority(config, entity);
    const origin =
      source === 'entity'
        ? 'configurado nesta entidade'
        : source === 'default'
          ? 'padrão do cliente'
          : 'padrão seguro (nada configurado)';
    const exceptions = Object.entries(entityConfig(config, entity)?.fields ?? {})
      .map(([field, a]) => `${field}: ${a}`)
      .join('; ');
    return (
      `${entity}: ${AUTHORITY_LABEL[authority]} (${origin})` +
      (exceptions ? ` — exceções: ${exceptions}` : '')
    );
  });
}
