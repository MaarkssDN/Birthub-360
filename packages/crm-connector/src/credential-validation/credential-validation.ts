/**
 * N07 — Validação de credencial no onboarding do conector de CRMs (51 Bela).
 *
 * Testar a chave na hora e mostrar erro claro (pt-BR) ANTES de salvar.
 *
 * O que já existia e NÃO é duplicado aqui:
 * - `CrmAdapter.testConnection(auth)` (PR #1510): a chamada somente-leitura
 *   que prova a credencial (Bitrix24 `profile.json`, HubSpot
 *   `oauth/v1/access-tokens`). Este módulo só orquestra: formato → ping →
 *   classificação do erro.
 * - `POST /api/integrations/:provider/ping` (existente, reusado pelo wizard
 *   N06): nenhum endpoint novo. `classifyPingResponse` traduz a resposta
 *   desse endpoint para o mesmo erro tipado, resolvendo o handoff do N06
 *   (que hoje mapeia erro só pelo status HTTP).
 *
 * O que faltava (diagnóstico N07): os adapters devolvem
 * `{ ok:false, message:"…respondeu HTTP 401" }` e a rota de ping devolve
 * 400 genérico com `err.message` cru — o cliente não sabe se a chave foi
 * recusada, se falta permissão, se é limite de consultas ou se o CRM caiu,
 * e a mensagem crua pode ecoar detalhe interno. Aqui todo desfecho vira um
 * código estável + molde da frente 11 §7.1 (o que houve, causa provável,
 * o que fazer agora), sem nunca incluir o segredo no resultado.
 *
 * Segurança (frente 05): a credencial só existe em memória durante a
 * chamada; o resultado carrega no máximo máscara `••••` + 4 últimos e o
 * rótulo do portal. URL de webhook é tratada como segredo inteiro e passa
 * por trava anti-SSRF básica (https, sem credencial embutida, host não
 * privado/loopback/metadata) antes de qualquer chamada de rede.
 */

import type { CrmAdapter } from '../adapter.js';
import type { CrmAuthConfig, CrmProviderId } from '../types.js';

/** Códigos estáveis para UI, métricas de ativação (frente 11 §9.2) e suporte. */
export type CredentialValidationCode =
  | 'credencial-ausente'
  | 'formato-invalido'
  | 'credencial-recusada'
  | 'sem-permissao'
  | 'conta-nao-encontrada'
  | 'limite-de-consultas'
  | 'crm-indisponivel'
  | 'provedor-nao-suportado'
  | 'desconhecido';

export interface CredentialValidationError {
  code: CredentialValidationCode;
  /** Título curto para a tela, sem código técnico e sem culpar a pessoa. */
  title: string;
  /** Causa mais provável, em linguagem simples. */
  whatHappened: string;
  /** Próximo passo concreto (frente 11, R8: erro sempre com próximo passo). */
  nextStep: string;
  /** true = tentar de novo sem trocar a chave pode resolver (rede, limite). */
  retryable: boolean;
  /** Status HTTP sugerido para a rota que expõe a validação. */
  httpStatus: number;
}

export type CredentialValidationResult =
  | {
      ok: true;
      provider: CrmProviderId;
      /** Nome/domínio da conta no CRM, quando o ping o devolve (conferência visual). */
      portalLabel?: string;
      /** `••••` + 4 últimos da chave — o máximo que pode voltar para a tela. */
      maskedHint: string;
      message: string;
    }
  | {
      ok: false;
      provider: CrmProviderId;
      maskedHint?: string;
      error: CredentialValidationError;
    };

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  bitrix: 'Bitrix24',
  bitrix24: 'Bitrix24',
  hubspot: 'HubSpot',
};

export function providerDisplayName(provider: CrmProviderId): string {
  return PROVIDER_DISPLAY_NAMES[provider.toLowerCase()] ?? 'seu CRM';
}

function isBitrix(provider: CrmProviderId): boolean {
  const p = provider.toLowerCase();
  return p === 'bitrix' || p === 'bitrix24';
}

/** Valor secreto bruto de qualquer variante de auth (só para uso interno). */
function secretValue(auth: CrmAuthConfig): string {
  switch (auth.type) {
    case 'webhook-url':
      return auth.url;
    case 'api-key':
      return auth.apiKey;
    case 'oauth2':
      return auth.accessToken;
  }
}

/**
 * Máscara write-only (frente 05, C4): `••••` + 4 últimos do token.
 * Para webhook do Bitrix24, os 4 últimos são do segmento secreto do caminho,
 * nunca do domínio — domínio sozinho não identifica a chave.
 */
export function maskedCredentialHint(auth: CrmAuthConfig): string {
  let secret = secretValue(auth).trim();
  if (auth.type === 'webhook-url' || /^https?:\/\//i.test(secret)) {
    try {
      const segments = new URL(secret).pathname.split('/').filter(Boolean);
      secret = segments[segments.length - 1] ?? '';
    } catch {
      secret = '';
    }
  }
  return secret.length >= 4 ? `••••${secret.slice(-4)}` : '••••';
}

/**
 * Remove qualquer ocorrência do segredo (e do segmento secreto de uma URL
 * de webhook) de um texto antes de ele virar mensagem/log/detalhe de suporte.
 */
export function redactCredential(text: string, auth: CrmAuthConfig): string {
  let out = text;
  const raw = secretValue(auth).trim();
  const candidates = new Set<string>();
  if (raw) candidates.add(raw);
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      const segments = url.pathname.split('/').filter(Boolean);
      const token = segments[segments.length - 1];
      if (token) candidates.add(token);
      candidates.add(url.pathname);
    } catch {
      /* URL inválida: o valor bruto já está na lista */
    }
  }
  for (const candidate of candidates) {
    if (candidate.length >= 4) out = out.split(candidate).join('••••');
  }
  return out;
}

function makeError(
  code: CredentialValidationCode,
  provider: CrmProviderId,
): CredentialValidationError {
  const name = providerDisplayName(provider);
  switch (code) {
    case 'credencial-ausente':
      return {
        code,
        title: 'Falta a chave de acesso',
        whatHappened: `Nenhuma chave foi informada para conectar o ${name}.`,
        nextStep: 'Cole a chave gerada no seu CRM e toque em Validar conexão. Nada foi salvo ainda.',
        retryable: false,
        httpStatus: 400,
      };
    case 'formato-invalido':
      return {
        code,
        title: `Isso não parece a chave do ${name}`,
        whatHappened:
          'Geralmente é cópia incompleta, espaço no meio, ou foi colada a senha em vez da chave de acesso.',
        nextStep:
          'Confira o passo a passo ao lado, copie a chave inteira de novo e cole aqui. Não guarde senhas neste campo.',
        retryable: false,
        httpStatus: 400,
      };
    case 'credencial-recusada':
      return {
        code,
        title: `O ${name} não aceitou essa chave`,
        whatHappened:
          'A chave pode ter sido copiada incompleta, ter sido cancelada lá no CRM, ou ser de outra conta.',
        nextStep:
          'Confira se é a conta certa, gere uma chave nova com permissão de leitura e cole aqui. Nada foi salvo ainda.',
        retryable: false,
        httpStatus: 400,
      };
    case 'sem-permissao':
      return {
        code,
        title: 'Essa chave não tem permissão suficiente',
        whatHappened: `O ${name} reconheceu a chave, mas ela não pode ler os negócios, empresas e contatos.`,
        nextStep:
          'Gere a chave com um usuário administrador, marcando a leitura de negócios, empresas e contatos — ou convide quem administra o CRM.',
        retryable: false,
        httpStatus: 403,
      };
    case 'conta-nao-encontrada':
      return {
        code,
        title: `Não encontramos essa conta no ${name}`,
        whatHappened: 'O endereço informado não corresponde a uma conta ativa — pode ser conta de testes ou endereço antigo.',
        nextStep: 'Confira o endereço da conta no seu CRM e cole a chave gerada nela.',
        retryable: false,
        httpStatus: 400,
      };
    case 'limite-de-consultas':
      return {
        code,
        title: `O ${name} pediu para irmos mais devagar`,
        whatHappened: 'O limite de consultas do seu plano foi atingido por instantes. A chave não é o problema.',
        nextStep: 'Aguarde alguns minutos e toque em Validar conexão de novo. Nada foi salvo ainda.',
        retryable: true,
        httpStatus: 429,
      };
    case 'crm-indisponivel':
      return {
        code,
        title: `Não conseguimos falar com seu ${name} agora`,
        whatHappened: 'Pode ser instabilidade lá no CRM ou na conexão. Nada foi salvo ainda.',
        nextStep: 'Aguarde alguns minutos e tente de novo. Você pode fechar esta aba e continuar depois.',
        retryable: true,
        httpStatus: 502,
      };
    case 'provedor-nao-suportado':
      return {
        code,
        title: 'Esse CRM ainda não pode ser conectado',
        whatHappened: 'Ainda não temos a conexão automática para esse sistema.',
        nextStep: 'Você pode começar enviando uma planilha e conectar o CRM quando ele estiver disponível.',
        retryable: false,
        httpStatus: 400,
      };
    default:
      return {
        code: 'desconhecido',
        title: 'Não conseguimos validar agora',
        whatHappened: 'Algo inesperado aconteceu e nenhum dado foi alterado no seu CRM. Nada foi salvo ainda.',
        nextStep: 'Tente de novo. Se continuar, fale com o suporte — enviamos o contexto, sem nenhuma chave sua.',
        retryable: true,
        httpStatus: 502,
      };
  }
}

/** Host que nunca deve receber a credencial do cliente (trava anti-SSRF, frente 05 §4.6). */
function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === 'metadata.google.internal') return true;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true; // link-local / metadata de nuvem
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true;
  }
  return false;
}

export type CredentialFormatCheck =
  | { ok: true; auth: CrmAuthConfig; trimmedSpaces: boolean }
  | { ok: false; error: CredentialValidationError };

/**
 * Conferência de formato ANTES de qualquer chamada de rede: pega cópia
 * incompleta, senha colada no lugar da chave e URL perigosa sem gastar
 * consulta no CRM do cliente. Não substitui o ping real.
 *
 * Normaliza a variante de auth: o painel atual salva o Bitrix24 como
 * `apiKey` contendo a URL do webhook (observação do N06) — aqui isso vira
 * `webhook-url`, que é o que o adapter espera.
 */
export function checkCredentialFormat(
  provider: CrmProviderId,
  auth: CrmAuthConfig,
): CredentialFormatCheck {
  const raw = secretValue(auth);
  const value = typeof raw === 'string' ? raw.trim() : '';
  const trimmedSpaces = value !== raw;
  if (!value) return { ok: false, error: makeError('credencial-ausente', provider) };
  if (/\s/.test(value)) return { ok: false, error: makeError('formato-invalido', provider) };

  if (isBitrix(provider)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return { ok: false, error: makeError('formato-invalido', provider) };
    }
    // Endereço secreto do webhook de entrada: https://portal/rest/<usuário>/<chave>/
    const segments = url.pathname.split('/').filter(Boolean);
    const restIndex = segments.indexOf('rest');
    const looksLikeWebhook =
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      restIndex >= 0 &&
      /^\d+$/.test(segments[restIndex + 1] ?? '') &&
      (segments[restIndex + 2] ?? '').length >= 8;
    if (!looksLikeWebhook || isBlockedHost(url.hostname)) {
      return { ok: false, error: makeError('formato-invalido', provider) };
    }
    const normalizedUrl = value.endsWith('/') ? value : `${value}/`;
    return { ok: true, auth: { type: 'webhook-url', url: normalizedUrl }, trimmedSpaces };
  }

  // Token (HubSpot e similares): sem URL, comprimento mínimo plausível.
  // NÃO exigir prefixo específico: token de aplicativo privado e token de
  // autorização têm formatos diferentes e ambos são válidos.
  if (/^https?:\/\//i.test(value) || value.length < 10) {
    return { ok: false, error: makeError('formato-invalido', provider) };
  }
  const normalized: CrmAuthConfig =
    auth.type === 'oauth2'
      ? { ...auth, accessToken: value }
      : { type: 'api-key', apiKey: value };
  return { ok: true, auth: normalized, trimmedSpaces };
}

export interface CredentialFailureSignal {
  /** Status HTTP devolvido pelo CRM, quando conhecido. */
  status?: number;
  /** Mensagem crua do adapter/CRM — usada só para classificar, nunca exibida. */
  message?: string;
}

/**
 * Traduz a falha crua do ping para o erro tipado em pt-BR.
 * Aceita o formato atual dos adapters ("…respondeu HTTP 401", mensagem do
 * provedor) e status explícito, para a rota poder migrar sem quebrar.
 */
export function classifyCredentialFailure(
  provider: CrmProviderId,
  signal: CredentialFailureSignal,
): CredentialValidationError {
  const message = (signal.message ?? '').toLowerCase();
  const statusFromMessage = message.match(/http\s*(\d{3})/)?.[1];
  const status = signal.status ?? (statusFromMessage ? Number(statusFromMessage) : undefined);

  if (status === 401) return makeError('credencial-recusada', provider);
  if (status === 403) return makeError('sem-permissao', provider);
  if (status === 404) return makeError('conta-nao-encontrada', provider);
  if (status === 429) return makeError('limite-de-consultas', provider);
  if (status !== undefined && status >= 500) return makeError('crm-indisponivel', provider);

  if (
    /invalid (token|webhook|credential)|token inv|webhook (rejeitado|inv)|unauthorized|não autorizado|nao autorizado|falha ao autenticar|credenciais inválidas|credenciais invalidas|expired|expirad|revoked|revogad/.test(
      message,
    )
  ) {
    return makeError('credencial-recusada', provider);
  }
  if (/forbidden|permission|permiss|scope|escopo|access denied|acesso negado/.test(message)) {
    return makeError('sem-permissao', provider);
  }
  if (/rate limit|too many|limite de consultas|quota|cota/.test(message)) {
    return makeError('limite-de-consultas', provider);
  }
  if (
    /timeout|timed out|fetch failed|network|rede|econn|enotfound|eai_again|socket|aborted|indispon/.test(
      message,
    )
  ) {
    return makeError('crm-indisponivel', provider);
  }
  if (/not found|não encontrad|nao encontrad/.test(message)) {
    return makeError('conta-nao-encontrada', provider);
  }
  return makeError('desconhecido', provider);
}

export interface ValidateCredentialOptions {
  /** Teto de espera do ping; estourar vira `crm-indisponivel` (retryable). */
  timeoutMs?: number;
}

/**
 * Valida a credencial ANTES de salvar: formato → `adapter.testConnection`
 * (somente leitura, já existente) com teto de espera → resultado tipado.
 * Nunca lança por problema de credencial/rede e nunca devolve o segredo.
 */
export async function validateCredentialBeforeSave(
  provider: CrmProviderId,
  adapter: CrmAdapter | null | undefined,
  auth: CrmAuthConfig,
  options: ValidateCredentialOptions = {},
): Promise<CredentialValidationResult> {
  if (!adapter) {
    return { ok: false, provider, error: makeError('provedor-nao-suportado', provider) };
  }
  const format = checkCredentialFormat(provider, auth);
  if (!format.ok) return { ok: false, provider, error: format.error };

  const maskedHint = maskedCredentialHint(format.auth);
  const timeoutMs = options.timeoutMs ?? 10_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      adapter.testConnection(format.auth),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout ao validar credencial')), timeoutMs);
      }),
    ]);
    if (result.ok) {
      const name = providerDisplayName(provider);
      return {
        ok: true,
        provider,
        portalLabel: result.portalLabel,
        maskedHint,
        message: result.portalLabel
          ? `Conectado com a conta ${result.portalLabel} no ${name}. Confira se é a empresa certa antes de salvar.`
          : `Conexão com o ${name} validada. Pode salvar.`,
      };
    }
    return {
      ok: false,
      provider,
      maskedHint,
      error: classifyCredentialFailure(provider, { message: result.message }),
    };
  } catch (error) {
    return {
      ok: false,
      provider,
      maskedHint,
      error: classifyCredentialFailure(provider, {
        message: error instanceof Error ? error.message : String(error),
      }),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Corpo atual de `POST /api/integrations/:provider/ping` (só os campos lidos). */
export interface PingResponseBody {
  success?: boolean;
  valid?: boolean;
  code?: string;
  error?: string;
  message?: string;
  portalDomain?: string;
  provider?: string;
}

const KNOWN_CODES: ReadonlySet<string> = new Set<CredentialValidationCode>([
  'credencial-ausente',
  'formato-invalido',
  'credencial-recusada',
  'sem-permissao',
  'conta-nao-encontrada',
  'limite-de-consultas',
  'crm-indisponivel',
  'provedor-nao-suportado',
  'desconhecido',
]);

/**
 * Traduz a resposta do ping EXISTENTE para o erro tipado — é o consumo que
 * o wizard N06 faz hoje só pelo status HTTP. Se a rota passar a devolver
 * `code` tipado, ele é respeitado; senão classifica por status + texto.
 * A mensagem crua do servidor nunca é repassada para a tela.
 */
export function classifyPingResponse(
  provider: CrmProviderId,
  httpStatus: number,
  body: PingResponseBody | null | undefined,
): CredentialValidationResult {
  if (body?.success && body?.valid) {
    const name = providerDisplayName(provider);
    return {
      ok: true,
      provider,
      portalLabel: body.portalDomain,
      maskedHint: '••••',
      message: body.portalDomain
        ? `Conectado com a conta ${body.portalDomain} no ${name}. Confira se é a empresa certa antes de salvar.`
        : `Conexão com o ${name} validada. Pode salvar.`,
    };
  }
  if (body?.code && KNOWN_CODES.has(body.code)) {
    return {
      ok: false,
      provider,
      error: makeError(body.code as CredentialValidationCode, provider),
    };
  }
  // A rota atual devolve 400 para quase tudo: sem código tipado, o texto do
  // erro é o sinal mais específico; o status só entra se for conclusivo.
  const conclusiveStatus = [401, 403, 404, 429].includes(httpStatus) || httpStatus >= 500;
  return {
    ok: false,
    provider,
    error: classifyCredentialFailure(provider, {
      status: conclusiveStatus ? httpStatus : undefined,
      message: body?.error,
    }),
  };
}
