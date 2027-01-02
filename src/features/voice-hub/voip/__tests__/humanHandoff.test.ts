import { describe, expect, it } from 'vitest';
import {
  buildContextPacket,
  HandoffError,
  HumanHandoffService,
  selectHuman,
  type HandoffContextInput,
  type HumanCandidate,
} from '../humanHandoff.js';

const NOW = 1_700_000_000_000;

const input = (over: Partial<HandoffContextInput> = {}): HandoffContextInput => ({
  tenantId: 'tenant-1',
  callId: 'call-1',
  leadId: 'lead-1',
  reason: 'caller-requested-human',
  intent: 'negociar proposta',
  sentiment: 'negative',
  summary: 'Cliente pediu humano. Contato: maria@exemplo.com, 11 98765-4321.',
  transcriptExcerpt: ['quero falar com uma pessoa'],
  recordingConsent: true,
  optOut: false,
  ...over,
});

const candidate = (over: Partial<HumanCandidate> = {}): HumanCandidate => ({
  agentId: 'humano-1',
  tenantId: 'tenant-1',
  extension: '1001',
  skills: ['vendas'],
  available: true,
  activeCalls: 0,
  maxConcurrentCalls: 1,
  idleSince: NOW - 60_000,
  ...over,
});

describe('N40 handoff humano', () => {
  it('pacote allowlist redige PII e descarta campo extra', () => {
    const packet = buildContextPacket({
      ...input(),
      cpf: '123.456.789-09',
      token: 'segredo',
    } as HandoffContextInput);
    expect(packet.summary).not.toContain('maria@exemplo.com');
    expect(packet.summary).not.toContain('98765');
    expect(JSON.stringify(packet)).not.toContain('segredo');
    expect(JSON.stringify(packet)).not.toContain('123.456');
  });

  it('seleção respeita tenant, skill, capacidade e menor carga', () => {
    const packet = buildContextPacket(input({ requiredSkill: 'vendas' }));
    const chosen = selectHuman(packet, [
      candidate({ agentId: 'outro-tenant', tenantId: 'tenant-2' }),
      candidate({ agentId: 'sem-skill', skills: ['suporte'] }),
      candidate({ agentId: 'lotado', activeCalls: 1 }),
      candidate({ agentId: 'ocupado', activeCalls: 0, maxConcurrentCalls: 2, idleSince: NOW }),
      candidate({ agentId: 'livre', idleSince: NOW - 120_000 }),
    ]);
    // ocupado e livre têm 0 chamadas ativas? ocupado tem 0 -> desempate espera
    expect(chosen?.agentId).toBe('livre');
  });

  it('warm transfer: aceita contexto antes da ponte e só afirma com evidência', () => {
    const svc = new HumanHandoffService();
    const h = svc.request(input(), [candidate()], NOW);
    expect(h.state).toBe('ringing');
    expect(svc.isTransferred('call-1', 'tenant-1')).toBe(false);
    expect(() =>
      svc.markBridged('call-1', 'tenant-1', { sipDialogId: 'dlg-1', bridgedAt: NOW }, NOW),
    ).toThrow(HandoffError); // sem aceite prévio
    svc.accept('call-1', 'tenant-1', 'humano-1', NOW + 1_000);
    expect(() =>
      svc.markBridged('call-1', 'tenant-1', { sipDialogId: ' ', bridgedAt: NOW }, NOW),
    ).toThrow(/evidência/);
    svc.markBridged('call-1', 'tenant-1', { sipDialogId: 'dlg-1', bridgedAt: NOW + 2_000 }, NOW + 2_000);
    expect(svc.isTransferred('call-1', 'tenant-1')).toBe(true);
    expect(svc.complete('call-1', 'tenant-1', NOW + 3_000).state).toBe('completed');
  });

  it('idempotente por ligação e isolado por tenant', () => {
    const svc = new HumanHandoffService();
    const a = svc.request(input(), [candidate()], NOW);
    const b = svc.request(input(), [candidate({ agentId: 'humano-2' })], NOW + 1);
    expect(b).toBe(a);
    expect(() => svc.accept('call-1', 'tenant-2', 'humano-1', NOW)).toThrow(/outro tenant/);
  });

  it('timeout e recusa tentam o próximo; esgotado vira callback p/ quem pediu humano', () => {
    const svc = new HumanHandoffService({ ringTimeoutMs: 10_000, maxAttempts: 2 });
    const pool = [candidate(), candidate({ agentId: 'humano-2', extension: '1002' })];
    svc.request(input(), pool, NOW);
    const afterTimeout = svc.tick('call-1', 'tenant-1', pool, NOW + 10_001);
    expect(afterTimeout.state).toBe('ringing');
    expect(afterTimeout.agentId).toBe('humano-2');
    expect(afterTimeout.attempt).toBe(2);
    const exhausted = svc.failAttempt('call-1', 'tenant-1', 'declined', pool, NOW + 11_000);
    expect(exhausted.state).toBe('exhausted');
    expect(exhausted.fallback).toBe('callback-task');
    expect(svc.isTransferred('call-1', 'tenant-1')).toBe(false);
  });

  it('sem humano e motivo da IA: volta para a IA; opt-out bloqueia insistência', () => {
    const svc = new HumanHandoffService();
    const h = svc.request(input({ reason: 'ai-low-confidence' }), [], NOW);
    expect(h.state).toBe('exhausted');
    expect(h.fallback).toBe('return-to-ai');
    expect(() =>
      svc.request(input({ callId: 'call-2', reason: 'negative-sentiment', optOut: true }), [candidate()], NOW),
    ).toThrow(/opt-out/);
    // mas quem pediu humano mesmo em opt-out pode ser transferido
    const ok = svc.request(input({ callId: 'call-3', optOut: true }), [candidate()], NOW);
    expect(ok.state).toBe('ringing');
  });

  it('desligamento do chamador gera callback e auditoria sem PII', () => {
    const svc = new HumanHandoffService();
    svc.request(input(), [candidate()], NOW);
    const h = svc.callerHangup('call-1', 'tenant-1', NOW + 5_000);
    expect(h.state).toBe('caller-hangup');
    expect(h.fallback).toBe('callback-task');
    expect(JSON.stringify(h.audit)).not.toContain('maria');
    expect(h.audit.map((e) => e.to)).toEqual(['ringing', 'caller-hangup']);
  });
});
