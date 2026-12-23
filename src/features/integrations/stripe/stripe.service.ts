import { env } from '../../../config/env.js';
import { AuditService } from '../../../lib/audit/audit.service.js';
import { circuitGuard } from '../../../lib/circuitGuard.js';
import { DisallowedHostError, fetchWithTimeout, HttpTimeoutError } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import {
  parseRetryAfterMs,
  retryWithBackoff,
  TransientHttpError,
} from '../../../shared/http/retryWithBackoff.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';

// api.stripe.com é destino FIXO do próprio código (não uma URL de tenant) — usa fetchWithTimeout
// com allowlist (src/lib/http.ts), não o guard de SSRF de URL de usuário/tenant
// (assertSafeExternalUrl/safeFetch), que existe para casos como o webhookUrl do Slack/Bitrix24.
const STRIPE_API_BASE = 'https://api.stripe.com';
const STRIPE_ALLOWED_HOSTS = ['api.stripe.com'];
const STRIPE_TIMEOUT_MS = 10_000;
// INTEGRATION-002 (auditoria de débito técnico): mesma estratégia de retry/backoff do Bitrix
// (callBitrix, extraída para src/shared/http/retryWithBackoff.ts) — falha de rede/timeout/429/5xx
// é recuperável e reintentada; qualquer outra resposta HTTP (2xx de sucesso, ou 4xx "de negócio"
// como 401 chave inválida/400 payload inválido) é definitiva e retorna imediatamente, sem
// consumir tentativas à toa.
const STRIPE_MAX_ATTEMPTS = 4;

// Cópia de PDF/planilha/página traz fullwidth/zero-width: tenant/conexão em variante consultavam
// fantasma, moeda/e-mail em variante iam crus à Stripe e a mesma tentativa de cobrança nas duas
// grafias gerava duas chaves de idempotência — risco de cobrança duplicada em retry. Na gestão da
// conexão, chave/whsec colados em variante falhavam na validação ou persistiam incasáveis.
function cleanCopyText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}
function cleanFreeText(value: unknown): string {
  return cleanCopyText(value).replace(/\s+/g, ' ');
}
function cleanCredential(value: unknown): string {
  return cleanCopyText(value).replace(/\s/g, '');
}
function cleanNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  const cleaned = cleanCopyText(value).replace(/\s/g, '');
  return cleaned ? Number(cleaned) : Number.NaN;
}

export interface StripeConnectionInput {
  label?: string;
  secretKey: string;
}

export interface StripeConnectionSummary {
  id: string;
  label: string;
  secretKeyLast4: string;
  createdAt: Date;
  /** Endpoint que esta organização deve cadastrar como webhook no Dashboard da Stripe
   * (Developers > Webhooks > Add endpoint) — ver BILLING-007. */
  webhookReceiverUrl: string;
  /** Nunca o valor em si — só se um `webhookSecret` já foi colado (ver setStripeWebhookSecret). */
  hasWebhookSecret: boolean;
}

// Mesma variável já usada pela URL de webhook do Bitrix24 (ver connections.ts) — o servidor não
// sabe seu próprio domínio público (proxy reverso/Render), então sem isto a URL mostrada na tela
// seria sempre um caminho relativo/localhost, inútil pra colar no Dashboard da Stripe.
function buildWebhookReceiverUrl(connectionId: string): string {
  const base = cleanCopyText(env.PUBLIC_BASE_URL).replace(/\/$/, '');
  return `${base}/api/integrations/stripe/webhook/${cleanCopyText(connectionId)}`;
}

function toSummary(conn: {
  id: string;
  label: string;
  secretKey: string;
  webhookSecret: string | null;
  createdAt: Date;
}): StripeConnectionSummary {
  const id = cleanCopyText(conn.id);
  return {
    id,
    label: cleanFreeText(conn.label) || 'Stripe',
    secretKeyLast4: cleanCredential(conn.secretKey).slice(-4),
    createdAt: conn.createdAt,
    webhookReceiverUrl: buildWebhookReceiverUrl(id),
    hasWebhookSecret: Boolean(cleanCredential(conn.webhookSecret)),
  };
}

async function stripeRequest(
  secretKey: string,
  path: string,
  init: { method?: string; body?: URLSearchParams; idempotencyKey?: string } = {},
): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
  // MEL-42: circuit breaker compartilhado (src/lib/circuitGuard.ts) — falhas de provedor
  // (rede/timeout/429/5xx após esgotar o retry acima) abrem o circuito 'stripe' e as chamadas
  // seguintes falham rápido com CircuitOpenError. Respostas HTTP "de negócio" (4xx como 401 de
  // chave inválida) retornam normalmente e contam como sucesso — o provedor está saudável,
  // o problema é a credencial, não a disponibilidade da API.
  const res = await circuitGuard.execute('stripe', () =>
    retryWithBackoff(
      async () => {
        let response: Response;
        try {
          response = await fetchWithTimeout(
            `${STRIPE_API_BASE}${path}`,
            {
              method: init.method ?? 'GET',
              headers: {
                Authorization: `Bearer ${cleanCredential(secretKey)}`,
                ...(init.body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
                // INTEGRATION-001 (auditoria de débito técnico, HIGH/P1 financeiro): sem este header
                // a Stripe trata cada requisição como uma cobrança nova — um retry de rede (timeout
                // esperando a resposta, mas a cobrança já foi processada do lado da Stripe) ou um
                // duplo clique no caller vira uma SEGUNDA cobrança real no cartão do cliente. Só é
                // enviado quando `idempotencyKey` é passado explicitamente (hoje só
                // createStripeCharge o faz) — ver ali a justificativa completa de como essa chave
                // precisa ser gerada e mantida estável entre tentativas (inclusive entre as
                // tentativas do retry abaixo — o mesmo header vai em toda tentativa desta mesma
                // chamada, nunca um valor novo por tentativa).
                ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey } : {}),
              },
              body: init.body,
            },
            STRIPE_TIMEOUT_MS,
            STRIPE_ALLOWED_HOSTS,
          );
        } catch (err) {
          // DisallowedHostError nunca é transiente (bug de configuração, não vai se resolver numa
          // próxima tentativa). HttpTimeoutError e qualquer outra falha de rede (DNS, conexão
          // recusada) são recuperáveis — mesma classificação de attemptBitrixCall.
          if (err instanceof DisallowedHostError) throw err;
          if (err instanceof HttpTimeoutError) {
            throw new TransientHttpError(
              `Tempo limite esgotado ao comunicar com o Stripe (timeout ${STRIPE_TIMEOUT_MS / 1000}s).`,
              undefined,
              undefined,
              err,
            );
          }
          throw new TransientHttpError(
            'Falha de rede ao comunicar com o Stripe.',
            undefined,
            undefined,
            err,
          );
        }
        if (response.status === 429) {
          throw new TransientHttpError(
            'Stripe aplicou limite de chamadas (HTTP 429).',
            429,
            parseRetryAfterMs(response) ?? undefined,
          );
        }
        if (response.status >= 500) {
          throw new TransientHttpError(
            `Stripe respondeu com erro de servidor (HTTP ${response.status}).`,
            response.status,
          );
        }
        // Qualquer outra resposta (2xx de sucesso, ou 4xx "de negócio" como 401/400) é definitiva —
        // retorna direto pro chamador interpretar, sem consumir mais tentativas.
        return response;
      },
      { label: 'stripe', maxAttempts: STRIPE_MAX_ATTEMPTS },
    ),
  );
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, json };
}

/** Lista as conexões Stripe desta organização (nunca expõe a secretKey em texto puro). */
export async function listStripeConnections(
  organizationId: string,
): Promise<StripeConnectionSummary[]> {
  const cleanOrganizationId = cleanCopyText(organizationId);
  if (!cleanOrganizationId) return [];
  const connections = await prisma.stripeConnection.findMany({
    where: { organizationId: cleanOrganizationId },
    orderBy: { createdAt: 'desc' },
  });
  const seen = new Set<string>();
  return connections.map(toSummary).filter((summary) => {
    if (!summary.id || seen.has(summary.id)) return false;
    seen.add(summary.id);
    return true;
  });
}

/**
 * Cadastra uma conexão Stripe — valida a secretKey de verdade contra a API do Stripe (GET
 * /v1/balance, endpoint que não consome nenhum recurso do plano) ANTES de persistir. Mesma
 * honestidade de connect3CX/testWebhook (Bitrix24): nunca aceita e grava uma credencial sem provar
 * que ela funciona.
 */
export async function connectStripe(
  organizationId: string,
  input: StripeConnectionInput,
): Promise<StripeConnectionSummary> {
  const cleanOrganizationId = cleanCopyText(organizationId);
  if (!cleanOrganizationId) {
    throw new AppError('Organização não informada.', 400);
  }
  const secretKey = cleanCredential(input.secretKey);
  if (!secretKey) {
    throw new AppError('Informe a chave secreta da API do Stripe.', 400);
  }
  // Chave publicável (pk_) colada por engano nunca deve ser persistida como credencial:
  // ela não cobra nada e o erro só apareceria depois, como falso "conectado".
  if (!/^(sk|rk)_(test|live)_/.test(secretKey)) {
    throw new AppError(
      'Chave inválida — informe a chave secreta (sk_...) ou restrita (rk_...) da Stripe, não a publicável (pk_...).',
      400,
    );
  }

  const check = await stripeRequest(secretKey, '/v1/balance');
  if (!check.ok) {
    const message =
      (check.json.error as { message?: string } | undefined)?.message ??
      `Stripe respondeu HTTP ${check.status}`;
    throw new AppError(`Chave secreta do Stripe inválida ou sem permissão: ${message}`, 401);
  }

  // Mesma chave já conectada neste tenant: duplicar criaria duas conexões indistinguíveis
  // e webhook/segredo ambíguos. Recusa antes de persistir.
  const existing = await prisma.stripeConnection.findMany({ where: { organizationId } });
  if (existing.some((c: { secretKey: string }) => c.secretKey === secretKey)) {
    throw new AppError('Esta chave Stripe já está conectada nesta organização.', 409);
  }

  const connection = await prisma.stripeConnection.create({
    data: {
      organizationId: cleanOrganizationId,
      label: cleanFreeText(input.label) || 'Stripe',
      secretKey,
    },
  });

  logger.info(
    { organizationId: cleanOrganizationId, connectionId: cleanCopyText(connection.id) },
    '[stripe] Conexão Stripe cadastrada com sucesso',
  );

  return toSummary(connection);
}

/** Remove uma conexão Stripe (deleteMany já escopado por organizationId — nunca apaga de outro tenant). */
export async function disconnectStripe(
  organizationId: string,
  connectionId: string,
): Promise<void> {
  const removed = await prisma.stripeConnection.deleteMany({
    where: { id: connectionId, organizationId },
  });
  // deleteMany de outro tenant/inexistente retorna count 0: responder sucesso seria
  // falso sucesso de desconexão (a conexão do outro tenant continua ativa).
  if (removed.count === 0) {
    throw new AppError('Conexão Stripe não encontrada para esta organização.', 404);
  }
  logger.info({ organizationId, connectionId }, '[stripe] Conexão Stripe removida');
  const cleanOrganizationId = cleanCopyText(organizationId);
  const cleanConnectionId = cleanCopyText(connectionId);
  if (!cleanOrganizationId || !cleanConnectionId) return;
  await prisma.stripeConnection.deleteMany({
    where: { id: cleanConnectionId, organizationId: cleanOrganizationId },
  });
  logger.info(
    { organizationId: cleanOrganizationId, connectionId: cleanConnectionId },
    '[stripe] Conexão Stripe removida',
  );
}

/**
 * Grava (ou substitui) o segredo de assinatura do webhook de ENTRADA (BILLING-007) — diferente de
 * regenerateWebhookSecret do Bitrix, este valor NÃO é gerado por nós: a pessoa cria o endpoint no
 * Dashboard da Stripe apontando para `webhookReceiverUrl` (ver toSummary/connectStripe acima) e
 * cola aqui o `whsec_...` que a própria Stripe gera na hora. Comparado contra o header
 * `Stripe-Signature` de cada entrega (ver stripe.webhook.ts) antes de aceitar qualquer payload.
 */
export async function setStripeWebhookSecret(
  organizationId: string,
  connectionId: string,
  rawWebhookSecret: unknown,
): Promise<StripeConnectionSummary> {
  const cleanOrganizationId = cleanCopyText(organizationId);
  const cleanConnectionId = cleanCopyText(connectionId);
  const webhookSecret = cleanCredential(rawWebhookSecret);
  if (!webhookSecret.startsWith('whsec_') || webhookSecret.length <= 'whsec_'.length) {
    throw new AppError(
      'Segredo de assinatura inválido — cole o valor "whsec_..." mostrado pela Stripe ao criar o endpoint do webhook.',
      400,
    );
  }

  if (!cleanOrganizationId || !cleanConnectionId) {
    throw new AppError('Conexão Stripe não encontrada.', 404);
  }
  const connection = await prisma.stripeConnection.findFirst({
    where: { id: cleanConnectionId, organizationId: cleanOrganizationId },
  });
  if (!connection) throw new AppError('Conexão Stripe não encontrada.', 404);

  if (connection.webhookSecret === webhookSecret) {
    // Mesmo segredo: no-op honesto, sem gravar nem auditar uma "alteração" que não houve.
    return toSummary(connection);
  }

  const updated = await prisma.stripeConnection.update({
    where: { id: connectionId, organizationId },
    where: { id: connection.id },
    data: { webhookSecret },
  });

  await AuditService.log({
    action: 'UPDATE',
    entity: 'StripeConnection',
    entityId: cleanConnectionId,
    tenantId: cleanOrganizationId,
    afterState: { webhookSecretConfigured: true },
  });
  logger.info(
    { organizationId: cleanOrganizationId, connectionId: cleanConnectionId },
    '[stripe] Segredo do webhook de entrada configurado',
  );

  return toSummary(updated);
}

/** Testa a comunicação com a API do Stripe — resultado honesto (nunca sucesso fabricado), mesmo
 * espírito de test3CXConnection. */
export async function testStripeConnection(
  organizationId: string,
  connectionId: string,
): Promise<{ success: boolean; message: string }> {
  const cleanOrganizationId = cleanCopyText(organizationId);
  const cleanConnectionId = cleanCopyText(connectionId);
  if (!cleanOrganizationId || !cleanConnectionId) {
    throw new AppError('Conexão Stripe não encontrada.', 404);
  }
  const connection = await prisma.stripeConnection.findFirst({
    where: { id: cleanConnectionId, organizationId: cleanOrganizationId },
  });
  if (!connection) throw new AppError('Conexão Stripe não encontrada.', 404);

  try {
    const check = await stripeRequest(connection.secretKey, '/v1/balance');
    logger.info(
      { organizationId: cleanOrganizationId, connectionId: cleanConnectionId, ok: check.ok },
      '[stripe] Teste de comunicação realizado',
    );
    return {
      success: check.ok,
      message: check.ok
        ? 'Chave da API do Stripe válida e respondendo normalmente.'
        : `Stripe respondeu com erro (HTTP ${check.status}).`,
    };
  } catch (err) {
    logger.warn(
      { err, organizationId: cleanOrganizationId, connectionId: cleanConnectionId },
      '[stripe] Falha ao testar comunicação',
    );
    return { success: false, message: 'Não foi possível comunicar com a API do Stripe.' };
  }
}

export interface StripeChargeInput {
  amountCents: number;
  currency: string;
  customerEmail: string;
  description?: string;
  /** Quando informado, confirma a cobrança de fato (payment_method já tokenizado no lado do
   * cliente/checkout) — sem isto, o PaymentIntent é criado mas fica `requires_payment_method`
   * (Stripe nunca cobra sem um método de pagamento anexado e confirmado; nunca fabricamos um
   * status "succeeded" que não veio de verdade da API — mesma honestidade de make3CXCall). */
  paymentMethodId?: string;
  /**
   * INTEGRATION-001 (auditoria de débito técnico, HIGH/P1 financeiro): identificador estável da
   * TENTATIVA lógica de cobrança — não da requisição HTTP individual. Obrigatório porque este
   * fluxo não tem hoje nenhum registro em banco criado ANTES da chamada à Stripe (não existe
   * Invoice/Order local para esta cobrança) de onde derivar um id interno estável; sem um valor
   * fornecido pelo chamador, cada retry geraria uma chave nova e a proteção de idempotência da
   * Stripe nunca entraria em ação.
   *
   * Quem gera e possui o ciclo de vida desta chave é o CHAMADOR (rota/cliente que inicia a
   * cobrança), não este serviço — um valor gerado aqui dentro de createStripeCharge não resolveria
   * nada, porque um retry real (timeout esperando a resposta desta função, ou o usuário clicando
   * "tentar novamente" depois de um erro de rede) é uma NOVA chamada a esta função, com um novo
   * valor a cada vez. Regra para quem chama: gere um valor (ex.: `crypto.randomUUID()`) UMA vez
   * por ação do usuário/tentativa de cobrança, guarde-o (estado do componente, coluna de um
   * pedido/fatura local etc.) e reenvie o MESMO valor em qualquer retry dessa mesma tentativa —
   * nunca gere um novo valor num retry, e nunca reutilize um valor antigo para uma cobrança
   * genuinamente nova (isso faria a Stripe devolver o resultado da cobrança antiga em vez de
   * criar uma nova).
   */
  idempotencyKey: string;
}

export interface StripeChargeResult {
  paymentId: string;
  amountCents: number;
  /** Valor efetivamente recebido/capturado (`amount_received`); pode ser menor que
   * `amountCents` em captura parcial — conciliação deve olhar para este campo. */
  amountReceivedCents: number;
  /** Metadata gravada na criação (organizationId/stripeConnectionId) — prova de tenant. */
  metadata: Record<string, string>;
  livemode: boolean | null;
  currency: string;
  status: string;
  createdAt: string;
}

function assertChargeLivemode(secretKey: string, charge: StripeChargeResult): StripeChargeResult {
  // Cobrança live lida com chave test (ou o inverso) não é verdade financeira desta
  // conexão: erro explícito em vez de conciliar/testemunhar o ambiente errado.
  const keyLivemode = /^(sk|rk)_live_/.test(secretKey);
  if (charge.livemode !== null && charge.livemode !== keyLivemode) {
    throw new AppError(
      'Cobrança Stripe de ambiente divergente da conexão (test/live) — operação recusada.',
      502,
    );
  }
  return charge;
}

function parsePaymentIntent(json: Record<string, unknown>): StripeChargeResult {
  const created = cleanNumber(json.created);
  return {
    paymentId: String(json.id ?? ''),
    amountCents: Number(json.amount ?? 0),
    amountReceivedCents: Number(json.amount_received ?? json.amount ?? 0),
    metadata:
      json.metadata && typeof json.metadata === 'object'
        ? (json.metadata as Record<string, string>)
        : {},
    livemode: typeof json.livemode === 'boolean' ? json.livemode : null,
    currency: String(json.currency ?? '').toUpperCase(),
    status: String(json.status ?? 'unknown'),
    createdAt: json.created
      ? new Date(Number(json.created) * 1000).toISOString()
      : new Date().toISOString(),
    paymentId: cleanCopyText(json.id),
    amountCents: cleanNumber(json.amount) || 0,
    currency: cleanCopyText(json.currency).toUpperCase(),
    status: cleanCopyText(json.status) || 'unknown',
    createdAt:
      Number.isFinite(created) && created > 0
        ? new Date(created * 1000).toISOString()
        : new Date().toISOString(),
  };
}

/** Cria um PaymentIntent real no Stripe. Só fica `succeeded` quando a Stripe de fato confirma a
 * cobrança (paymentMethodId informado e válido) — nunca inventa um status. */
export async function createStripeCharge(
  organizationId: string,
  connectionId: string,
  input: StripeChargeInput,
): Promise<StripeChargeResult> {
  const cleanOrganizationId = cleanCopyText(organizationId);
  const cleanConnectionId = cleanCopyText(connectionId);
  const connection = await prisma.stripeConnection.findFirst({
    where: { id: cleanConnectionId, organizationId: cleanOrganizationId },
  });
  if (!connection) throw new AppError('Conexão Stripe não encontrada.', 404);

  // Sem arredondamento silencioso: centavo fracionado é erro do chamador, não um valor
  // que possamos "ajeitar" — cobrar valor diferente do pretendido é falso sucesso.
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new AppError('Valor da cobrança deve ser um inteiro maior que zero (em centavos).', 400);
  }
  if (!/^[A-Za-z]{3}$/.test(input.currency?.trim() ?? '')) {
    throw new AppError('Moeda inválida — esperado código ISO de 3 letras (ex.: BRL).', 400);
  }
  // Moedas zero-decimal na Stripe (JPY, KRW etc.) cobram em unidade inteira, não em
  // centavos: aceitar aqui cobraria 100x o valor pretendido. Recusa explícita até o
  // modelo de valor suportar a moeda.
  if (
    [
      'BIF',
      'CLP',
      'DJF',
      'GNF',
      'JPY',
      'KMF',
      'KRW',
      'MGA',
      'PYG',
      'RWF',
      'UGX',
      'VND',
      'VUV',
      'XAF',
      'XOF',
      'XPF',
    ].includes(input.currency.trim().toUpperCase())
  ) {
    throw new AppError(
      'Moeda zero-decimal ainda não suportada — cobrança recusada para não cobrar 100x o valor.',
      400,
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.customerEmail?.trim() ?? '')) {
    throw new AppError('E-mail do cliente inválido para o recibo da cobrança.', 400);
  const amountCents = cleanNumber(input.amountCents);
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    throw new AppError('Valor da cobrança deve ser maior que zero (em centavos).', 400);
  }

  // INTEGRATION-001: nunca deixar a chave de idempotência ser opcional na prática — sem ela, um
  // retry de rede ou duplo clique no chamador cria uma segunda cobrança real (ver justificativa em
  // StripeChargeInput.idempotencyKey). Limite de 255 caracteres é o próprio limite da Stripe para
  // o header Idempotency-Key.
  const idempotencyKey = cleanCopyText(input.idempotencyKey);
  if (!idempotencyKey) {
    throw new AppError(
      'idempotencyKey é obrigatório para criar uma cobrança — gere um valor estável por tentativa de cobrança (ex.: crypto.randomUUID()) e reenvie o mesmo valor em qualquer retry.',
      400,
    );
  }
  if (idempotencyKey.length > 255) {
    throw new AppError('idempotencyKey excede o limite de 255 caracteres aceito pela Stripe.', 400);
  }

  const body = new URLSearchParams();
  body.append('amount', String(input.amountCents));
  // Vínculo de tenant na própria Stripe: webhook/conciliação conseguem provar a qual
  // organização/conexão a cobrança pertence, em vez de confiar só em valor/moeda.
  body.append('metadata[organizationId]', organizationId);
  body.append('metadata[stripeConnectionId]', connectionId);
  body.append('currency', input.currency.toLowerCase());
  body.append('receipt_email', input.customerEmail);
  if (input.description) body.append('description', input.description);
  if (input.paymentMethodId) {
    if (!/^pm_[A-Za-z0-9]+$/.test(input.paymentMethodId)) {
      throw new AppError('paymentMethodId inválido — esperado o formato "pm_..." da Stripe.', 400);
    }
    body.append('payment_method', input.paymentMethodId);
  body.append('amount', String(Math.round(amountCents)));
  body.append('currency', cleanCopyText(input.currency).toLowerCase());
  body.append('receipt_email', cleanCopyText(input.customerEmail).toLowerCase());
  const description = cleanFreeText(input.description);
  if (description) body.append('description', description);
  const paymentMethodId = cleanCopyText(input.paymentMethodId);
  if (paymentMethodId) {
    body.append('payment_method', paymentMethodId);
    body.append('confirm', 'true');
  }

  const res = await stripeRequest(connection.secretKey, '/v1/payment_intents', {
    method: 'POST',
    body,
    idempotencyKey,
  });

  if (!res.ok) {
    const message =
      (res.json.error as { message?: string } | undefined)?.message ?? 'erro desconhecido';
    logger.warn(
      { organizationId: cleanOrganizationId, connectionId: cleanConnectionId, message },
      '[stripe] Falha ao criar cobrança',
    );
    throw new AppError(`Falha ao criar cobrança no Stripe: ${message}`, 502);
  }

  logger.info(
    {
      organizationId: cleanOrganizationId,
      connectionId: cleanConnectionId,
      paymentId: res.json.id,
      status: res.json.status,
    },
    '[stripe] PaymentIntent criado',
  );

  return assertChargeLivemode(connection.secretKey, parsePaymentIntent(res.json));
}

// CodeQL (achado real, PR #454): "server-side request forgery" — `paymentId` (route param de
// GET /connections/:connectionId/charges/:paymentId, texto livre do chamador) era interpolado
// direto no path da URL da API do Stripe. A concatenação sobre STRIPE_API_BASE fixo já impede
// trocar o HOST de destino, e `STRIPE_ALLOWED_HOSTS` em fetchWithTimeout confere isso em runtime
// — mas nenhum dos dois valida o FORMATO do id antes de compor a URL, então um paymentId malicioso
// ainda podia injetar segmentos de path extras na chamada real ao Stripe. IDs de PaymentIntent do
// Stripe são sempre "pi_" + alfanumérico; validar isso antes de montar a URL fecha a cadeia de
// taint na origem, sem depender só do allowlist de host.
const STRIPE_PAYMENT_INTENT_ID = /^pi_[A-Za-z0-9]+$/;

/** Consulta o status real de um PaymentIntent já criado. */
export async function getStripeCharge(
  organizationId: string,
  connectionId: string,
  paymentId: string,
): Promise<StripeChargeResult | null> {
  const cleanPaymentId = cleanCopyText(paymentId);
  if (!STRIPE_PAYMENT_INTENT_ID.test(cleanPaymentId)) {
    throw new AppError('Id de cobrança inválido — esperado o formato "pi_..." do Stripe.', 400);
  }

  const connection = await prisma.stripeConnection.findFirst({
    where: { id: cleanCopyText(connectionId), organizationId: cleanCopyText(organizationId) },
  });
  if (!connection) throw new AppError('Conexão Stripe não encontrada.', 404);

  const res = await stripeRequest(connection.secretKey, `/v1/payment_intents/${paymentId}`);
  // Só 404 é "não existe". Chave inválida/sem permissão (401/403) mascarada como null
  // virava "cobrança não encontrada" na conciliação — falso diagnóstico operacional.
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new AppError(
      `Stripe recusou a consulta da cobrança (HTTP ${res.status}) — verifique a conexão/chave.`,
      502,
    );
  }
  return assertChargeLivemode(connection.secretKey, parsePaymentIntent(res.json));
  const res = await stripeRequest(connection.secretKey, `/v1/payment_intents/${cleanPaymentId}`);
  if (!res.ok) return null;
  return parsePaymentIntent(res.json);
}
