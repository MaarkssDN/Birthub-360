import { describe, expect, it } from 'vitest';
import {
  canRecord,
  INITIAL_CONSENT_NOTICE_STATE,
  toRecordingConsentEvidence,
  transitionConsentNotice,
} from '../../../../src/features/voice-hub/recording/consentNotice';
import { assertRecordingConsent } from '../../../../src/features/voice-hub/recording/storage';

const T0 = '2026-12-13T22:00:00.000Z';
const T1 = '2026-12-13T22:00:05.000Z';
const T2 = '2026-12-13T22:01:00.000Z';

function granted() {
  const notice = transitionConsentNotice(INITIAL_CONSENT_NOTICE_STATE, {
    type: 'present_notice',
    at: T0,
    noticeVersion: 'aviso-gravacao-v1',
  });
  return transitionConsentNotice(notice.state, { type: 'opt_in', at: T1, evidenceId: 'ev-sintetica-1' });
}

describe('consentNotice (B2-19, sintético, sem captura real)', () => {
  it('aviso → opt-in permite gravar e produz evidência aceita pelo gate do storage', () => {
    const result = granted();
    expect(result.rejected).toBeUndefined();
    expect(result.effects).toContain('capture_allowed');
    expect(canRecord(result.state)).toBe(true);
    expect(() => assertRecordingConsent(toRecordingConsentEvidence(result.state))).not.toThrow();
  });

  it('opt-in sem aviso prévio é recusado (fail-closed)', () => {
    const result = transitionConsentNotice(INITIAL_CONSENT_NOTICE_STATE, {
      type: 'opt_in',
      at: T0,
      evidenceId: 'ev-1',
    });
    expect(result.rejected).toBeTruthy();
    expect(canRecord(result.state)).toBe(false);
    expect(() => assertRecordingConsent(toRecordingConsentEvidence(result.state))).toThrow();
  });

  it('recusa bloqueia e não aceita opt-in posterior na mesma sessão', () => {
    const notice = transitionConsentNotice(INITIAL_CONSENT_NOTICE_STATE, {
      type: 'present_notice',
      at: T0,
      noticeVersion: 'aviso-gravacao-v1',
    });
    const denied = transitionConsentNotice(notice.state, { type: 'opt_out', at: T1 });
    expect(denied.state.status).toBe('denied');
    expect(canRecord(denied.state)).toBe(false);
    const retry = transitionConsentNotice(denied.state, { type: 'opt_in', at: T2, evidenceId: 'ev-2' });
    expect(retry.rejected).toBeTruthy();
    expect(canRecord(retry.state)).toBe(false);
  });

  it('silêncio/timeout não é consentimento', () => {
    const notice = transitionConsentNotice(INITIAL_CONSENT_NOTICE_STATE, {
      type: 'present_notice',
      at: T0,
      noticeVersion: 'aviso-gravacao-v1',
    });
    const expired = transitionConsentNotice(notice.state, { type: 'notice_timeout', at: T1 });
    expect(expired.state.status).toBe('expired');
    expect(expired.effects).toContain('capture_blocked');
    expect(canRecord(expired.state)).toBe(false);
  });

  it('revogação para captura e exige expurgo', () => {
    const result = granted();
    const revoked = transitionConsentNotice(result.state, { type: 'revoke', at: T2 });
    expect(revoked.state.status).toBe('revoked');
    expect(revoked.effects).toEqual(expect.arrayContaining(['stop_capture', 'purge_recording']));
    expect(canRecord(revoked.state)).toBe(false);
    expect(() => assertRecordingConsent(toRecordingConsentEvidence(revoked.state))).toThrow();
  });

  it('timestamp regressivo, inválido e tokens inválidos são recusados sem mudar estado', () => {
    const notice = transitionConsentNotice(INITIAL_CONSENT_NOTICE_STATE, {
      type: 'present_notice',
      at: T1,
      noticeVersion: 'aviso-gravacao-v1',
    });
    const regressivo = transitionConsentNotice(notice.state, { type: 'opt_in', at: T0, evidenceId: 'ev-1' });
    expect(regressivo.rejected).toBeTruthy();
    expect(regressivo.state.status).toBe('notice_presented');
    const invalido = transitionConsentNotice(notice.state, { type: 'opt_in', at: 'não-data', evidenceId: 'ev-1' });
    expect(invalido.rejected).toBeTruthy();
    const tokenRuim = transitionConsentNotice(notice.state, { type: 'opt_in', at: T2, evidenceId: 'com espaço!' });
    expect(tokenRuim.rejected).toBeTruthy();
    expect(canRecord(tokenRuim.state)).toBe(false);
  });

  it('aviso duplicado e revogação sem concessão são recusados', () => {
    const notice = transitionConsentNotice(INITIAL_CONSENT_NOTICE_STATE, {
      type: 'present_notice',
      at: T0,
      noticeVersion: 'aviso-gravacao-v1',
    });
    const dup = transitionConsentNotice(notice.state, {
      type: 'present_notice',
      at: T1,
      noticeVersion: 'aviso-gravacao-v1',
    });
    expect(dup.rejected).toBeTruthy();
    const revoke = transitionConsentNotice(notice.state, { type: 'revoke', at: T1 });
    expect(revoke.rejected).toBeTruthy();
  });
});
