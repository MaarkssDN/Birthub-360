import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createEnrollment,
  applyChannelEvent,
  resumeEnrollment,
  nextDueStep,
  markStepSent,
} from "./smartStop.js";

const T0 = "2027-01-02T12:00:00.000Z";
const mk = () =>
  createEnrollment({
    id: "enr-1",
    tenantId: "tenant-a",
    contactId: "contact-1",
    cadenceId: "cad-1",
    enrolledAt: T0,
    steps: [
      { id: "s1", channel: "email", delayHours: 0 },
      { id: "s2", channel: "whatsapp", delayHours: 24 },
      { id: "s3", channel: "voice", delayHours: 72 },
    ],
  });
const ev = (over = {}) => ({
  eventId: "evt-1",
  tenantId: "tenant-a",
  enrollmentId: "enr-1",
  type: "reply",
  channel: "whatsapp",
  at: "2027-01-02T13:00:00.000Z",
  ...over,
});

test("resposta em qualquer canal pausa a cadência inteira", () => {
  for (const channel of ["email", "whatsapp", "voice", "sms", "linkedin"]) {
    const { enrollment, decision } = applyChannelEvent(mk(), ev({ channel }));
    assert.equal(decision, "PAUSED");
    assert.equal(enrollment.status, "PAUSED");
    assert.equal(nextDueStep(enrollment, new Date("2027-01-10T00:00:00Z")), null);
  }
});

test("opt-out para definitivamente e nunca retoma", () => {
  const { enrollment, decision } = applyChannelEvent(mk(), ev({ type: "opt_out" }));
  assert.equal(decision, "STOPPED");
  assert.equal(enrollment.stopReason, "opt_out");
  const resumed = resumeEnrollment(enrollment, { actorId: "user-1" });
  assert.equal(resumed.decision, "IGNORED");
  assert.equal(resumed.enrollment.status, "STOPPED");
});

test("bounce hard, deal ganho/perdido e parada manual encerram", () => {
  for (const type of ["bounce_hard", "invalid_contact", "deal_won", "deal_lost", "manual_stop"]) {
    const { enrollment, decision } = applyChannelEvent(mk(), ev({ type }));
    assert.equal(decision, "STOPPED", type);
    assert.equal(enrollment.status, "STOPPED", type);
  }
});

test("sinais fracos não param nem pausam", () => {
  for (const type of ["delivered", "opened", "clicked", "bounce_soft"]) {
    const { enrollment, decision } = applyChannelEvent(mk(), ev({ type }));
    assert.equal(decision, "UNCHANGED", type);
    assert.equal(enrollment.status, "ACTIVE", type);
  }
});

test("reunião marcada pausa; retomada manual reativa e libera passo devido", () => {
  const paused = applyChannelEvent(mk(), ev({ type: "meeting_booked" })).enrollment;
  assert.equal(paused.status, "PAUSED");
  const { enrollment, decision } = resumeEnrollment(paused, {
    actorId: "user-1",
    at: "2027-01-03T12:00:00.000Z",
  });
  assert.equal(decision, "RESUMED");
  assert.equal(enrollment.status, "ACTIVE");
  assert.equal(nextDueStep(enrollment, new Date("2027-01-03T12:00:00Z"))?.id, "s1");
});

test("STOPPED é terminal: resposta posterior não reabre", () => {
  const stopped = applyChannelEvent(mk(), ev({ type: "opt_out" })).enrollment;
  const after = applyChannelEvent(stopped, ev({ eventId: "evt-2", type: "reply" }));
  assert.equal(after.decision, "UNCHANGED");
  assert.equal(after.enrollment.status, "STOPPED");
});

test("evento de outro tenant/inscrição é ignorado sem trilha (tenancy)", () => {
  for (const over of [{ tenantId: "tenant-b" }, { enrollmentId: "enr-9" }]) {
    const { enrollment, decision } = applyChannelEvent(mk(), ev(over));
    assert.equal(decision, "IGNORED");
    assert.equal(enrollment.status, "ACTIVE");
    assert.equal(enrollment.audit.length, 0);
  }
});

test("idempotência: mesmo eventId não reaplica nem duplica auditoria", () => {
  const first = applyChannelEvent(mk(), ev()).enrollment;
  const second = applyChannelEvent(first, ev());
  assert.equal(second.decision, "IGNORED");
  assert.equal(second.enrollment.audit.length, 1);
});

test("tipo desconhecido é ignorado mas auditado (falha visível, §30)", () => {
  const { enrollment, decision } = applyChannelEvent(mk(), ev({ type: "telepathy" }));
  assert.equal(decision, "IGNORED");
  assert.equal(enrollment.status, "ACTIVE");
  assert.equal(enrollment.audit.length, 1);
});

test("nextDueStep respeita delay e markStepSent conclui no último passo", () => {
  let e = mk();
  assert.equal(nextDueStep(e, new Date(T0))?.id, "s1");
  e = markStepSent(e, "s1").enrollment;
  assert.equal(nextDueStep(e, new Date(T0)), null); // s2 só em +24h
  assert.equal(nextDueStep(e, new Date("2027-01-03T12:00:00Z"))?.id, "s2");
  e = markStepSent(e, "s2").enrollment;
  const done = markStepSent(e, "s3");
  assert.equal(done.decision, "COMPLETED");
  assert.equal(done.enrollment.status, "COMPLETED");
  assert.equal(nextDueStep(done.enrollment, new Date("2027-02-01T00:00:00Z")), null);
});

test("validação de entrada e imutabilidade", () => {
  assert.throws(() => createEnrollment({ id: "x" }), TypeError);
  assert.throws(
    () =>
      createEnrollment({
        id: "x", tenantId: "t", contactId: "c", cadenceId: "k",
        steps: [{ id: "s", channel: "fax", delayHours: 0 }],
      }),
    TypeError,
  );
  const original = mk();
  applyChannelEvent(original, ev());
  assert.equal(original.status, "ACTIVE");
  assert.equal(original.audit.length, 0);
});
