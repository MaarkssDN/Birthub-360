import { describe, expect, it, vi } from 'vitest';
import { logOperatorTokenUse, matchOperatorToken } from '../operator-token-rotation.js';

// DEM-20261211-012 (b) — janela de rotação do token de operador (Agente 96, Nera).
// Valores fictícios, só para teste.
const CURRENT = 'token-atual-de-teste-0000000000000000';
const PREVIOUS = 'token-anterior-de-teste-11111111111111';

describe('matchOperatorToken', () => {
  it('aceita o token atual', () => {
    expect(matchOperatorToken(CURRENT, { current: CURRENT, previous: PREVIOUS })).toBe('current');
  });

  it('aceita o token anterior durante a janela de rotação', () => {
    expect(matchOperatorToken(PREVIOUS, { current: CURRENT, previous: PREVIOUS })).toBe('previous');
  });

  it('sem janela (previous ausente) o token antigo é recusado', () => {
    expect(matchOperatorToken(PREVIOUS, { current: CURRENT })).toBeNull();
  });

  it('recusa candidato errado, vazio ou ausente', () => {
    const tokens = { current: CURRENT, previous: PREVIOUS };
    expect(matchOperatorToken('outro-valor', tokens)).toBeNull();
    expect(matchOperatorToken('', tokens)).toBeNull();
    expect(matchOperatorToken(undefined, tokens)).toBeNull();
    expect(matchOperatorToken(`${CURRENT}x`, tokens)).toBeNull();
  });

  it('fail-closed: sem token atual, nem o anterior é aceito', () => {
    expect(matchOperatorToken(PREVIOUS, { current: undefined, previous: PREVIOUS })).toBeNull();
    expect(matchOperatorToken(PREVIOUS, { current: '', previous: PREVIOUS })).toBeNull();
  });

  it('previous igual ao current conta como "current"', () => {
    expect(matchOperatorToken(CURRENT, { current: CURRENT, previous: CURRENT })).toBe('current');
  });
});

describe('logOperatorTokenUse', () => {
  it('registra o uso sem o token: só slot, rota e IP', () => {
    const log = { info: vi.fn(), warn: vi.fn() };
    logOperatorTokenUse(log, { slot: 'current', route: '/metrics', ip: '10.0.0.1' });
    expect(log.info).toHaveBeenCalledTimes(1);
    const [payload, msg] = log.info.mock.calls[0];
    expect(payload).toEqual({
      event: 'PLATFORM_OPERATOR_TOKEN_USED',
      slot: 'current',
      route: '/metrics',
      ip: '10.0.0.1',
    });
    expect(JSON.stringify(payload) + msg).not.toContain(CURRENT);
  });

  it('uso do token anterior sai como warn para rastrear quem não migrou', () => {
    const log = { info: vi.fn(), warn: vi.fn() };
    logOperatorTokenUse(log, { slot: 'previous', route: '/admin/queues' });
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0][0]).toMatchObject({ slot: 'previous', route: '/admin/queues' });
    expect(log.info).not.toHaveBeenCalled();
  });
});
