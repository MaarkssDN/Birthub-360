import { describe, expect, it, vi } from 'vitest';
import {
  AUTH_MAILER_NOT_CONFIGURED,
  checkAuthMailerAtBoot,
  isMailerConfigured,
  logAuthMailerMissing,
} from '../mailer-alert.js';

// DEM-20261211-012 (c) — alerta de SMTP ausente em produção (Agente 96, Nera).

function makeLog() {
  return { error: vi.fn(), warn: vi.fn() };
}

describe('checkAuthMailerAtBoot', () => {
  it('produção sem SMTP_HOST gera log de ERRO com código estável de alerta', () => {
    const log = makeLog();
    expect(checkAuthMailerAtBoot({ smtpHost: undefined, nodeEnv: 'production' }, log)).toBe(
      'missing-production',
    );
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.error.mock.calls[0][0]).toMatchObject({
      reason: AUTH_MAILER_NOT_CONFIGURED,
      alert: true,
      affects: ['password-reset', 'email-verification'],
    });
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('SMTP_HOST só com espaços conta como ausente', () => {
    const log = makeLog();
    expect(checkAuthMailerAtBoot({ smtpHost: '   ', nodeEnv: 'production' }, log)).toBe(
      'missing-production',
    );
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it('FIX-AUTH-66: caixa/espaços em NODE_ENV não rebaixam o alerta de produção', () => {
    const log = makeLog();
    expect(checkAuthMailerAtBoot({ smtpHost: undefined, nodeEnv: ' Production ' }, log)).toBe(
      'missing-production',
    );
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.warn).not.toHaveBeenCalled();

    const runtimeLog = makeLog();
    logAuthMailerMissing('PRODUCTION', runtimeLog, { userId: 'u1' }, 'msg');
    expect(runtimeLog.error).toHaveBeenCalledTimes(1);
    expect(runtimeLog.warn).not.toHaveBeenCalled();

    // Normalização só reconhece produção: valor parecido segue fora dela.
    const otherLog = makeLog();
    expect(
      checkAuthMailerAtBoot({ smtpHost: undefined, nodeEnv: ' production-ish ' }, otherLog),
    ).toBe('missing-non-production');
    expect(otherLog.warn).toHaveBeenCalledTimes(1);
    expect(otherLog.error).not.toHaveBeenCalled();
  });

  it('FIX-AUTH-75: NODE_ENV malformado ou logger que lança não derruba boot nem resposta', () => {
    // O módulo promete não derrubar o boot; NODE_ENV não-string (config
    // parcial/desserializada) lançava TypeError no trim e logger quebrado
    // propagava — no runtime, isso quebrava a resposta neutra anti-enumeração.
    const log = makeLog();
    for (const nodeEnv of [123, null, {}, []] as unknown[]) {
      expect(checkAuthMailerAtBoot({ smtpHost: undefined, nodeEnv: nodeEnv as string }, log)).toBe(
        'missing-non-production',
      );
    }
    const broken = {
      error: vi.fn(() => {
        throw new Error('logger quebrado');
      }),
      warn: vi.fn(() => {
        throw new Error('logger quebrado');
      }),
    };
    expect(checkAuthMailerAtBoot({ smtpHost: undefined, nodeEnv: 'production' }, broken)).toBe(
      'missing-production',
    );
    expect(() => logAuthMailerMissing('production', broken, { userId: 'u1' }, 'msg')).not.toThrow();
    expect(() => logAuthMailerMissing(123 as unknown as string, broken, {}, 'msg')).not.toThrow();
  });

  it('FIX-AUTH-84: config/payload malformados não derrubam boot nem poluem o log', () => {
    // O módulo promete não derrubar o boot nem a resposta neutra, mas o
    // envelope em si fora da forma (config null de boot parcial, payload
    // string/array de chamador sem validação de tipo) lançava TypeError
    // no acesso a config.smtpHost ou espalhava índices no log.
    const log = makeLog();
    for (const config of [null, undefined, 'production', 42, []] as unknown[]) {
      expect(checkAuthMailerAtBoot(config as never, log)).toBe('missing-non-production');
    }
    expect(log.warn).toHaveBeenCalledTimes(5);
    expect(log.error).not.toHaveBeenCalled();

    const runtimeLog = makeLog();
    for (const payload of [null, 'userId=u1', ['u1'], 42] as unknown[]) {
      expect(() =>
        logAuthMailerMissing('production', runtimeLog, payload as never, 'msg'),
      ).not.toThrow();
    }
    expect(runtimeLog.error).toHaveBeenCalledTimes(4);
    for (const call of runtimeLog.error.mock.calls) {
      expect(Object.keys(call[0]).sort()).toEqual(['alert', 'code', 'reason']);
    }
    // Envelope válido segue exatamente como antes.
    const validLog = makeLog();
    expect(checkAuthMailerAtBoot({ smtpHost: undefined, nodeEnv: 'production' }, validLog)).toBe(
      'missing-production',
    );
    logAuthMailerMissing('production', validLog, { userId: 'u1' }, 'msg');
    expect(validLog.error.mock.calls[1][0]).toMatchObject({ userId: 'u1', alert: true });
  });

  it('fora de produção sem SMTP_HOST é só aviso', () => {
    const log = makeLog();
    expect(checkAuthMailerAtBoot({ smtpHost: '', nodeEnv: 'development' }, log)).toBe(
      'missing-non-production',
    );
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('com SMTP_HOST configurado não loga nada (e nunca o valor)', () => {
    const log = makeLog();
    expect(
      checkAuthMailerAtBoot({ smtpHost: 'smtp.exemplo.invalid', nodeEnv: 'production' }, log),
    ).toBe('configured');
    expect(log.error).not.toHaveBeenCalled();
    expect(log.warn).not.toHaveBeenCalled();
  });
});

describe('logAuthMailerMissing', () => {
  it('em produção sai como error (antes era warn silencioso)', () => {
    const log = makeLog();
    logAuthMailerMissing('production', log, { userId: 'u1', flow: 'password-reset' }, 'msg');
    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        flow: 'password-reset',
        reason: 'MAILER_NOT_CONFIGURED',
        code: AUTH_MAILER_NOT_CONFIGURED,
        alert: true,
      }),
      'msg',
    );
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('fora de produção continua warn, mantendo o reason antigo', () => {
    const log = makeLog();
    logAuthMailerMissing('test', log, { userId: 'u1' }, 'msg');
    expect(log.warn).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'MAILER_NOT_CONFIGURED' }),
      'msg',
    );
    expect(log.error).not.toHaveBeenCalled();
  });
});

describe('isMailerConfigured', () => {
  it.each([
    [undefined, false],
    [null, false],
    ['', false],
    ['smtp.exemplo.invalid', true],
  ])('%s → %s', (host, expected) => {
    expect(isMailerConfigured(host)).toBe(expected);
  });
});
