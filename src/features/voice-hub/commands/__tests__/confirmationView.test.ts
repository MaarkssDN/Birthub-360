/**
 * N47 / B-07 — a tela só mostra "feito" com evidência verificável do commit.
 * Sucesso afirmado sem prova, simulação e timeout nunca viram `done`.
 */

import { describe, expect, it } from 'vitest';
import { deriveVoiceCommandConfirmationView } from '../confirmation-view.js';

describe('deriveVoiceCommandConfirmationView (N47)', () => {
  it('done somente com confirmed + evidência exibível', () => {
    const view = deriveVoiceCommandConfirmationView({
      status: 'executed',
      execution: {
        success: true,
        confirmed: true,
        evidence: { field: 'activityId', ref: 'act-123' },
        committedAt: '2027-01-02T11:00:00.000Z',
      },
    });
    expect(view.state).toBe('done');
    expect(view.isDone).toBe(true);
    expect(view.tone).toBe('positive');
    expect(view.evidenceLabel).toBe('Atividade: act-123');
    expect(view.committedAtLabel).toBeTruthy();
    expect(view.ariaLive).toBe('polite');
  });

  it('done com evidência de linhas afetadas', () => {
    const view = deriveVoiceCommandConfirmationView({
      status: 'executed',
      execution: { success: true, confirmed: true, evidence: { field: 'count', ref: 2 } },
    });
    expect(view.state).toBe('done');
    expect(view.evidenceLabel).toBe('Registros afetados: 2');
  });

  it.each([
    ['sem evidência', { success: true, confirmed: true }],
    ['evidência vazia', { success: true, confirmed: true, evidence: { field: 'id', ref: '  ' } }],
    ['count zero', { success: true, confirmed: true, evidence: { field: 'count', ref: 0 } }],
    ['não confirmado', { success: true, confirmed: false, evidence: { field: 'id', ref: 'x1' } }],
    ['sem execução', undefined],
  ])('executed %s vira unverified, nunca done (B-07)', (_label, execution) => {
    const view = deriveVoiceCommandConfirmationView({ status: 'executed', execution });
    expect(view.state).toBe('unverified');
    expect(view.isDone).toBe(false);
    expect(view.tone).not.toBe('positive');
    expect(view.evidenceLabel).toBeUndefined();
    expect(view.ariaLive).toBe('assertive');
  });

  it('simulação é rotulada e nunca done, mesmo afirmando sucesso', () => {
    const view = deriveVoiceCommandConfirmationView({
      status: 'executed',
      execution: {
        success: true,
        confirmed: true,
        simulated: true,
        evidence: { field: 'id', ref: 'fake' },
      },
    });
    expect(view.state).toBe('simulated');
    expect(view.isDone).toBe(false);
    expect(view.title).toContain('Simulação');
  });

  it('timeout é desfecho desconhecido, nunca done', () => {
    const view = deriveVoiceCommandConfirmationView({
      status: 'failed',
      execution: { success: false, confirmed: false, timedOut: true },
    });
    expect(view.state).toBe('unknown');
    expect(view.isDone).toBe(false);
    expect(view.ariaLive).toBe('assertive');
  });

  it('needs_confirmation mostra pendente com expiração, sem afirmar execução', () => {
    const view = deriveVoiceCommandConfirmationView({
      status: 'needs_confirmation',
      confirmationId: 'conf-1',
      expiresAt: '2027-01-02T11:05:00.000Z',
    });
    expect(view.state).toBe('pending_confirmation');
    expect(view.isDone).toBe(false);
    expect(view.expiresAtLabel).toBeTruthy();
    expect(view.message).toContain('Nada foi executado');
  });

  it.each([
    ['confirmation_cancelled', 'cancelled'],
    ['confirmation_expired', 'expired'],
    ['denied', 'failed'],
    ['confirmation_denied', 'failed'],
    ['executor_not_bound', 'failed'],
    ['unrecognized', 'failed'],
    ['ambiguous', 'failed'],
    ['incomplete', 'failed'],
    ['failed', 'failed'],
  ] as const)('status %s vira %s e nunca done', (status, state) => {
    const view = deriveVoiceCommandConfirmationView({ status });
    expect(view.state).toBe(state);
    expect(view.isDone).toBe(false);
    expect(view.evidenceLabel).toBeUndefined();
  });

  it('incomplete lista os slots faltantes', () => {
    const view = deriveVoiceCommandConfirmationView({
      status: 'incomplete',
      missingSlots: ['data', 'horário'],
    });
    expect(view.message).toContain('data, horário');
  });

  it('ref longa é truncada na exibição', () => {
    const view = deriveVoiceCommandConfirmationView({
      status: 'executed',
      execution: {
        success: true,
        confirmed: true,
        evidence: { field: 'id', ref: 'x'.repeat(200) },
      },
    });
    expect(view.state).toBe('done');
    expect(view.evidenceLabel?.length).toBeLessThanOrEqual('Registro: '.length + 64);
  });
});
