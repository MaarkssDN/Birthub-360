/**
 * N18 — Cadências multicanal com parada inteligente (44 Lola, Squad 40).
 *
 * Núcleo puro e sem dependências: decide, a partir de um evento de qualquer
 * canal, se uma inscrição (enrollment) em cadência continua, pausa ou para.
 * Não envia mensagem, não acessa banco e não guarda PII — só IDs opacos,
 * canal, tipo de evento e timestamps. A integração (persistência, fila de
 * envio, webhooks de cada canal) consome estas decisões via handoff.
 *
 * Regras:
 * - reply / meeting_booked  -> PAUSED (humano assume; retomável manualmente)
 * - opt_out                 -> STOPPED permanente (nunca retomável; LGPD/canal)
 * - bounce_hard / invalid   -> STOPPED (endereço morto)
 * - deal_won / deal_lost    -> STOPPED (objetivo encerrado)
 * - manual_stop             -> STOPPED
 * - bounce_soft / opened / clicked / delivered -> sem mudança (sinal fraco)
 * - Evento de outro tenant ou de outra inscrição é ignorado (tenancy §26).
 * - Idempotente: evento repetido (mesmo eventId) não reaplica nem duplica trilha.
 * - STOPPED é terminal: nenhum evento posterior reabre a inscrição.
 */

export const CHANNELS = Object.freeze(["email", "whatsapp", "voice", "sms", "linkedin", "manual"]);

const PAUSE_EVENTS = new Set(["reply", "meeting_booked"]);
const STOP_EVENTS = new Set([
  "opt_out",
  "bounce_hard",
  "invalid_contact",
  "deal_won",
  "deal_lost",
  "manual_stop",
]);
const NEUTRAL_EVENTS = new Set(["delivered", "opened", "clicked", "bounce_soft"]);

export const KNOWN_EVENTS = Object.freeze([
  ...PAUSE_EVENTS,
  ...STOP_EVENTS,
  ...NEUTRAL_EVENTS,
]);

function assertNonEmptyString(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${field} deve ser string não vazia`);
  }
}

/**
 * Cria uma inscrição ativa. `steps` = [{ id, channel, delayHours }] em ordem.
 */
export function createEnrollment({ id, tenantId, contactId, cadenceId, steps, enrolledAt }) {
  assertNonEmptyString(id, "id");
  assertNonEmptyString(tenantId, "tenantId");
  assertNonEmptyString(contactId, "contactId");
  assertNonEmptyString(cadenceId, "cadenceId");
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new TypeError("steps deve ser lista não vazia");
  }
  for (const step of steps) {
    assertNonEmptyString(step?.id, "step.id");
    if (!CHANNELS.includes(step.channel)) {
      throw new TypeError(`canal desconhecido: ${String(step.channel)}`);
    }
    if (!Number.isFinite(step.delayHours) || step.delayHours < 0) {
      throw new TypeError("step.delayHours deve ser número >= 0");
    }
  }
  const start = enrolledAt ? new Date(enrolledAt) : new Date();
  if (Number.isNaN(start.getTime())) throw new TypeError("enrolledAt inválido");
  return Object.freeze({
    id,
    tenantId,
    contactId,
    cadenceId,
    steps: Object.freeze(steps.map((s) => Object.freeze({ ...s }))),
    status: "ACTIVE", // ACTIVE | PAUSED | STOPPED | COMPLETED
    currentStepIndex: 0,
    enrolledAt: start.toISOString(),
    stopReason: null,
    pauseReason: null,
    processedEventIds: Object.freeze([]),
    audit: Object.freeze([]),
  });
}

function withAudit(enrollment, entry, patch) {
  return Object.freeze({
    ...enrollment,
    ...patch,
    processedEventIds: Object.freeze([...enrollment.processedEventIds, entry.eventId]),
    audit: Object.freeze([...enrollment.audit, Object.freeze(entry)]),
  });
}

/**
 * Aplica um evento de canal. Retorna { enrollment, decision } onde decision é
 * "PAUSED" | "STOPPED" | "UNCHANGED" | "IGNORED" (+ reason legível em pt-BR).
 * Nunca muta a inscrição de entrada.
 */
export function applyChannelEvent(enrollment, event) {
  assertNonEmptyString(event?.eventId, "event.eventId");
  assertNonEmptyString(event?.type, "event.type");
  const at = event.at ? new Date(event.at) : new Date();
  if (Number.isNaN(at.getTime())) throw new TypeError("event.at inválido");
  const base = {
    eventId: event.eventId,
    type: event.type,
    channel: event.channel ?? null,
    at: at.toISOString(),
  };

  if (event.tenantId !== enrollment.tenantId || event.enrollmentId !== enrollment.id) {
    return { enrollment, decision: "IGNORED", reason: "evento de outro tenant/inscrição" };
  }
  if (enrollment.processedEventIds.includes(event.eventId)) {
    return { enrollment, decision: "IGNORED", reason: "evento duplicado (idempotência)" };
  }
  if (!KNOWN_EVENTS.includes(event.type)) {
    return {
      enrollment: withAudit(enrollment, { ...base, decision: "IGNORED" }, {}),
      decision: "IGNORED",
      reason: `tipo de evento desconhecido: ${event.type}`,
    };
  }
  if (enrollment.status === "STOPPED" || enrollment.status === "COMPLETED") {
    return {
      enrollment: withAudit(enrollment, { ...base, decision: "UNCHANGED" }, {}),
      decision: "UNCHANGED",
      reason: `inscrição já ${enrollment.status === "STOPPED" ? "parada" : "concluída"} (terminal)`,
    };
  }
  if (STOP_EVENTS.has(event.type)) {
    return {
      enrollment: withAudit(
        enrollment,
        { ...base, decision: "STOPPED" },
        { status: "STOPPED", stopReason: event.type, pauseReason: null },
      ),
      decision: "STOPPED",
      reason: `parada definitiva: ${event.type}`,
    };
  }
  if (PAUSE_EVENTS.has(event.type)) {
    if (enrollment.status === "PAUSED") {
      return {
        enrollment: withAudit(enrollment, { ...base, decision: "UNCHANGED" }, {}),
        decision: "UNCHANGED",
        reason: "já pausada aguardando humano",
      };
    }
    return {
      enrollment: withAudit(
        enrollment,
        { ...base, decision: "PAUSED" },
        { status: "PAUSED", pauseReason: event.type },
      ),
      decision: "PAUSED",
      reason: `pausada: ${event.type} em ${base.channel ?? "canal não informado"}`,
    };
  }
  return {
    enrollment: withAudit(enrollment, { ...base, decision: "UNCHANGED" }, {}),
    decision: "UNCHANGED",
    reason: "sinal fraco, cadência continua",
  };
}

/**
 * Retomada manual após pausa (ex.: humano tratou a resposta e devolve à
 * cadência). STOPPED nunca retoma — opt-out/bounce/deal encerrado são finais;
 * nova abordagem exige nova inscrição e base legal/consentimento próprios.
 */
export function resumeEnrollment(enrollment, { actorId, at } = {}) {
  assertNonEmptyString(actorId, "actorId");
  if (enrollment.status !== "PAUSED") {
    return {
      enrollment,
      decision: "IGNORED",
      reason: `só inscrição PAUSED retoma (atual: ${enrollment.status})`,
    };
  }
  const when = at ? new Date(at) : new Date();
  if (Number.isNaN(when.getTime())) throw new TypeError("at inválido");
  const entry = {
    eventId: `resume:${actorId}:${when.toISOString()}`,
    type: "manual_resume",
    channel: "manual",
    at: when.toISOString(),
    decision: "RESUMED",
  };
  return {
    enrollment: withAudit(enrollment, entry, { status: "ACTIVE", pauseReason: null }),
    decision: "RESUMED",
    reason: "retomada manual após pausa",
  };
}

/**
 * Próximo passo devido, ou null se pausada/parada/concluída/ainda no delay.
 * É a trava que o worker de envio deve consultar antes de qualquer disparo:
 * sem passo devido, nada sai — em nenhum canal.
 */
export function nextDueStep(enrollment, now = new Date()) {
  if (enrollment.status !== "ACTIVE") return null;
  const step = enrollment.steps[enrollment.currentStepIndex];
  if (!step) return null;
  const dueAt = new Date(
    new Date(enrollment.enrolledAt).getTime() + step.delayHours * 3_600_000,
  );
  if (now.getTime() < dueAt.getTime()) return null;
  return Object.freeze({ ...step, dueAt: dueAt.toISOString() });
}

/** Avança após envio confirmado do passo atual; último passo conclui. */
export function markStepSent(enrollment, stepId) {
  const step = enrollment.steps[enrollment.currentStepIndex];
  if (enrollment.status !== "ACTIVE" || !step || step.id !== stepId) {
    return { enrollment, decision: "IGNORED", reason: "passo não é o atual/ativo" };
  }
  const nextIndex = enrollment.currentStepIndex + 1;
  const completed = nextIndex >= enrollment.steps.length;
  return {
    enrollment: Object.freeze({
      ...enrollment,
      currentStepIndex: nextIndex,
      status: completed ? "COMPLETED" : "ACTIVE",
    }),
    decision: completed ? "COMPLETED" : "ADVANCED",
    reason: completed ? "último passo enviado" : "avançou para o próximo passo",
  };
}
