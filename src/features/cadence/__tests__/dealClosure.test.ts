import { describe, expect, it } from 'vitest';
import {
  type DealClosureEventInput,
  evaluateDealClosure,
  isDeterministicCloseEvent,
} from '../../../shared/domain/dealClosure.js';

const NOW = new Date('2026-08-03T12:00:00Z');

function baseEvent(overrides: Partial<DealClosureEventInput> = {}): DealClosureEventInput {
  return {
    organizationId: 'org-1',
    leadId: 'lead-1',
    type: 'signature_completed',
    evidenceRef: 'signature-request-42',
    triggeredBy: 'webhook:clicksign',
    ...overrides,
  };
}

describe('isDeterministicCloseEvent', () => {
  it.each(['signature_completed', 'payment_confirmed', 'manual_crm_confirmation'] as const)(
    'aceita os três tipos combinados com o Agente 13: %s',
    (type) => {
      expect(
        isDeterministicCloseEvent(
          baseEvent({
            type,
            triggeredBy: type === 'manual_crm_confirmation' ? 'user-9' : 'webhook:provider',
          }),
        ),
      ).toBe(true);
    },
  );

  it('rejeita evidenceRef vazio — nunca fecha negócio sem evidência real', () => {
    expect(isDeterministicCloseEvent(baseEvent({ evidenceRef: '' }))).toBe(false);
    expect(isDeterministicCloseEvent(baseEvent({ evidenceRef: '   ' }))).toBe(false);
  });

  it.each(['ai_inferred', 'ai_judgment', 'model_decision', 'assumed_won'] as const)(
    'rejeita marcador de inferência de modelo disfarçado de tipo: %s',
    (type) => {
      expect(isDeterministicCloseEvent(baseEvent({ type }))).toBe(false);
      // PEND-131: após a remoção do guard redundante FORBIDDEN_TYPE_MARKERS, a whitelist
      // VALID_TYPES é a única barreira — este caso prova que ela sozinha rejeita os
      // marcadores de IA com rejectedReason 'invalid-type' (não 'untrusted-trigger').
      const result = evaluateDealClosure(baseEvent({ type }), () => 'ev-marker', NOW);
      expect(result.accepted).toBe(false);
      expect(result.event).toBeNull();
      expect(result.rejectedReason).toBe('invalid-type');
    },
  );

  it('rejeita tipo fora da lista fechada de 3 (ex.: um agente tentando inventar um tipo novo)', () => {
    expect(isDeterministicCloseEvent(baseEvent({ type: 'lead_seemed_happy' }))).toBe(false);
  });

  it.each(['ai:closer', 'agent-swarm', 'swarm_scheduler', 'closer:auto', 'bot-1'] as const)(
    'rejeita gatilho de IA/agente/enxame, mesmo com evidenceRef preenchido: %s',
    (triggeredBy) => {
      expect(isDeterministicCloseEvent(baseEvent({ triggeredBy }))).toBe(false);
    },
  );

  it('aceita gatilho humano (userId) e gatilho de webhook de provedor real', () => {
    expect(
      isDeterministicCloseEvent(
        baseEvent({ triggeredBy: 'user-42', type: 'manual_crm_confirmation' }),
      ),
    ).toBe(true);
    expect(isDeterministicCloseEvent(baseEvent({ triggeredBy: 'webhook:clicksign' }))).toBe(true);
  });
});

describe('evaluateDealClosure', () => {
  it('aceita e cria o evento quando o evento é determinístico', () => {
    const result = evaluateDealClosure(baseEvent(), () => 'event-1', NOW);
    expect(result.accepted).toBe(true);
    expect(result.event).toEqual({
      organizationId: 'org-1',
      leadId: 'lead-1',
      type: 'signature_completed',
      evidenceRef: 'signature-request-42',
      triggeredBy: 'webhook:clicksign',
      id: 'event-1',
      occurredAt: NOW,
    });
  });

  it('rejeita SEM criar evento quando o gatilho é um agente de IA — nunca deixa o modelo declarar ganho', () => {
    const result = evaluateDealClosure(
      baseEvent({ triggeredBy: 'closer:auto' }),
      () => 'event-2',
      NOW,
    );
    expect(result.accepted).toBe(false);
    expect(result.event).toBeNull();
    expect(result.rejectedReason).toBe('untrusted-trigger');
  });

  it('rejeita sem criar evento quando falta evidência', () => {
    const result = evaluateDealClosure(baseEvent({ evidenceRef: '' }), () => 'event-3', NOW);
    expect(result.accepted).toBe(false);
    expect(result.rejectedReason).toBe('missing-evidence');
  });

  it('rejeita sem criar evento quando o tipo não é um dos 3 combinados com o 13', () => {
    const result = evaluateDealClosure(baseEvent({ type: 'ai_judgment' }), () => 'event-4', NOW);
    expect(result.accepted).toBe(false);
    expect(result.rejectedReason).toBe('invalid-type');
  });
});

// ONDA-023 P2 / PEND-131 — regressão dos mutantes sobreviventes do piloto Stryker T06:
// âncora '^' do regex de triggeredBy e .trim() pré-regex (em isDeterministicCloseEvent
// E em rejectionReason). Sem estes casos, remover '^' ou '.trim()' não quebrava nenhum teste.
describe('isDeterministicCloseEvent — regressão PEND-131 (mutantes Stryker)', () => {
  it('rejeita triggeredBy de IA com espaço à esquerda — trim acontece ANTES do regex âncora', () => {
    expect(isDeterministicCloseEvent(baseEvent({ triggeredBy: ' ai:agent' }))).toBe(false);
    expect(isDeterministicCloseEvent(baseEvent({ triggeredBy: '  bot-1' }))).toBe(false);
  });

  it('aceita triggeredBy legítimo que contém marcador de IA FORA do início — âncora ^ é real', () => {
    // Sem o '^', /ai[:_-]/ casaria 'xai:' e 'mybot:' conteria 'bot:' — o mutante
    // sobrevivia porque nenhum teste exercitava prefixo não-inicial.
    expect(isDeterministicCloseEvent(baseEvent({ triggeredBy: 'xai:bot' }))).toBe(true);
    expect(isDeterministicCloseEvent(baseEvent({ triggeredBy: 'mybot:1' }))).toBe(true);
  });
});

describe('evaluateDealClosure — precedência de rejectedReason (PEND-131)', () => {
  it('tipo inválido + triggeredBy com marcador de IA FORA do início → invalid-type, não untrusted-trigger', () => {
    // Sem a âncora '^' no regex de rejectionReason, 'xai:bot' casaria 'ai:' e a
    // razão seria reportada como untrusted-trigger — mutante sobrevivia porque
    // nenhum teste exercitava rejectionReason com prefixo não-inicial.
    const result = evaluateDealClosure(
      baseEvent({ type: 'lead_seemed_happy', triggeredBy: 'xai:bot' }),
      () => 'ev-y',
      NOW,
    );
    expect(result.accepted).toBe(false);
    expect(result.rejectedReason).toBe('invalid-type');
  });

  it('triggeredBy de IA com espaço à esquerda rejeita como untrusted-trigger', () => {
    const result = evaluateDealClosure(baseEvent({ triggeredBy: ' ai:agent' }), () => 'ev-x', NOW);
    expect(result.accepted).toBe(false);
    expect(result.rejectedReason).toBe('untrusted-trigger');
  });

  // ONDA-023 P2 — segunda leva de mutantes Stryker (re-run em .pilot-stryker-p2):
  // triggeredBy vazio/blank/ausente sobrevivia porque nenhum teste exercia o guard
  // `!event.triggeredBy?.trim()` com valor falsy-de-conteúdo. Um fechamento sem
  // origem identificável NUNCA pode ser aceito — fail-closed é o contrato do gate.
  it.each([
    ['string vazia', ''],
    ['só espaços', '   '],
    ['tab/quebra de linha', '\t\n'],
    ['undefined via cast (caller JS sem contrato)', undefined as unknown as string],
  ])('triggeredBy %s → rejeitado como untrusted-trigger', (_label, triggeredBy) => {
    expect(isDeterministicCloseEvent(baseEvent({ triggeredBy }))).toBe(false);
    const result = evaluateDealClosure(baseEvent({ triggeredBy }), () => 'ev-z', NOW);
    expect(result.accepted).toBe(false);
    expect(result.rejectedReason).toBe('untrusted-trigger');
  });

  // Simétrico ao triggeredBy: evidenceRef blank/undefined em rejectionReason —
  // mutantes MethodExpression/OptionalChaining em dealClosure.ts:80 sobreviviam
  // porque só se testava evidenceRef '' (string vazia), nunca blank/ausente.
  it.each([
    ['só espaços', '   '],
    ['undefined via cast (caller JS sem contrato)', undefined as unknown as string],
  ])('evidenceRef %s → missing-evidence (fail-closed)', (_label, evidenceRef) => {
    expect(isDeterministicCloseEvent(baseEvent({ evidenceRef }))).toBe(false);
    const result = evaluateDealClosure(baseEvent({ evidenceRef }), () => 'ev-w', NOW);
    expect(result.accepted).toBe(false);
    expect(result.rejectedReason).toBe('missing-evidence');
  });
});
