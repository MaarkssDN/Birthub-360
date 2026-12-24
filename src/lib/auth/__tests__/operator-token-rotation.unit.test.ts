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

  it('token só de espaços não é utilizável em nenhum slot (FIX-AUTH-60)', () => {
    // Configurado só com espaços era segredo universal/adivinhável: o mesmo
    // número de espaços casava. Em branco = não configurado, fail-closed.
    expect(matchOperatorToken('   ', { current: '   ', previous: PREVIOUS })).toBeNull();
    expect(matchOperatorToken('   ', { current: CURRENT, previous: '   ' })).toBeNull();
    expect(matchOperatorToken(' \t\n', { current: CURRENT, previous: PREVIOUS })).toBeNull();
    // Token legítimo com espaços internos continua casando exatamente, sem aparar.
    const spaced = ' token com espaços internos ';
    expect(matchOperatorToken(spaced, { current: spaced })).toBe('current');
    expect(matchOperatorToken(spaced.trim(), { current: spaced })).toBeNull();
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

  it('conjunto malformado nega e logger que lança não derruba o acesso (FIX-AUTH-78)', () => {
    // Config parcial/desserializada: conjunto ausente/não-objeto lançava
    // TypeError (500) em vez de negar fail-closed; logger quebrado
    // propagava do registro e derrubava um acesso já autorizado.
    for (const tokens of [null, undefined, 'token', 42, [CURRENT]]) {
      expect(matchOperatorToken(CURRENT, tokens as never)).toBeNull();
    }
    expect(
      matchOperatorToken(CURRENT, { current: 42, previous: PREVIOUS } as never),
    ).toBeNull();
    const broken = {
      info: vi.fn(() => {
        throw new Error('transporte quebrado');
      }),
      warn: vi.fn(() => {
        throw new Error('transporte quebrado');
      }),
    };
    expect(() =>
      logOperatorTokenUse(broken, { slot: 'current', route: '/metrics' }),
    ).not.toThrow();
    expect(() =>
      logOperatorTokenUse(broken, { slot: 'previous', route: '/metrics' }),
    ).not.toThrow();
    expect(() => logOperatorTokenUse(null as never, { slot: 'current', route: '/metrics' })).not.toThrow();
    expect(() =>
      logOperatorTokenUse({ info: vi.fn(), warn: vi.fn() }, null as never),
    ).not.toThrow();
    // Uso válido segue registrando exatamente como antes.
    const log = { info: vi.fn(), warn: vi.fn() };
    logOperatorTokenUse(log, { slot: 'current', route: '/metrics' });
    expect(log.info).toHaveBeenCalledTimes(1);
  });

  it('uso do token anterior sai como warn para rastrear quem não migrou', () => {
    const log = { info: vi.fn(), warn: vi.fn() };
    logOperatorTokenUse(log, { slot: 'previous', route: '/admin/queues' });
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0][0]).toMatchObject({ slot: 'previous', route: '/admin/queues' });
    expect(log.info).not.toHaveBeenCalled();
  });
});
