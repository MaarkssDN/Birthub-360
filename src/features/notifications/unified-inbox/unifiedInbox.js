/**
 * N43 — Inbox unificado com SLA (66 Kiko, Squad 60).
 *
 * Núcleo puro e sem dependências: converge eventos de WhatsApp, e-mail e voz
 * numa única thread por contato, com fila priorizada por SLA de primeira
 * resposta e roteamento por capacidade/canal. Não envia mensagem, não acessa
 * banco e NÃO guarda corpo de mensagem (PII) — só IDs opacos, canal, direção
 * e timestamps. Persistência, conectores de canal e tela consomem este núcleo
 * via handoff de integração.
 *
 * Regras:
 * - Thread única por contato (tenant + contactId), canais mesclados e
 *   mensagens ordenadas por occurredAt, sem duplicata (eventId idempotente).
 * - SLA de primeira resposta: relógio abre no primeiro inbound sem resposta;
 *   inbound repetido NÃO reinicia o prazo (vale o deadline mais cedo).
 *   Outbound do agente fecha o ciclo e registra o tempo de resposta;
 *   novo inbound depois abre um novo ciclo.
 * - Status do SLA: ok -> at_risk (>= atRiskRatio do prazo) -> breached.
 * - Fila: breached primeiro, depois at_risk, depois ok; desempate pelo
 *   deadline mais cedo. Roteamento: agente elegível (capacidade livre e
 *   competência no canal) com menor carga relativa; contato em opt-out
 *   nunca é roteado (conformidade de canal, 69 Eli).
 * - Evento de outro tenant é ignorado sem trilha (tenancy §26).
 * - Inbound fora de ordem (anterior ao último outbound) entra no histórico
 *   ordenado, mas não reabre espera já respondida.
 * - Canal/direção desconhecidos lançam erro visível (§30), nunca são
 *   descartados em silêncio.
 */

export const CHANNELS = Object.freeze(["whatsapp", "email", "voice"]);
export const DIRECTIONS = Object.freeze(["inbound", "outbound"]);

/** SLA padrão de primeira resposta, em minutos, por canal. */
export const DEFAULT_SLA_MINUTES = Object.freeze({
  whatsapp: 15,
  voice: 30, // retorno de ligação perdida / recado
  email: 240,
});

const MINUTE_MS = 60_000;

function assertNonEmptyString(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${field} deve ser string não vazia`);
  }
}

function toMs(value, field) {
  const ms = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new TypeError(`${field} deve ser timestamp válido (ms ou ISO)`);
  }
  return ms;
}

function clone(inbox) {
  return {
    ...inbox,
    slaMinutes: { ...inbox.slaMinutes },
    threads: Object.fromEntries(
      Object.entries(inbox.threads).map(([id, t]) => [
        id,
        {
          ...t,
          channels: [...t.channels],
          messages: t.messages.map((m) => ({ ...m })),
          cycles: t.cycles.map((c) => ({ ...c })),
        },
      ]),
    ),
    seenEventIds: [...inbox.seenEventIds],
    audit: inbox.audit.map((a) => ({ ...a })),
  };
}

export function createInbox({ tenantId, slaMinutes = {}, atRiskRatio = 0.75 } = {}) {
  assertNonEmptyString(tenantId, "tenantId");
  if (!(atRiskRatio > 0 && atRiskRatio < 1)) {
    throw new TypeError("atRiskRatio deve estar entre 0 e 1 (exclusivo)");
  }
  const merged = { ...DEFAULT_SLA_MINUTES };
  for (const [channel, minutes] of Object.entries(slaMinutes)) {
    if (!CHANNELS.includes(channel)) {
      throw new TypeError(`canal desconhecido em slaMinutes: ${channel}`);
    }
    if (!Number.isFinite(minutes) || minutes <= 0) {
      throw new TypeError(`slaMinutes.${channel} deve ser número positivo`);
    }
    merged[channel] = minutes;
  }
  return {
    tenantId,
    slaMinutes: merged,
    atRiskRatio,
    threads: {},
    seenEventIds: [],
    audit: [],
  };
}

function newThread(contactId) {
  return {
    contactId,
    channels: [],
    messages: [],
    unread: 0,
    status: "open", // open | waiting_customer | resolved
    waitingSince: null,
    slaDeadline: null,
    slaChannel: null,
    lastOutboundAt: null,
    lastActivityAt: null,
    assigneeId: null,
    optedOut: false,
    cycles: [],
  };
}

/**
 * Ingere um evento de canal. `event.body` é deliberadamente ignorado:
 * o núcleo nunca armazena conteúdo (LGPD/minimização).
 */
export function ingestEvent(inbox, event) {
  assertNonEmptyString(event?.eventId, "event.eventId");
  assertNonEmptyString(event?.contactId, "event.contactId");
  if (!CHANNELS.includes(event.channel)) {
    throw new TypeError(`canal desconhecido: ${event.channel}`);
  }
  if (!DIRECTIONS.includes(event.direction)) {
    throw new TypeError(`direção desconhecida: ${event.direction}`);
  }
  const occurredAt = toMs(event.occurredAt, "event.occurredAt");

  // Tenancy: evento de outro tenant não entra nem deixa trilha.
  if (event.tenantId !== inbox.tenantId) return inbox;
  // Idempotência: mesmo eventId não reaplica.
  if (inbox.seenEventIds.includes(event.eventId)) return inbox;

  const next = clone(inbox);
  next.seenEventIds.push(event.eventId);
  const thread = next.threads[event.contactId] ?? newThread(event.contactId);
  next.threads[event.contactId] = thread;

  if (!thread.channels.includes(event.channel)) thread.channels.push(event.channel);
  thread.messages.push({
    eventId: event.eventId,
    channel: event.channel,
    direction: event.direction,
    occurredAt,
  });
  thread.messages.sort((a, b) => a.occurredAt - b.occurredAt);
  thread.lastActivityAt = Math.max(thread.lastActivityAt ?? occurredAt, occurredAt);
  if (event.optedOut === true) thread.optedOut = true;

  if (event.direction === "inbound") {
    thread.unread += 1;
    const alreadyAnswered =
      thread.lastOutboundAt !== null && occurredAt <= thread.lastOutboundAt;
    if (!alreadyAnswered && thread.status !== "resolved") {
      const deadline = occurredAt + next.slaMinutes[event.channel] * MINUTE_MS;
      if (thread.waitingSince === null) {
        thread.waitingSince = occurredAt;
        thread.slaDeadline = deadline;
        thread.slaChannel = event.channel;
        thread.status = "open";
      } else if (deadline < thread.slaDeadline) {
        // Canal mais urgente encurta o prazo; nunca alonga nem reinicia.
        thread.slaDeadline = deadline;
        thread.slaChannel = event.channel;
      }
    }
  } else {
    // Outbound do agente fecha o ciclo de espera, se houver.
    if (thread.waitingSince !== null && occurredAt >= thread.waitingSince) {
      thread.cycles.push({
        waitingSince: thread.waitingSince,
        respondedAt: occurredAt,
        responseMs: occurredAt - thread.waitingSince,
        breached: occurredAt > thread.slaDeadline,
        channel: thread.slaChannel,
      });
      thread.waitingSince = null;
      thread.slaDeadline = null;
      thread.slaChannel = null;
    }
    thread.lastOutboundAt = Math.max(thread.lastOutboundAt ?? occurredAt, occurredAt);
    if (thread.status !== "resolved") thread.status = "waiting_customer";
    if (event.agentId) thread.assigneeId = event.agentId;
    thread.unread = 0;
  }

  next.audit.push({
    type: `ingest_${event.direction}`,
    contactId: event.contactId,
    channel: event.channel,
    at: occurredAt,
  });
  return next;
}

export function slaStatus(inbox, thread, now) {
  if (thread.waitingSince === null) return "none";
  const at = toMs(now, "now");
  if (at > thread.slaDeadline) return "breached";
  const total = thread.slaDeadline - thread.waitingSince;
  const elapsed = at - thread.waitingSince;
  return elapsed >= total * inbox.atRiskRatio ? "at_risk" : "ok";
}

const SLA_RANK = { breached: 0, at_risk: 1, ok: 2, none: 3 };

/** Fila de atendimento: quem espera resposta, na ordem de urgência do SLA. */
export function queue(inbox, now) {
  const at = toMs(now, "now");
  return Object.values(inbox.threads)
    .filter((t) => t.waitingSince !== null && t.status !== "resolved")
    .map((t) => ({
      contactId: t.contactId,
      channels: [...t.channels],
      slaChannel: t.slaChannel,
      status: slaStatus(inbox, t, at),
      waitingMs: at - t.waitingSince,
      remainingMs: t.slaDeadline - at,
      deadline: t.slaDeadline,
      unread: t.unread,
      assigneeId: t.assigneeId,
      optedOut: t.optedOut,
    }))
    .sort(
      (a, b) =>
        SLA_RANK[a.status] - SLA_RANK[b.status] ||
        a.deadline - b.deadline ||
        a.contactId.localeCompare(b.contactId),
    );
}

/**
 * Roteia a thread mais urgente sem dono para o agente elegível menos
 * carregado. agents: [{ id, capacity, channels? }] — carga atual é derivada
 * das threads já atribuídas em espera. Opt-out nunca é roteado.
 * Retorna { inbox, assignment } com assignment null se nada roteável.
 */
export function assignNext(inbox, agents, now) {
  if (!Array.isArray(agents)) throw new TypeError("agents deve ser lista");
  const waiting = queue(inbox, now).filter((q) => !q.assigneeId && !q.optedOut);
  if (waiting.length === 0) return { inbox, assignment: null };

  const load = new Map(agents.map((a) => [a.id, 0]));
  for (const t of Object.values(inbox.threads)) {
    if (t.assigneeId && t.waitingSince !== null && load.has(t.assigneeId)) {
      load.set(t.assigneeId, load.get(t.assigneeId) + 1);
    }
  }

  for (const item of waiting) {
    const eligible = agents
      .filter((a) => {
        assertNonEmptyString(a?.id, "agent.id");
        if (!Number.isFinite(a.capacity) || a.capacity <= 0) return false;
        if (load.get(a.id) >= a.capacity) return false;
        return !a.channels || a.channels.includes(item.slaChannel);
      })
      .sort(
        (a, b) =>
          load.get(a.id) / a.capacity - load.get(b.id) / b.capacity ||
          a.id.localeCompare(b.id),
      );
    if (eligible.length === 0) continue;
    const agent = eligible[0];
    const next = clone(inbox);
    next.threads[item.contactId].assigneeId = agent.id;
    next.audit.push({
      type: "assigned",
      contactId: item.contactId,
      channel: item.slaChannel,
      agentId: agent.id,
      at: toMs(now, "now"),
    });
    return {
      inbox: next,
      assignment: { contactId: item.contactId, agentId: agent.id, status: item.status },
    };
  }
  return { inbox, assignment: null };
}

export function markRead(inbox, contactId) {
  if (!inbox.threads[contactId]) return inbox;
  const next = clone(inbox);
  next.threads[contactId].unread = 0;
  return next;
}

/** Resolve a thread; resolver em espera fecha o ciclo como sem resposta. */
export function resolveThread(inbox, contactId, now) {
  if (!inbox.threads[contactId]) return inbox;
  const at = toMs(now, "now");
  const next = clone(inbox);
  const thread = next.threads[contactId];
  if (thread.waitingSince !== null) {
    thread.cycles.push({
      waitingSince: thread.waitingSince,
      respondedAt: null,
      responseMs: null,
      breached: at > thread.slaDeadline,
      channel: thread.slaChannel,
    });
    thread.waitingSince = null;
    thread.slaDeadline = null;
    thread.slaChannel = null;
  }
  thread.status = "resolved";
  thread.unread = 0;
  next.audit.push({ type: "resolved", contactId, channel: null, at });
  return next;
}

export function metrics(inbox, now) {
  const items = queue(inbox, now);
  const responses = Object.values(inbox.threads)
    .flatMap((t) => t.cycles)
    .filter((c) => c.responseMs !== null);
  return {
    waiting: items.length,
    breached: items.filter((i) => i.status === "breached").length,
    atRisk: items.filter((i) => i.status === "at_risk").length,
    unreadTotal: Object.values(inbox.threads).reduce((s, t) => s + t.unread, 0),
    avgFirstResponseMs:
      responses.length === 0
        ? null
        : Math.round(responses.reduce((s, c) => s + c.responseMs, 0) / responses.length),
    breachedCycles: Object.values(inbox.threads)
      .flatMap((t) => t.cycles)
      .filter((c) => c.breached).length,
  };
}
