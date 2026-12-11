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
