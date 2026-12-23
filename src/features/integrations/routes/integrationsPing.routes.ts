/**
 * Rotas de teste e validação em tempo real de integrações (ping endpoint).
 * Permite validar tokens e credenciais antes e depois de salvar conexões.
 */

import { type Request, type Response, Router } from 'express';
import express from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import { normalizeWebhookUrl, testWebhook } from '../bitrix/service/client.js';
import {
  type CrmConnectionConfig,
  CrmProviderUnavailableError,
  getCrmProvider,
} from '../shared/CrmProvider.js';

// Certifica o registro dos providers de CRM externo
import '../hubspot/HubspotProvider.js';
import '../pipedrive/PipedriveProvider.js';
import '../rdstation/RdStationProvider.js';
import '../monday/MondayProvider.js';

export const integrationsPingRoutes = Router();

interface AuthenticatedRequest extends Request {
  user?: { id?: string; role?: string; organizationId?: string };
}

// Restrito para ADMIN e GESTOR
integrationsPingRoutes.use(requireRole(['ADMIN', 'GESTOR']));

// Cada ping dispara uma chamada externa real com a credencial informada
// (validateConnection/testWebhook, com timeout e retry no provedor): sem
// limite dedicado, a rota vira oráculo de validação de credencial e
// amplificador de chamadas ao provedor, coberta só pelo apiLimiter genérico
// (600 req/15min por IP). Limite por organização — mesmo critério do
// aiLimiter/exportLimiter (SEC-008b): tenant atrás do mesmo NAT não consome
// a cota de outro. Store em memória por processo, como o limiter em rota de
// commercialIntelligence; o compartilhado via Redis vive em
// bootstrap/rateLimiters.ts (outro dono).
export const INTEGRATIONS_PING_RATE_LIMIT_MAX = 30;
const pingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: INTEGRATIONS_PING_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) =>
    (req as AuthenticatedRequest).user?.organizationId || ipKeyGenerator(req.ip || 'unknown'),
  message: {
    success: false,
    valid: false,
    error: 'Muitos testes de conexão solicitados. Tente novamente em 15 minutos.',
  },
});
integrationsPingRoutes.use(pingLimiter);

const pingBodySchema = z.object({
  provider: z.string().optional(),
  token: z.string().optional(),
  apiKey: z.string().optional(),
  accessToken: z.string().optional(),
  domain: z.string().optional(),
  boardId: z.string().optional(),
  webhookUrl: z.string().optional(),
  config: z.record(z.string(), z.any()).optional(),
});

/** Valores vindos de `config` (z.any) ou do body bruto só valem se forem string; senão ausentes. */
function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

async function handlePing(idOrProvider: string, req: Request, res: Response): Promise<Response> {
  const organizationId = (req as AuthenticatedRequest).user?.organizationId;
  if (!organizationId) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  const parseResult = pingBodySchema.safeParse(req.body ?? {});
  const body = parseResult.success ? parseResult.data : {};

  const identifier = (idOrProvider || body.provider || '').trim().toLowerCase();
  const token = body.token || body.apiKey || body.accessToken || '';

  // 1. CRM Externo (HubSpot, Pipedrive, RD Station, Monday)
  if (['hubspot', 'pipedrive', 'rdstation', 'monday'].includes(identifier)) {
    try {
      const provider = getCrmProvider(identifier);
      const config: CrmConnectionConfig = {
        apiKey: body.apiKey || body.token || asString(body.config?.apiKey),
        accessToken: body.accessToken || body.token || asString(body.config?.accessToken),
        domain: body.domain || asString(body.config?.domain),
        boardId: body.boardId || asString(body.config?.boardId),
      };

      if (!config.apiKey && !config.accessToken && !token) {
        return res.status(400).json({
          success: false,
          valid: false,
          error: 'Token ou chave de API não fornecida para validação.',
        });
      }

      const isValid = await provider.validateConnection(config);
      if (!isValid) {
        return res.status(400).json({
          success: false,
          valid: false,
          error: `Falha ao autenticar no ${provider.displayName}. Verifique o token e as permissões.`,
        });
      }

      return res.json({
        success: true,
        valid: true,
        provider: identifier,
        message: `Conexão com ${provider.displayName} validada com sucesso!`,
      });
    } catch (err: any) {
      if (err instanceof CrmProviderUnavailableError) {
        logger.warn(
          { identifier, provider: err.providerKey, status: err.status },
          'Provider de CRM externo indisponível na validação de credenciais',
        );
        return res.status(502).json({
          success: false,
          valid: false,
          code: err.code,
          error: 'CRM externo indisponível no momento. Tente novamente em instantes.',
        });
      }
      // validateConnection retornando false é credencial inválida (400 acima);
      // lançar é falha do provedor/rede. A mensagem do erro pode ecoar
      // URL/credencial — vai só para o log, cliente recebe genérico (502),
      // mesmo contrato do teste de conexão persistida.
      logger.warn({ err, identifier }, 'Erro na validação de credenciais do CRM externo');
      return res.status(502).json({
        success: false,
        valid: false,
        error: 'Falha ao validar as credenciais no provedor. Tente novamente.',
      });
    }
  }

  // 2. Bitrix24
  if (identifier === 'bitrix' || identifier === 'bitrix24') {
    const rawWebhook = body.webhookUrl || token || asString(body.config?.webhookUrl);
    if (!rawWebhook) {
      return res.status(400).json({
        success: false,
        valid: false,
        error: 'URL do webhook do Bitrix24 não informada.',
      });
    }

    try {
      const normalized = normalizeWebhookUrl(rawWebhook);
      const testRes = await testWebhook(normalized);
      return res.json({
        success: true,
        valid: true,
        provider: 'bitrix',
        portalDomain: testRes.portalDomain,
        message: `Portal Bitrix24 (${testRes.portalDomain}) validado com sucesso!`,
      });
    } catch (err: any) {
      // testWebhook lança AppError com status próprio (400 webhook
      // rejeitado/URL reprovada, 504 timeout), mas a mensagem pode carregar
      // texto do provedor (error_description) — não ecoa ao cliente; só o
      // status conhecido é preservado, resto é falha do provedor (502).
      logger.warn({ err }, 'Erro ao testar webhook Bitrix24 em tempo real');
      const status =
        err instanceof AppError && (err.statusCode === 400 || err.statusCode === 504)
          ? err.statusCode
          : 502;
      return res.status(status).json({
        success: false,
        valid: false,
        error:
          status === 504
            ? 'Tempo limite esgotado ao testar o webhook Bitrix24. Tente novamente.'
            : status === 400
              ? 'Webhook do Bitrix24 rejeitado. Confira a URL e o token do webhook.'
              : 'Falha ao conectar com o webhook Bitrix24. Tente novamente.',
      });
    }
  }

  // 3. Slack
  if (identifier === 'slack') {
    const webhookUrl = body.webhookUrl || token || asString(body.config?.webhookUrl);
    if (!webhookUrl) {
      return res.status(400).json({
        success: false,
        valid: false,
        error: 'URL do webhook do Slack não informada.',
      });
    }
    if (!webhookUrl.startsWith('https://hooks.slack.com/')) {
      return res.status(400).json({
        success: false,
        valid: false,
        error: 'URL inválida. Deve iniciar com https://hooks.slack.com/',
      });
    }
    return res.json({
      success: true,
      valid: true,
      provider: 'slack',
      message: 'Formato do Webhook do Slack validado com sucesso!',
    });
  }

  // 4. Verificação de conexão existente por ID no banco de dados.
  // 404 é só para "não existe neste tenant": falha ao testar uma conexão
  // existente (rede/provider/config corrompida) não pode ser mascarada como
  // "não suportado" — quem chama precisa distinguir corrigir o ID de
  // investigar a integração. A mensagem é genérica de propósito: o erro do
  // provider pode ecoar URL/credencial e não vai para o cliente.
  let existingCrm: Awaited<ReturnType<typeof prisma.externalCrmConnection.findFirst>>;
  let existingBitrix: Awaited<ReturnType<typeof prisma.bitrixConnection.findFirst>>;
  try {
    existingCrm = await prisma.externalCrmConnection.findFirst({
      where: { id: idOrProvider, organizationId },
    });
    existingBitrix = existingCrm
      ? null
      : await prisma.bitrixConnection.findFirst({
          where: { id: idOrProvider, organizationId },
        });
  } catch (err: any) {
    logger.warn({ err, idOrProvider }, 'Erro ao buscar conexão persistida para teste');
    return res.status(502).json({
      success: false,
      valid: false,
      error: 'Falha ao consultar a conexão persistida. Tente novamente.',
    });
  }

  if (existingCrm) {
    const provider = getCrmProvider(existingCrm.provider);
    let parsedConfig: CrmConnectionConfig;
    try {
      parsedConfig = JSON.parse(existingCrm.config);
    } catch {
      logger.warn(
        { idOrProvider, provider: existingCrm.provider },
        'Config persistida de conexão externa ilegível',
      );
      return res.status(502).json({
        success: false,
        valid: false,
        id: existingCrm.id,
        provider: existingCrm.provider,
        error: `Configuração persistida da conexão "${existingCrm.label}" está ilegível. Salve a conexão novamente.`,
      });
    }

    // Se novos dados vieram no body, mescla
    if (token) {
      parsedConfig.apiKey = token;
      parsedConfig.accessToken = token;
    }
    if (body.domain) parsedConfig.domain = body.domain;
    if (body.boardId) parsedConfig.boardId = body.boardId;

    let isValid: boolean;
    try {
      isValid = await provider.validateConnection(parsedConfig);
    } catch (err: any) {
      logger.warn({ err, idOrProvider }, 'Erro ao testar conexão persistida');
      return res.status(502).json({
        success: false,
        valid: false,
        id: existingCrm.id,
        provider: existingCrm.provider,
        error: `Falha ao testar a conexão "${existingCrm.label}" no provedor. Tente novamente.`,
      });
    }
    if (!isValid) {
      return res.status(400).json({
        success: false,
        valid: false,
        error: `Credenciais inválidas para a conexão ${existingCrm.label}.`,
      });
    }

    return res.json({
      success: true,
      valid: true,
      id: existingCrm.id,
      provider: existingCrm.provider,
      message: `Conexão "${existingCrm.label}" testada e validada com sucesso!`,
    });
  }

  if (existingBitrix) {
    try {
      const testRes = await testWebhook(normalizeWebhookUrl(existingBitrix.webhookUrl));
      return res.json({
        success: true,
        valid: true,
        id: existingBitrix.id,
        provider: 'bitrix',
        portalDomain: testRes.portalDomain,
        message: `Conexão Bitrix24 "${existingBitrix.label}" validada com sucesso!`,
      });
    } catch (err: any) {
      logger.warn({ err, idOrProvider }, 'Erro ao testar conexão Bitrix persistida');
      return res.status(502).json({
        success: false,
        valid: false,
        id: existingBitrix.id,
        provider: 'bitrix',
        error: `Falha ao testar a conexão Bitrix24 "${existingBitrix.label}". Tente novamente.`,
      });
    }
  } catch (err: any) {
    if (err instanceof CrmProviderUnavailableError) {
      logger.warn(
        { provider: err.providerKey, status: err.status },
        'Provider de CRM externo indisponível ao testar conexão persistida',
      );
      return res.status(502).json({
        success: false,
        valid: false,
        code: err.code,
        error: 'CRM externo indisponível no momento. Tente novamente em instantes.',
      });
    }
    logger.warn({ err, idOrProvider }, 'Erro ao testar conexão persistida');
  }

  return res.status(404).json({
    success: false,
    valid: false,
    error: `Provedor ou ID de conexão "${idOrProvider}" não suportado para teste de conexão.`,
  });
}

// POST /api/integrations/:id/ping
integrationsPingRoutes.post('/:id/ping', express.json(), async (req: Request, res: Response) => {
  const rawId = req.params.id;
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  return handlePing(id || '', req, res);
});

// POST /api/integrations/ping (fallback com provider no body)
integrationsPingRoutes.post('/ping', express.json(), async (req: Request, res: Response) => {
  // provider não-string (número, objeto…) virava `.trim` em valor inválido → 500; tratado como ausente.
  const provider = asString(req.body?.provider) ?? '';
  return handlePing(provider, req, res);
});
