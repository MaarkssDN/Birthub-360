import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DECISION, OUTCOME, executeAction, planAction } from './copilotActions.js';

const ctx = {
  tenantId: 'tenant-a',
  actorId: 'user-1',
  permissions: ['crm:tasks:write', 'crm:deals:write', 'crm:messages:draft', 'crm:messages:send'],
};
const task = { action: 'create_task', targetId: 'deal-1', targetTenantId: 'tenant-a', args: { title: 'Ligar' } };
const send = {
  action: 'send_message',
  targetId: 'deal-1',
  targetTenantId: 'tenant-a',
  args: { channel: 'whatsapp', body: 'Olá, segue a proposta.' },
};
const okExecutor = async () => ({ evidenceId: 'rec-123' });

test('ação interna reversível é permitida e executa com evidência', async () => {
  const plan = planAction(task, ctx);
  assert.equal(plan.decision, DECISION.ALLOW);
  const r = await executeAction(plan, { executor: okExecutor });
  assert.equal(r.outcome, OUTCOME.EXECUTED);
  assert.equal(r.evidenceId, 'rec-123');
});

test('ação fora do catálogo é negada (fail-closed)', async () => {
  const plan = planAction({ ...task, action: 'delete_record' }, ctx);
  assert.equal(plan.decision, DECISION.DENY);
  let ran = false;
  const r = await executeAction(plan, { executor: async () => { ran = true; return { evidenceId: 'x' }; } });
  assert.equal(r.outcome, OUTCOME.DENIED);
  assert.equal(ran, false);
});

test('alvo de outro tenant é negado (§26)', () => {
  const plan = planAction({ ...task, targetTenantId: 'tenant-b' }, ctx);
  assert.equal(plan.decision, DECISION.DENY);
  assert.match(plan.reasons.join(' '), /outro tenant/);
});

test('argumento obrigatório ausente nega sem inventar valor', () => {
  const plan = planAction({ ...task, args: {} }, ctx);
  assert.equal(plan.decision, DECISION.DENY);
  assert.match(plan.reasons.join(' '), /title/);
});

test('sem permissão da ação, plano é negado', () => {
  const plan = planAction(task, { ...ctx, permissions: [] });
  assert.equal(plan.decision, DECISION.DENY);
});

test('envio externo exige aprovação e não executa sem ela', async () => {
  const plan = planAction(send, ctx);
  assert.equal(plan.decision, DECISION.REQUIRE_APPROVAL);
  let ran = false;
  const r = await executeAction(plan, { executor: async () => { ran = true; return { evidenceId: 'x' }; } });
  assert.equal(r.outcome, OUTCOME.PENDING_APPROVAL);
  assert.equal(ran, false);
});

test('autoaprovação de ação externa é negada', async () => {
  const plan = planAction(send, ctx);
  const r = await executeAction(plan, { executor: okExecutor, approval: { approverId: 'user-1' } });
  assert.equal(r.outcome, OUTCOME.DENIED);
});

test('aprovação de outra pessoa executa; aprovação expirada volta para a fila', async () => {
  const plan = planAction(send, ctx);
  const ok = await executeAction(plan, { executor: okExecutor, approval: { approverId: 'user-2' } });
  assert.equal(ok.outcome, OUTCOME.EXECUTED);
  const expired = await executeAction(plan, {
    executor: okExecutor,
    approval: { approverId: 'user-2', expiresAt: 1000 },
    now: 2000,
  });
  assert.equal(expired.outcome, OUTCOME.PENDING_APPROVAL);
});

test('rascunho não é envio: permitido sem aprovação', () => {
  const plan = planAction({ ...send, action: 'create_draft_message' }, ctx);
  assert.equal(plan.decision, DECISION.ALLOW);
});

test('idempotência: mesma ação não executa duas vezes', async () => {
  const seenKeys = new Set();
  const plan = planAction(task, ctx);
  const first = await executeAction(plan, { executor: okExecutor, seenKeys });
  const second = await executeAction(planAction(task, ctx), { executor: okExecutor, seenKeys });
  assert.equal(first.outcome, OUTCOME.EXECUTED);
  assert.equal(second.outcome, OUTCOME.DUPLICATE);
});

test('chave muda com tenant/argumentos (sem colisão entre clientes)', () => {
  const a = planAction(task, ctx);
  const b = planAction({ ...task, targetTenantId: 'tenant-b' }, { ...ctx, tenantId: 'tenant-b' });
  const c = planAction({ ...task, args: { title: 'Outra' } }, ctx);
  assert.notEqual(a.idempotencyKey, b.idempotencyKey);
  assert.notEqual(a.idempotencyKey, c.idempotencyKey);
});

test('executor sem evidência não é sucesso (análogo B-07)', async () => {
  const plan = planAction(task, ctx);
  const r = await executeAction(plan, { executor: async () => ({}) });
  assert.equal(r.outcome, OUTCOME.FAILED_NO_EVIDENCE);
  assert.equal(r.evidenceId, null);
});

test('executor que lança vira FALHOU auditado, sem exceção vazada', async () => {
  const plan = planAction(task, ctx);
  const r = await executeAction(plan, { executor: async () => { throw new Error('boom'); } });
  assert.equal(r.outcome, OUTCOME.FAILED);
});

test('auditoria e preview não carregam corpo da mensagem (PII mínima)', async () => {
  const plan = planAction(send, ctx);
  const r = await executeAction(plan, { executor: okExecutor, approval: { approverId: 'user-2' } });
  assert.equal(JSON.stringify(r.audit).includes('proposta'), false);
  assert.equal(plan.preview.includes('proposta'), false);
  assert.equal(r.audit.bodyLength, send.args.body.length);
});
