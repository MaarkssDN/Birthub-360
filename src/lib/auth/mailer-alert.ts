/**
 * DEM-20261211-012 (c) — alerta de SMTP ausente em produção.
 *
 * Reset de senha e verificação de e-mail dependem do mailer (src/lib/email/mailer.ts). Sem
 * SMTP_HOST, `sendResetPassword` (src/lib/auth.ts) preserva de propósito a resposta neutra contra
 * enumeração — o usuário vê "se o e-mail existir, enviamos o link" e nada chega. Isso só aparecia
 * como `warn` no momento do pedido, igual a qualquer ambiente de dev. Aqui:
 *  - no boot, produção sem SMTP_HOST gera log de nível `error` com código estável
 *    (AUTH_MAILER_NOT_CONFIGURED), para alerta de observabilidade — sem derrubar o boot, porque
 *    login por senha e OAuth continuam funcionando;
 *  - em runtime, cada pedido de reset/verificação que cai nesse caminho também sai como `error`
 *    em produção (antes, `warn`).
 * Nunca loga valores de configuração SMTP, só se existem.
 */

export const AUTH_MAILER_NOT_CONFIGURED = 'AUTH_MAILER_NOT_CONFIGURED';

export interface MailerAlertLogger {
  error(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

export interface MailerAlertConfig {
  smtpHost: string | undefined | null;
  nodeEnv: string | undefined;
}

export type MailerBootStatus = 'configured' | 'missing-production' | 'missing-non-production';

export function isMailerConfigured(smtpHost: string | undefined | null): boolean {
  return typeof smtpHost === 'string' && smtpHost.trim().length > 0;
}

export function checkAuthMailerAtBoot(
  config: MailerAlertConfig,
  log: MailerAlertLogger,
): MailerBootStatus {
  if (isMailerConfigured(config.smtpHost)) return 'configured';

  const payload = {
    reason: AUTH_MAILER_NOT_CONFIGURED,
    alert: true,
    affects: ['password-reset', 'email-verification'],
  };
  if (config.nodeEnv === 'production') {
    log.error(
      payload,
      'SMTP não configurado em produção (SMTP_HOST ausente): e-mails de redefinição de senha e de verificação NÃO serão enviados.',
    );
    return 'missing-production';
  }
  log.warn(
    payload,
    'SMTP não configurado (SMTP_HOST ausente): e-mails de redefinição de senha e de verificação ficam desativados neste ambiente.',
  );
  return 'missing-non-production';
}

/** Nível do log quando um fluxo de auth precisou de e-mail e o mailer não existe. */
export function logAuthMailerMissing(
  nodeEnv: string | undefined,
  log: MailerAlertLogger,
  payload: Record<string, unknown>,
  msg: string,
): void {
  const full = { ...payload, reason: 'MAILER_NOT_CONFIGURED', code: AUTH_MAILER_NOT_CONFIGURED };
  if (nodeEnv === 'production') {
    log.error({ ...full, alert: true }, msg);
  } else {
    log.warn(full, msg);
  }
}
