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

/**
 * FIX-AUTH-66: caixa/espaços não podem rebaixar o alerta de produção.
 * `NODE_ENV=" Production "` (valor copiado de painel/.env) comparava exato
 * e caía no caminho de dev: boot sem SMTP virava só `warn` e o pedido de
 * reset/verificação sem mailer também — justamente o silêncio que este
 * módulo existe para cortar. Normalizar só para RECONHECER produção
 * (mesma regra da FIX-AUTH-65 no cookie Secure); qualquer outro valor
 * segue fora de produção.
 */
function isProduction(nodeEnv: string | undefined): boolean {
  // FIX-AUTH-75: NODE_ENV fora da forma string (config parcial/desserializada)
  // lançava TypeError no trim e derrubava o boot que este módulo promete não
  // derrubar; malformado é "não reconhecido como produção", sem lançar.
  return typeof nodeEnv === 'string' && nodeEnv.trim().toLowerCase() === 'production';
}

/**
 * FIX-AUTH-75: alerta nunca derruba quem chama. Logger que lança (transporte
 * quebrado) propagava do boot e, no runtime, quebrava a resposta neutra
 * anti-enumeração do reset/verificação. Falha de log é engolida aqui — o
 * status retornado continua dizendo o estado real do mailer.
 */
function safeLog(
  log: MailerAlertLogger,
  level: 'error' | 'warn',
  payload: object,
  msg: string,
): void {
  try {
    log[level](payload, msg);
  } catch {
    // Sem canal alternativo seguro: não lançar é o comportamento prometido.
  }
}

export function checkAuthMailerAtBoot(
  config: MailerAlertConfig,
  log: MailerAlertLogger,
): MailerBootStatus {
  // FIX-AUTH-84: o envelope fora da forma objeto (config null/string/array
  // de boot parcial ou desserializado) lançava TypeError no acesso a
  // config.smtpHost — derrubando o boot que este módulo promete não
  // derrubar (FIX-AUTH-75 só cobria o campo NODE_ENV e o logger). Sem
  // config válida não há SMTP nem produção reconhecíveis: mesmo caminho
  // de ausente fora de produção, sem lançar. Config válida segue igual.
  const safeConfig: MailerAlertConfig =
    config && typeof config === 'object' && !Array.isArray(config)
      ? config
      : ({} as MailerAlertConfig);
  if (isMailerConfigured(safeConfig.smtpHost)) return 'configured';

  const payload = {
    reason: AUTH_MAILER_NOT_CONFIGURED,
    alert: true,
    affects: ['password-reset', 'email-verification'],
  };
  if (isProduction(safeConfig.nodeEnv)) {
    safeLog(
      log,
      'error',
      payload,
      'SMTP não configurado em produção (SMTP_HOST ausente): e-mails de redefinição de senha e de verificação NÃO serão enviados.',
    );
    return 'missing-production';
  }
  safeLog(
    log,
    'warn',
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
  // FIX-AUTH-84: payload fora da forma objeto (string/array de chamador
  // sem validação de tipo) espalhava índices/caracteres no log de alerta;
  // só objeto entra, o resto vira envelope vazio com reason/code/alert.
  const safePayload =
    payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const full = {
    ...safePayload,
    reason: 'MAILER_NOT_CONFIGURED',
    code: AUTH_MAILER_NOT_CONFIGURED,
  };
  if (isProduction(nodeEnv)) {
    safeLog(log, 'error', { ...full, alert: true }, msg);
  } else {
    safeLog(log, 'warn', full, msg);
  }
}
