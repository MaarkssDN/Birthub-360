/**
 * Máquina de estados pura de aviso + consentimento de gravação (Sol 62, B2-19).
 *
 * Sem I/O, sem captura real, sem PSTN: apenas transições e efeitos declarados
 * para o chamador executar. Fail-closed por desenho — gravar só é permitido
 * após aviso apresentado e opt-in explícito, nessa ordem, com evidência.
 * Recusa, silêncio/timeout, revogação ou qualquer evento fora de ordem
 * bloqueiam a gravação; a conversa pode seguir sem gravar.
 *
 * Linhagem: base despachada 24211e4a → fea4be83b (gate no storage) → este lote.
 * A evidência produzida aqui é compatível com `RecordingConsentEvidence` de
 * `./storage.ts` (`assertRecordingConsent`), fechando o eixo do interlocutor;
 * a base legal da organização (`assertPiiExternalConsent`) é eixo separado.
 */

import type { RecordingConsentEvidence } from './storage.js';

export type ConsentNoticeStatus =
  | 'idle'
  | 'notice_presented'
  | 'granted'
  | 'denied'
  | 'revoked'
  | 'expired';

export interface ConsentNoticeState {
  status: ConsentNoticeStatus;
  /** Versão do texto de aviso apresentado (auditável, sem PII). */
  noticeVersion?: string;
  noticePresentedAt?: string;
  grantedAt?: string;
  evidenceId?: string;
  /** Último evento aceito, para monotonicidade temporal. */
  lastEventAt?: string;
}

export type ConsentNoticeEvent =
  | { type: 'present_notice'; at: string; noticeVersion: string }
  | { type: 'opt_in'; at: string; evidenceId: string }
  | { type: 'opt_out'; at: string }
  | { type: 'revoke'; at: string }
  | { type: 'notice_timeout'; at: string };

export type ConsentNoticeEffect =
  | 'capture_allowed'
  | 'capture_blocked'
  | 'stop_capture'
  | 'purge_recording'
  | 'log_evidence';

export interface ConsentNoticeTransition {
  state: ConsentNoticeState;
  effects: ConsentNoticeEffect[];
  /** Motivo quando a transição é recusada (estado preservado, fail-closed). */
  rejected?: string;
}

export const INITIAL_CONSENT_NOTICE_STATE: ConsentNoticeState = { status: 'idle' };

const SAFE_TOKEN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

function parseAt(at: string): number {
  return Date.parse(at);
}

function reject(state: ConsentNoticeState, reason: string): ConsentNoticeTransition {
  return { state, effects: ['capture_blocked'], rejected: reason };
}

/**
 * Transição pura. Evento inválido para o estado atual, timestamp inválido ou
 * regressivo e tokens inválidos são recusados sem mudar o estado.
 */
export function transitionConsentNotice(
  state: ConsentNoticeState,
  event: ConsentNoticeEvent,
): ConsentNoticeTransition {
  const at = parseAt(event.at);
  if (!Number.isFinite(at)) return reject(state, 'timestamp inválido');
  if (state.lastEventAt && at < parseAt(state.lastEventAt)) {
    return reject(state, 'timestamp regressivo');
  }

  switch (event.type) {
    case 'present_notice': {
      if (state.status !== 'idle') return reject(state, `aviso fora de ordem: ${state.status}`);
      if (!SAFE_TOKEN.test(event.noticeVersion)) return reject(state, 'noticeVersion inválida');
      return {
        state: {
          status: 'notice_presented',
          noticeVersion: event.noticeVersion,
          noticePresentedAt: event.at,
          lastEventAt: event.at,
        },
        effects: ['capture_blocked', 'log_evidence'],
      };
    }
    case 'opt_in': {
      // Opt-in sem aviso prévio não vale: aviso antes de gravar é pré-condição.
      if (state.status !== 'notice_presented') {
        return reject(state, `opt-in sem aviso vigente: ${state.status}`);
      }
      if (!SAFE_TOKEN.test(event.evidenceId)) return reject(state, 'evidenceId inválido');
      return {
        state: {
          ...state,
          status: 'granted',
          grantedAt: event.at,
          evidenceId: event.evidenceId,
          lastEventAt: event.at,
        },
        effects: ['capture_allowed', 'log_evidence'],
      };
    }
    case 'opt_out': {
      if (state.status !== 'notice_presented' && state.status !== 'idle') {
        return reject(state, `opt-out fora de ordem: ${state.status}`);
      }
      return {
        state: { ...state, status: 'denied', lastEventAt: event.at },
        effects: ['capture_blocked', 'log_evidence'],
      };
    }
    case 'notice_timeout': {
      // Silêncio não é consentimento.
      if (state.status !== 'notice_presented') {
        return reject(state, `timeout fora de ordem: ${state.status}`);
      }
      return {
        state: { ...state, status: 'expired', lastEventAt: event.at },
        effects: ['capture_blocked', 'log_evidence'],
      };
    }
    case 'revoke': {
      if (state.status !== 'granted')
        return reject(state, `revogação sem concessão: ${state.status}`);
      return {
        state: { ...state, status: 'revoked', lastEventAt: event.at },
        effects: ['stop_capture', 'purge_recording', 'log_evidence'],
      };
    }
  }
}

/** Único estado que permite capturar/armazenar gravação. */
export function canRecord(state: ConsentNoticeState): boolean {
  return (
    state.status === 'granted' &&
    Boolean(state.evidenceId && state.grantedAt && state.noticeVersion)
  );
}

/**
 * Ponte para o gate do storage: só `granted` vira evidência aceitável;
 * qualquer outro estado produz evidência que `assertRecordingConsent` recusa.
 */
export function toRecordingConsentEvidence(state: ConsentNoticeState): RecordingConsentEvidence {
  if (state.status === 'granted') {
    return { status: 'granted', grantedAt: state.grantedAt, evidenceId: state.evidenceId };
  }
  if (state.status === 'denied') return { status: 'denied' };
  if (state.status === 'revoked') return { status: 'revoked' };
  return { status: 'unknown' };
}
