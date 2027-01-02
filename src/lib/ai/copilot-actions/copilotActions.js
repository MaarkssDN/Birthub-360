/**
 * N28 — Copiloto com ações executáveis: núcleo de política (74 Luca, Squad 70).
 *
 * O copiloto não só responde: propõe ações comerciais (criar tarefa, mover
 * deal, rascunhar/enviar mensagem). Este módulo é a decisão pura e auditável
 * sobre cada ação proposta — ele NÃO executa nada sozinho:
 *
 *  - Catálogo fechado: ação fora do catálogo é negada (fail-closed), nunca
 *    "interpretada" a partir de texto livre do modelo.
 *  - Risco por ação: interna reversível pode executar direto; ação externa
 *    (envio ao cliente) exige aprovação humana (integra N36); quem pediu
 *    não aprova a própria ação externa.
 *  - Isolamento de tenant (§26): alvo de outro tenant é negado antes de
 *    qualquer execução; permissão exigida por ação é conferida no plano.
 *  - Idempotência: chave determinística por tenant+ação+alvo+argumentos;
 *    reexecução da mesma ação não duplica efeito.
 *  - Conclusão só com evidência (análogo B-07): sem id/registro devolvido
 *    pelo executor, o resultado é FALHOU_SEM_EVIDENCIA — nunca "feito".
 *  - Auditoria sem PII (§27): trilha registra ação, alvo e decisão; corpo
 *    de mensagem entra só como tamanho, nunca como texto.
 *
 * A execução real é injetada (executor) e deve passar pelas tools existentes
 * (src/lib/ai/tools, 72 Ada), guardrails de saída (77 Gaia) e teto de custo
 * (78 Oz) na fiação — ver handoff. Conversão para TypeScript na integração.
 */

export const DECISION = Object.freeze({
  ALLOW: 'PERMITIR',
  REQUIRE_APPROVAL: 'EXIGE_APROVACAO',
  DENY: 'NEGAR',
});

export const OUTCOME = Object.freeze({
  EXECUTED: 'EXECUTADO_COM_EVIDENCIA',
  PENDING_APPROVAL: 'AGUARDANDO_APROVACAO',
  DENIED: 'NEGADO',
  DUPLICATE: 'DUPLICADO_SEM_REEXECUCAO',
  FAILED_NO_EVIDENCE: 'FALHOU_SEM_EVIDENCIA',
  FAILED: 'FALHOU',
});

/**
 * Catálogo fechado de ações do copiloto.
 * external=true → sai da plataforma (cliente vê) → aprovação humana obrigatória.
 * requiredArgs: campos mínimos; ausência nega o plano (nada é inventado).
 */
export const ACTION_CATALOG = Object.freeze({
  create_task: Object.freeze({
    label: 'Criar tarefa',
    external: false,
    reversible: true,
    permission: 'crm:tasks:write',
    requiredArgs: Object.freeze(['title']),
  }),
  add_deal_note: Object.freeze({
    label: 'Adicionar nota ao negócio',
    external: false,
    reversible: true,
    permission: 'crm:deals:write',
    requiredArgs: Object.freeze(['note']),
  }),
  move_deal_stage: Object.freeze({
    label: 'Mover negócio de etapa',
    external: false,
    reversible: true,
    permission: 'crm:deals:write',
    requiredArgs: Object.freeze(['toStageId']),
  }),
  create_draft_message: Object.freeze({
    label: 'Criar rascunho de mensagem',
    external: false,
    reversible: true,
    permission: 'crm:messages:draft',
    requiredArgs: Object.freeze(['channel', 'body']),
  }),
  send_message: Object.freeze({
    label: 'Enviar mensagem ao cliente',
    external: true,
    reversible: false,
    permission: 'crm:messages:send',
    requiredArgs: Object.freeze(['channel', 'body']),
  }),
});

/** Hash FNV-1a determinístico — chave de idempotência, não é segredo. */
function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
    .join(',')}}`;
}

const isBlank = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim());

/**
 * Planeja uma ação proposta pelo copiloto. Não executa.
 * @param {{action:string, targetId:string, targetTenantId:string, args?:object}} proposal
 * @param {{tenantId:string, actorId:string, permissions?:string[]}} ctx
 * @returns plano com decision, reasons (pt-BR), preview e idempotencyKey
 */
export function planAction(proposal, ctx) {
  const reasons = [];
  const action = proposal?.action;
  const spec = ACTION_CATALOG[action];

  if (!ctx?.tenantId || !ctx?.actorId) reasons.push('Contexto sem tenant ou ator.');
  if (!spec) reasons.push(`Ação fora do catálogo do copiloto: ${String(action)}.`);
  if (isBlank(proposal?.targetId)) reasons.push('Ação sem alvo identificado.');
  if (ctx?.tenantId && proposal?.targetTenantId && proposal.targetTenantId !== ctx.tenantId) {
    reasons.push('Alvo pertence a outro tenant.');
  }
  if (spec) {
    for (const field of spec.requiredArgs) {
      if (isBlank(proposal?.args?.[field])) reasons.push(`Argumento obrigatório ausente: ${field}.`);
    }
    if (!(ctx?.permissions ?? []).includes(spec.permission)) {
      reasons.push(`Ator sem permissão ${spec.permission}.`);
    }
  }

  const idempotencyKey = fnv1a(
    canonical({
      tenantId: ctx?.tenantId ?? null,
      action: action ?? null,
      targetId: proposal?.targetId ?? null,
      args: proposal?.args ?? {},
    }),
  );

  if (reasons.length > 0) {
    return freezePlan({ proposal, ctx, spec, decision: DECISION.DENY, reasons, idempotencyKey });
  }
  const decision = spec.external ? DECISION.REQUIRE_APPROVAL : DECISION.ALLOW;
  if (spec.external) reasons.push('Ação externa irreversível: exige aprovação humana (N36).');
  return freezePlan({ proposal, ctx, spec, decision, reasons, idempotencyKey });
}

function freezePlan({ proposal, ctx, spec, decision, reasons, idempotencyKey }) {
  return Object.freeze({
    action: proposal?.action ?? null,
    label: spec?.label ?? null,
    external: spec?.external ?? null,
    targetId: proposal?.targetId ?? null,
    tenantId: ctx?.tenantId ?? null,
    requestedBy: ctx?.actorId ?? null,
    args: Object.freeze({ ...(proposal?.args ?? {}) }),
    decision,
    reasons: Object.freeze([...reasons]),
    // Preview para a tela de aprovação: sem corpo de mensagem (PII mínima).
    preview: spec
      ? `${spec.label} · alvo ${proposal.targetId}${spec.external ? ' · envio externo' : ''}`
      : 'Ação não reconhecida',
    idempotencyKey,
  });
}

function auditEntry(plan, outcome, extra = {}) {
  return Object.freeze({
    action: plan.action,
    targetId: plan.targetId,
    tenantId: plan.tenantId,
    requestedBy: plan.requestedBy,
    decision: plan.decision,
    outcome,
    idempotencyKey: plan.idempotencyKey,
    // Corpo de mensagem nunca entra na trilha — só o tamanho.
    bodyLength: typeof plan.args.body === 'string' ? plan.args.body.length : null,
    ...extra,
  });
}

/**
 * Executa um plano permitido/aprovado via executor injetado.
 * @param {object} plan resultado de planAction
 * @param {{executor:(plan)=>Promise<{evidenceId:string}>,
 *          approval?:{approverId:string, expiresAt?:number},
 *          seenKeys?:Set<string>, now?:number}} deps
 * @returns {{outcome:string, evidenceId:string|null, audit:object}}
 */
export async function executeAction(plan, deps) {
  const { executor, approval, seenKeys, now = Date.now() } = deps ?? {};

  if (plan.decision === DECISION.DENY) {
    return { outcome: OUTCOME.DENIED, evidenceId: null, audit: auditEntry(plan, OUTCOME.DENIED) };
  }
  if (plan.decision === DECISION.REQUIRE_APPROVAL) {
    if (!approval?.approverId) {
      return {
        outcome: OUTCOME.PENDING_APPROVAL,
        evidenceId: null,
        audit: auditEntry(plan, OUTCOME.PENDING_APPROVAL),
      };
    }
    if (approval.approverId === plan.requestedBy) {
      return {
        outcome: OUTCOME.DENIED,
        evidenceId: null,
        audit: auditEntry(plan, OUTCOME.DENIED, { denyReason: 'autoaprovacao' }),
      };
    }
    if (approval.expiresAt !== undefined && approval.expiresAt < now) {
      return {
        outcome: OUTCOME.PENDING_APPROVAL,
        evidenceId: null,
        audit: auditEntry(plan, OUTCOME.PENDING_APPROVAL, { denyReason: 'aprovacao_expirada' }),
      };
    }
  }
  if (seenKeys?.has(plan.idempotencyKey)) {
    return { outcome: OUTCOME.DUPLICATE, evidenceId: null, audit: auditEntry(plan, OUTCOME.DUPLICATE) };
  }
  if (typeof executor !== 'function') {
    return { outcome: OUTCOME.FAILED, evidenceId: null, audit: auditEntry(plan, OUTCOME.FAILED, { denyReason: 'sem_executor' }) };
  }

  let result;
  try {
    result = await executor(plan);
  } catch {
    return { outcome: OUTCOME.FAILED, evidenceId: null, audit: auditEntry(plan, OUTCOME.FAILED) };
  }
  if (isBlank(result?.evidenceId)) {
    // Executor "disse que fez" sem prova: não é feito (análogo B-07).
    return {
      outcome: OUTCOME.FAILED_NO_EVIDENCE,
      evidenceId: null,
      audit: auditEntry(plan, OUTCOME.FAILED_NO_EVIDENCE),
    };
  }
  seenKeys?.add(plan.idempotencyKey);
  return {
    outcome: OUTCOME.EXECUTED,
    evidenceId: result.evidenceId,
    audit: auditEntry(plan, OUTCOME.EXECUTED, {
      evidenceId: result.evidenceId,
      approverId: approval?.approverId ?? null,
    }),
  };
}
