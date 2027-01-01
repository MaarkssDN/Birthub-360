import { describe, expect, it } from 'vitest';
import {
  type DealClosureEventInput,
  evaluateDealClosure,
  isDeterministicCloseEvent,
} from '../../../../shared/domain/dealClosure.js';

const NOW = new Date('2026-12-20T03:28:00Z');

function baseEvent(overrides: Partial<DealClosureEventInput> = {}): DealClosureEventInput {
  return {
    organizationId: 'org-1',
    leadId: 'lead-1',
    type: 'manual_crm_confirmation',
    evidenceRef: 'note-42',
    triggeredBy: 'user-9',
    ...overrides,
  };
}

describe('FIX-CRM-RECEITA-18 — gate de fechamento sem variante de cópia', () => {
  it.each(['ａｉ-closer', 'ai\u200b-closer', '\u200bagent-swarm', 'ｂｏｔ:1', 'closer\ufeff:auto'])(
    'rejeita gatilho de IA em largura total/invisível: %s',
    (triggeredBy) => {
      expect(isDeterministicCloseEvent(baseEvent({ triggeredBy }))).toBe(false);
      const result = evaluateDealClosure(baseEvent({ triggeredBy }), () => 'ev-1', NOW);
      expect(result.accepted).toBe(false);
      expect(result.rejectedReason).toBe('untrusted-trigger');
    },
  );

  it('rejeita evidência só-invisível e tenant/lead só-invisível', () => {
    expect(isDeterministicCloseEvent(baseEvent({ evidenceRef: '\u200b\ufeff' }))).toBe(false);
    expect(isDeterministicCloseEvent(baseEvent({ organizationId: '\u200b\ufeff' }))).toBe(false);
    expect(isDeterministicCloseEvent(baseEvent({ leadId: '  ' }))).toBe(false);
  });

  it('aceita humano/webhook reais e normaliza o evento gravado', () => {
    const result = evaluateDealClosure(
      baseEvent({
        organizationId: 'ｏｒｇ-１',
        leadId: 'lead\u200b-1',
        evidenceRef: 'ｎｏｔｅ-４２',
        triggeredBy: 'ｕｓｅｒ-９',
      }),
      () => 'ev-2',
      NOW,
    );
    expect(result.accepted).toBe(true);
    expect(result.event).toMatchObject({
      organizationId: 'org-1',
      leadId: 'lead-1',
      evidenceRef: 'note-42',
      triggeredBy: 'user-9',
    });
    expect(
      isDeterministicCloseEvent(
        baseEvent({ type: 'payment_confirmed', triggeredBy: 'webhook:clicksign' }),
      ),
    ).toBe(true);
  });
});
