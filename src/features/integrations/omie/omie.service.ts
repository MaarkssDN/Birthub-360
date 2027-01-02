import { createHash } from 'node:crypto';
import { circuitGuard } from '../../../lib/circuitGuard.js';
import { isValidCnpj } from '../../../lib/cnpj.js';
import { DisallowedHostError, fetchWithTimeout, HttpTimeoutError } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import {
  parseRetryAfterMs,
  retryWithBackoff,
  TransientHttpError,
} from '../../../shared/http/retryWithBackoff.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';

// app.omie.com.br é destino FIXO do próprio código (não uma URL de tenant) — usa fetchWithTimeout
// com allowlist (src/lib/http.ts), mesma observação de stripe.service.ts.
const OMIE_API_BASE = 'https://app.omie.com.br';
const OMIE_ALLOWED_HOSTS = ['app.omie.com.br'];
const OMIE_TIMEOUT_MS = 15_000;
// INTEGRATION-002: mesma estratégia de retry/backoff do Bitrix/Stripe (src/shared/http/
// retryWithBackoff.ts) — rede/timeout/429/5xx é recuperável; qualquer resposta HTTP (mesmo um
// erro "de negócio" no corpo, tipo faultstring de credencial inválida) é definitiva.
const OMIE_MAX_ATTEMPTS = 4;

export interface OmieConnectionInput {
  label?: string;
  appKey: string;
  appSecret: string;
}

export interface OmieConnectionSummary {
  id: string;
  label: string;
  appKeyLast4: string;
  createdAt: Date;
}

function toSummary(conn: {
  id: string;
  label: string;
  appKey: string;
  createdAt: Date;
}): OmieConnectionSummary {
  return {
    id: conn.id,
    label: conn.label,
    appKeyLast4: conn.appKey.slice(-4),
    createdAt: conn.createdAt,
  };
}

interface OmieResponse {
  faultstring?: string;
  faultcode?: string | number;
  [key: string]: unknown;
}

interface OmieFault {
  faultstring: string | null;
  faultcode: string | null;
}

/**
 * E2: presença de `faultstring` OU `faultcode` não vazios é erro de negócio/credencial.
 * Antes só `faultstring` decidia — um `faultcode` isolado era tratado como sucesso.
 * Sem exceção inventada para código "de sucesso": se o contrato real mostrar um, a regra
 * muda com evidência registrada.
 */
function omieFault(res: OmieResponse): OmieFault | null {
  const faultstring =
    typeof res.faultstring === 'string' && res.faultstring.trim() ? res.faultstring.trim() : null;
  const rawCode = res.faultcode;
  const faultcode =
    (typeof rawCode === 'string' && rawCode.trim()) || typeof rawCode === 'number'
      ? String(rawCode).trim()
      : null;
  return faultstring || faultcode ? { faultstring, faultcode } : null;
}

function faultMessage(fault: OmieFault): string {
  if (!fault.faultstring) {
    return `Omie retornou faultcode ${fault.faultcode} sem faultstring.`;
  }
  // Mensagem do provedor é ecoada ao operador/log: mascarar PII que ela possa
  // conter (e-mail, documento, telefone) e limitar o tamanho.
  const sanitized = fault.faultstring
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g, '[cnpj]')
    .replace(/\d{3}\.\d{3}\.\d{3}-\d{2}/g, '[cpf]')
    .replace(/\b\d{10,14}\b/g, '[numero]')
    .slice(0, 300);
  return sanitized;
}

/**
 * E4: validação de dígito verificador de CPF (algoritmo oficial). Não há validador
 * canônico de CPF em src/lib/src/shared (CNPJ reusa `isValidCnpj`); promover esta
 * função para `src/lib/cpf.ts` é decisão do dono de lib via Agente 00 — dívida registrada.
 */
function isValidCpfDigits(digits: string): boolean {
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const checkDigit = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(digits[i]) * (length + 1 - i);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return checkDigit(9) === Number(digits[9]) && checkDigit(10) === Number(digits[10]);
}

/**
 * Chamada JSON-RPC genérica da API do Omie (documentado como "call" + app_key/app_secret + param
 * — mesmo formato usado por toda a API do Omie, não específico de um endpoint). Erros de
 * credencial/negócio vêm com HTTP 200 e um corpo `{faultstring, faultcode}` — nunca um HTTP de
 * erro — por isso o parsing de erro abaixo lê o corpo mesmo quando `res.ok` é true.
 */
async function callOmieRpc(
  appKey: string,
  appSecret: string,
  endpoint: string,
  call: string,
  param: Record<string, unknown>,
  options: { idempotent?: boolean } = {},
): Promise<OmieResponse> {
  // MEL-42: circuit breaker compartilhado (src/lib/circuitGuard.ts) — falhas de provedor
  // (rede/timeout/429/5xx após esgotar o retry) abrem o circuito 'omie' e as chamadas seguintes
  // falham rápido com CircuitOpenError. `faultstring` no corpo (erro de negócio/credencial) é
  // retornado normalmente e conta como sucesso — provedor alcançável.
  // Circuito por credencial (hash da app_key, nunca a chave): a falha de um tenant
  // não pode abrir o circuito e bloquear os demais tenants do Omie.
  const circuitKey = `omie:${createHash('sha256').update(appKey).digest('hex').slice(0, 16)}`;
  const res = await circuitGuard.execute(circuitKey, () =>
    retryWithBackoff(
      async () => {
        let response: Response;
        try {
          response = await fetchWithTimeout(
            `${OMIE_API_BASE}${endpoint}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                call,
                app_key: appKey,
                app_secret: appSecret,
                param: [param],
              }),
            },
            OMIE_TIMEOUT_MS,
            OMIE_ALLOWED_HOSTS,
          );
        } catch (err: any) {
          if (err instanceof DisallowedHostError) throw err;
          if (err instanceof HttpTimeoutError) {
            throw new TransientHttpError(
              `Tempo limite esgotado ao comunicar com o Omie (timeout ${OMIE_TIMEOUT_MS / 1000}s).`,
              undefined,
              undefined,
              err,
            );
          }
          throw new TransientHttpError(
            'Falha de rede ao comunicar com o Omie.',
            undefined,
            undefined,
            err,
          );
        }
        if (response.status === 429) {
          throw new TransientHttpError(
            'Omie aplicou limite de chamadas (HTTP 429).',
            429,
            parseRetryAfterMs(response) ?? undefined,
          );
        }
        if (response.status >= 500) {
          throw new TransientHttpError(
            `Omie respondeu com erro de servidor (HTTP ${response.status}).`,
            response.status,
          );
        }
        return response;
      },
      // Chamada não-idempotente (IncluirCliente): timeout/5xx é ambíguo — o cliente
      // pode ter sido criado. Retentar às cegas duplica/gera erro confuso; uma única
      // tentativa e o operador decide (documento duplicado retorna fault real).
      { label: 'omie', maxAttempts: options.idempotent === false ? 1 : OMIE_MAX_ATTEMPTS },
    ),
  );

  if (!res.ok) {
    throw new AppError(`Omie respondeu HTTP ${res.status} ao chamar ${call}.`, 502);
  }
  // Verdade de estado: HTTP 200 com corpo não-JSON (ex.: página HTML de proxy/manutenção)
  // ou JSON que não é objeto NÃO é confirmação do Omie. Antes, o catch convertia isso em
  // `{}` sem faultstring — connectOmie persistia credencial não validada e
  // testOmieConnection reportava sucesso fabricado.
  const json: unknown = await res.json().catch(() => null);
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new AppError(
      `Omie respondeu HTTP ${res.status} com corpo inválido ao chamar ${call} — sucesso não confirmado.`,
      502,
    );
  }
  return json as OmieResponse;
}

/** Lista as conexões Omie desta organização (nunca expõe appKey/appSecret em texto puro). */
export async function listOmieConnections(
  organizationId: string,
): Promise<OmieConnectionSummary[]> {
  const connections = await prisma.omieConnection.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
  });
  return connections.map(toSummary);
}

/**
 * Cadastra uma conexão Omie — valida appKey/appSecret de verdade contra a API do Omie
 * (ListarClientes com 1 registro, chamada de leitura barata) ANTES de persistir. Mesma honestidade
 * de connectStripe/connect3CX: nunca aceita e grava uma credencial sem provar que funciona.
 */
export async function connectOmie(
  organizationId: string,
  input: OmieConnectionInput,
): Promise<OmieConnectionSummary> {
  const appKey = input.appKey?.trim();
  const appSecret = input.appSecret?.trim();
  if (!appKey || !appSecret) {
    throw new AppError('Informe a Chave de Integração (App Key) e o App Secret do Omie.', 400);
  }

  const check = await callOmieRpc(appKey, appSecret, '/api/v1/geral/clientes/', 'ListarClientes', {
    pagina: 1,
    registros_por_pagina: 1,
    apenas_importado_api: 'N',
  });
  const connectFault = omieFault(check);
  if (connectFault) {
    throw new AppError(`Credenciais do Omie inválidas: ${faultMessage(connectFault)}`, 401);
  }

  // Idempotência do connect (58 ELISA): repetir o cadastro com a mesma appKey no
  // mesmo tenant (duplo clique, retry do operador após timeout ambíguo) criava uma
  // segunda conexão idêntica — schema só tem @@index([organizationId]), sem unique.
  // A comparação é em memória sobre as conexões do tenant porque appKey é cifrada
  // em repouso (extensão Prisma decifra na leitura; igualdade no banco não casa).
  // Repetição atualiza label/appSecret (rotação de segredo) e devolve o mesmo id.
  // Residual: connects verdadeiramente concorrentes ainda podem duplicar — fechar
  // exige índice único cego no schema (dono Pietro 11), fora deste veículo.
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  const existing = (
    await prisma.omieConnection.findMany({ where: { organizationId } })
  ).find((conn) => conn.appKey === appKey);
  if (existing) {
    const updated = await prisma.omieConnection.update({
      where: { id: existing.id },
      data: { label: label || existing.label, appSecret },
    });
    logger.info(
      { organizationId, connectionId: updated.id },
      '[omie] Conexão Omie já existia para esta appKey — atualizada sem duplicar',
    );
    return toSummary(updated);
  }

  const connection = await prisma.omieConnection.create({
    data: {
      organizationId,
      label: label || 'Omie',
      appKey,
      appSecret,
    },
  });

  logger.info(
    { organizationId, connectionId: connection.id },
    '[omie] Conexão Omie cadastrada com sucesso',
  );

  return toSummary(connection);
}

/** Remove uma conexão Omie (deleteMany já escopado por organizationId — nunca apaga de outro tenant). */
export async function disconnectOmie(organizationId: string, connectionId: string): Promise<void> {
  const { count } = await prisma.omieConnection.deleteMany({
    where: { id: connectionId, organizationId },
  });
  // Verdade de estado: count 0 = conexão inexistente ou de outro tenant — nunca
  // responder sucesso nem logar remoção que não aconteceu.
  if (count === 0) throw new AppError('Conexão Omie não encontrada.', 404);
  logger.info({ organizationId, connectionId }, '[omie] Conexão Omie removida');
}

/** Testa a comunicação com a API do Omie — resultado honesto (nunca sucesso fabricado), mesmo
 * espírito de test3CXConnection/testStripeConnection. */
export async function testOmieConnection(
  organizationId: string,
  connectionId: string,
): Promise<{ success: boolean; message: string }> {
  const connection = await prisma.omieConnection.findFirst({
    where: { id: connectionId, organizationId },
  });
  if (!connection) throw new AppError('Conexão Omie não encontrada.', 404);

  try {
    const check = await callOmieRpc(
      connection.appKey,
      connection.appSecret,
      '/api/v1/geral/clientes/',
      'ListarClientes',
      { pagina: 1, registros_por_pagina: 1, apenas_importado_api: 'N' },
    );
    const testFault = omieFault(check);
    const ok = !testFault;
    logger.info({ organizationId, connectionId, ok }, '[omie] Teste de comunicação realizado');
    return {
      success: ok,
      message: ok
        ? 'Credenciais do Omie válidas e API respondendo normalmente.'
        : `Omie respondeu com erro: ${faultMessage(testFault)}`,
    };
  } catch (err: any) {
    logger.warn({ err, organizationId, connectionId }, '[omie] Falha ao testar comunicação');
    return { success: false, message: 'Não foi possível comunicar com a API do Omie.' };
  }
}

export interface OmieCustomerInput {
  name: string;
  cnpjOrCpf: string;
  email?: string;
  /** Telefone completo com DDD (ex.: "11987654321") — Omie exige DDD e número separados; quando o
   * valor tem 10-11 dígitos os 2 primeiros são tratados como DDD, senão é enviado sem DDD (gap
   * real: o formato exato esperado pelo Omie para números fora do padrão BR não foi validado
   * contra uma conta real nesta implementação — mesma ressalva já registrada em
   * threecx.service.ts/make3CXCall para o contrato de API não verificado ao vivo). */
  phone?: string;
}

export interface OmieCustomerResult {
  id: string;
  externalId: string;
  /** Eco da entrada (o Omie não devolve o nome nesta chamada) — não é confirmação do provedor. */
  name: string;
  /** Documento normalizado (só dígitos), como enviado ao Omie. */
  cnpjOrCpf: string;
}

/**
 * Cria um cliente real no Omie via IncluirCliente. Apesar do nome histórico, NÃO é upsert:
 * não consulta nem altera cliente existente — documento duplicado retorna o erro real do
 * Omie. Sucesso só com `codigo_cliente_omie` válido na resposta (E3).
 */
export async function upsertOmieCustomer(
  organizationId: string,
  connectionId: string,
  input: OmieCustomerInput,
): Promise<OmieCustomerResult> {
  const connection = await prisma.omieConnection.findFirst({
    where: { id: connectionId, organizationId },
  });
  if (!connection) throw new AppError('Conexão Omie não encontrada.', 404);

  if (!input.name?.trim() || !input.cnpjOrCpf?.trim()) {
    throw new AppError('Nome e CNPJ/CPF são obrigatórios para cadastrar um cliente no Omie.', 400);
  }

  // E4: documento inválido é recusado antes de qualquer chamada de rede, sem ecoar o
  // documento (PII) no erro/log.
  const documentDigits = input.cnpjOrCpf.replace(/\D/g, '');
  const documentOk =
    documentDigits.length === 14
      ? isValidCnpj(documentDigits)
      : documentDigits.length === 11
        ? isValidCpfDigits(documentDigits)
        : false;
  if (!documentOk) {
    throw new AppError(
      'CNPJ/CPF inválido: informe um documento válido (11 dígitos para CPF, 14 para CNPJ, com dígitos verificadores).',
      400,
    );
  }

  const digits = input.phone?.replace(/\D/g, '') ?? '';
  const hasDdd = digits.length === 10 || digits.length === 11;

  const param: Record<string, unknown> = {
    razao_social: input.name,
    nome_fantasia: input.name,
    cnpj_cpf: documentDigits,
  };
  // E-mail/telefone malformados não vão ao ERP: e-mail inválido é erro do chamador
  // (400 antes da rede); telefone sem DDD válido é omitido em vez de enviado torto.
  if (input.email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
      throw new AppError('E-mail inválido para cadastrar um cliente no Omie.', 400);
    }
    param.email = input.email.trim();
  }
  if (hasDdd) {
    param.telefone1_ddd = digits.slice(0, 2);
    param.telefone1_numero = digits.slice(2);
  }

  const result = await callOmieRpc(
    connection.appKey,
    connection.appSecret,
    '/api/v1/geral/clientes/',
    'IncluirCliente',
    param,
    { idempotent: false },
  );

  const customerFault = omieFault(result);
  if (customerFault) {
    logger.warn(
      {
        organizationId,
        connectionId,
        faultstring: customerFault.faultstring,
        faultcode: customerFault.faultcode,
      },
      '[omie] Falha ao cadastrar cliente',
    );
    throw new AppError(`Falha ao cadastrar cliente no Omie: ${faultMessage(customerFault)}`, 502);
  }

  // E3: sem código do cliente na resposta não há confirmação — nunca fabricar sucesso
  // (antes: id "undefined" e createdAt local com status 201).
  const rawCustomerId = result.codigo_cliente_omie;
  const customerId =
    typeof rawCustomerId === 'number' && Number.isFinite(rawCustomerId) && rawCustomerId > 0
      ? String(rawCustomerId)
      : typeof rawCustomerId === 'string' &&
          /^\d+$/.test(rawCustomerId.trim()) &&
          Number(rawCustomerId) > 0
        ? rawCustomerId.trim()
        : null;
  if (!customerId) {
    logger.warn(
      { organizationId, connectionId },
      '[omie] IncluirCliente sem codigo_cliente_omie na resposta',
    );
    throw new AppError(
      'Omie não confirmou o cadastro do cliente (resposta sem código do cliente).',
      502,
    );
  }

  logger.info(
    { organizationId, connectionId, customerId },
    '[omie] Cliente cadastrado com sucesso',
  );

  return {
    id: customerId,
    externalId: customerId,
    name: input.name,
    cnpjOrCpf: documentDigits,
  };
}
