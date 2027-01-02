import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createInbox,
  ingestEvent,
  queue,
  assignNext,
  markRead,
  resolveThread,
  metrics,
  slaStatus,
} from "./unifiedInbox.js";

const T0 = Date.parse("2027-01-02T12:00:00Z");
const MIN = 60_000;
const ev = (over = {}) => ({
  eventId: "e1",
  tenantId: "t1",
  contactId: "c1",
  channel: "whatsapp",
  direction: "inbound",
  occurredAt: T0,
  ...over,
});
const inbox = () => createInbox({ tenantId: "t1" });

test("thread única mescla whatsapp, e-mail e voz do mesmo contato", () => {
  let box = inbox();
  box = ingestEvent(box, ev());
  box = ingestEvent(box, ev({ eventId: "e2", channel: "email", occurredAt: T0 + MIN }));
  box = ingestEvent(box, ev({ eventId: "e3", channel: "voice", occurredAt: T0 + 2 * MIN }));
  const thread = box.threads.c1;
  assert.deepEqual(thread.channels, ["whatsapp", "email", "voice"]);
  assert.equal(thread.messages.length, 3);
  assert.equal(thread.unread, 3);
});

test("SLA abre no primeiro inbound e repetido não reinicia o prazo", () => {
  let box = ingestEvent(inbox(), ev());
  box = ingestEvent(box, ev({ eventId: "e2", occurredAt: T0 + 10 * MIN }));
  assert.equal(box.threads.c1.waitingSince, T0);
  assert.equal(box.threads.c1.slaDeadline, T0 + 15 * MIN); // whatsapp padrão
});

test("canal mais urgente encurta o deadline, nunca alonga", () => {
  let box = ingestEvent(inbox(), ev({ channel: "email" })); // 240 min
  box = ingestEvent(box, ev({ eventId: "e2", channel: "whatsapp", occurredAt: T0 + 5 * MIN }));
  assert.equal(box.threads.c1.slaDeadline, T0 + 20 * MIN);
  assert.equal(box.threads.c1.slaChannel, "whatsapp");
});

test("status ok -> at_risk -> breached conforme o relógio", () => {
  const box = ingestEvent(inbox(), ev());
  const thread = box.threads.c1;
  assert.equal(slaStatus(box, thread, T0 + 5 * MIN), "ok");
  assert.equal(slaStatus(box, thread, T0 + 12 * MIN), "at_risk"); // >=75% de 15
  assert.equal(slaStatus(box, thread, T0 + 16 * MIN), "breached");
});

test("outbound fecha o ciclo, registra resposta e novo inbound reabre", () => {
  let box = ingestEvent(inbox(), ev());
  box = ingestEvent(
    box,
    ev({ eventId: "e2", direction: "outbound", agentId: "a1", occurredAt: T0 + 20 * MIN }),
  );
  let thread = box.threads.c1;
  assert.equal(thread.waitingSince, null);
  assert.equal(thread.status, "waiting_customer");
  assert.equal(thread.assigneeId, "a1");
  assert.deepEqual(thread.cycles[0].responseMs, 20 * MIN);
  assert.equal(thread.cycles[0].breached, true); // respondeu após 15 min
  box = ingestEvent(box, ev({ eventId: "e3", occurredAt: T0 + 60 * MIN }));
  thread = box.threads.c1;
  assert.equal(thread.waitingSince, T0 + 60 * MIN);
  assert.equal(thread.slaDeadline, T0 + 75 * MIN);
});

test("fila prioriza breached, depois at_risk, depois ok (deadline)", () => {
  let box = inbox();
  box = ingestEvent(box, ev({ eventId: "a", contactId: "ok1", channel: "email" }));
  box = ingestEvent(box, ev({ eventId: "b", contactId: "risk1", occurredAt: T0 - 12 * MIN }));
  box = ingestEvent(box, ev({ eventId: "c", contactId: "late1", occurredAt: T0 - 30 * MIN }));
  const q = queue(box, T0);
  assert.deepEqual(q.map((i) => i.contactId), ["late1", "risk1", "ok1"]);
  assert.deepEqual(q.map((i) => i.status), ["breached", "at_risk", "ok"]);
});

test("roteamento escolhe menor carga, respeita capacidade e canal", () => {
  let box = inbox();
  box = ingestEvent(box, ev({ eventId: "a", contactId: "c1" }));
  box = ingestEvent(box, ev({ eventId: "b", contactId: "c2", channel: "email" }));
  const agents = [
    { id: "a1", capacity: 1, channels: ["whatsapp"] },
    { id: "a2", capacity: 2 },
  ];
  const first = assignNext(box, agents, T0 + MIN);
  assert.equal(first.assignment.contactId, "c1"); // deadline mais cedo
  assert.equal(first.assignment.agentId, "a1"); // empate de carga -> menor id
  const second = assignNext(first.inbox, agents, T0 + MIN);
  assert.equal(second.assignment.contactId, "c2");
  assert.equal(second.assignment.agentId, "a2"); // a1 sem competência e-mail/cheio
  const third = assignNext(second.inbox, agents, T0 + MIN);
  assert.equal(third.assignment, null);
});

test("opt-out nunca é roteado", () => {
  const box = ingestEvent(inbox(), ev({ optedOut: true }));
  const { assignment } = assignNext(box, [{ id: "a1", capacity: 5 }], T0 + MIN);
  assert.equal(assignment, null);
  assert.equal(queue(box, T0)[0].optedOut, true);
});

test("tenancy: evento de outro tenant é ignorado sem trilha", () => {
  const box = ingestEvent(inbox(), ev({ tenantId: "outro" }));
  assert.deepEqual(Object.keys(box.threads), []);
  assert.equal(box.audit.length, 0);
});

test("idempotência: mesmo eventId não duplica mensagem nem unread", () => {
  let box = ingestEvent(inbox(), ev());
  box = ingestEvent(box, ev());
  assert.equal(box.threads.c1.messages.length, 1);
  assert.equal(box.threads.c1.unread, 1);
});

test("inbound fora de ordem não reabre espera já respondida e ordena histórico", () => {
  let box = ingestEvent(inbox(), ev({ occurredAt: T0 + 10 * MIN }));
  box = ingestEvent(
    box,
    ev({ eventId: "e2", direction: "outbound", occurredAt: T0 + 12 * MIN }),
  );
  box = ingestEvent(box, ev({ eventId: "e3", occurredAt: T0 + 11 * MIN }));
  const thread = box.threads.c1;
  assert.equal(thread.waitingSince, null);
  assert.deepEqual(thread.messages.map((m) => m.eventId), ["e1", "e3", "e2"]);
});

test("corpo da mensagem nunca é armazenado (LGPD) e auditoria sem PII", () => {
  const box = ingestEvent(inbox(), ev({ body: "texto sensível do cliente" }));
  const serialized = JSON.stringify(box);
  assert.ok(!serialized.includes("texto sensível"));
  assert.deepEqual(Object.keys(box.audit[0]).sort(), ["at", "channel", "contactId", "type"]);
});

test("canal/direção desconhecidos e SLA inválido falham visível", () => {
  assert.throws(() => ingestEvent(inbox(), ev({ channel: "telegram" })), /canal desconhecido/);
  assert.throws(() => ingestEvent(inbox(), ev({ direction: "sideways" })), /direção desconhecida/);
  assert.throws(() => createInbox({ tenantId: "t1", slaMinutes: { whatsapp: 0 } }), /positivo/);
  assert.throws(() => createInbox({ tenantId: "" }), /tenantId/);
});

test("markRead, resolve em espera e métricas", () => {
  let box = inbox();
  box = ingestEvent(box, ev({ eventId: "a", contactId: "c1" }));
  box = ingestEvent(box, ev({ eventId: "b", contactId: "c2", occurredAt: T0 - 20 * MIN }));
  box = ingestEvent(
    box,
    ev({ eventId: "c", contactId: "c1", direction: "outbound", occurredAt: T0 + 5 * MIN }),
  );
  box = markRead(box, "c2");
  assert.equal(box.threads.c2.unread, 0);
  const m = metrics(box, T0 + 5 * MIN);
  assert.equal(m.waiting, 1);
  assert.equal(m.breached, 1);
  assert.equal(m.avgFirstResponseMs, 5 * MIN);
  box = resolveThread(box, "c2", T0 + 6 * MIN);
  assert.equal(box.threads.c2.status, "resolved");
  assert.equal(box.threads.c2.cycles[0].respondedAt, null);
  assert.equal(box.threads.c2.cycles[0].breached, true);
  assert.equal(queue(box, T0 + 6 * MIN).length, 0);
});

test("imutabilidade: ingest não altera o inbox de entrada", () => {
  const before = inbox();
  const after = ingestEvent(before, ev());
  assert.deepEqual(Object.keys(before.threads), []);
  assert.equal(Object.keys(after.threads).length, 1);
});
