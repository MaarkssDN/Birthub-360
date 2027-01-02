import type { NextFunction, Request, Response } from 'express';
import { logger } from '../../../lib/logger.js';
import {
  type ApiErrorCode,
  type ApiResponse,
  buildApiErrorBody,
  resolveRequestId,
} from '../../../shared/http/apiError.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';

/**
 * N81 — rotas backend da paridade mobile (continuação do cliente de 82 Davi,
 * PR #1564). O mapa `CRM360_PARITY_ENDPOINT_MAP` (src/mobile/index.ts) promete
 * 7 capacidades e `crm360.routes.ts` só expunha `/overview`. Este controller
 * expõe as 6 faltantes reaproveitando os serviços reais já registrados no
 * container (portas estruturais resolvidas por nome em
 * `routes/crm360Parity.routes.ts` — nenhum import cross-feature, nenhuma
 * regra de negócio duplicada):
 *
 * - leadDetail / leadTimeline → LeadUseCases.findLeadById (tenant no `where`,
 *   timeline incluída com teto próprio + `timelineTruncated`);
 * - dealsPipeline → Crm360UseCases.getBoardLeads;
 * - activitiesFeed → ActivityUseCases.findActivitiesPaginated;
 * - customerHealthScore / omnichannelInbox → SEM serviço real (ver abaixo):
 *   indisponível honesto tipado, nunca dado fabricado (§25).
 *
 * Tenancy (§26) fail-closed: o tenant vem SÓ da sessão
 * (`req.user.organizationId`, já autenticada e com `requireTenant` no mount).
 * `tenantId`/`organizationId` em query, body ou header nunca são lidos —
 * payload não escolhe tenant. Sem tenant na sessão → 401 genérico antes de
 * qualquer serviço; lead de outro tenant → 404 genérico, indistinguível de
 * inexistente; porta não registrada no container → 503 tipado.
 *
 * Erros no contrato C45 (22 Hugo, `shared/http/apiError.ts`): corpo único
 * pt-BR (envelope legado + RFC 7807 + `code` + `retryable` + requestId),
 * 503 preserva `CAPABILITY_UNAVAILABLE` (+ `capability` do #1571), 401/404/400
 * usam os códigos genéricos do núcleo e nada ecoa tenant, leadId, query ou
 * valor recebido — `instance` sai sem query e com `:leadId` no lugar do id.
 * Resposta direta (não `next(AppError)`): o errorHandler mascara mensagem e
 * descarta `details` de 5xx em produção/staging, o que apagaria a capability
 * e a explicação honesta do indisponível; aqui as mensagens são nossas e
 * seguras, e o código tipado vai explícito ao `buildApiErrorBody`.
 */

export type Crm360ParityCapability =
  | 'leadDetail'
  | 'leadTimeline'
  | 'dealsPipeline'
  | 'activitiesFeed'
  | 'customerHealthScore'
  | 'omnichannelInbox';

/** Corpo C45 de capacidade indisponível — o cliente distingue pelo `code` e lê `capability`. */
export interface Crm360ParityUnavailable extends ApiResponse {
  success: false;
  code: 'CAPABILITY_UNAVAILABLE';
  capability: Crm360ParityCapability;
  error: string;
  retryable: boolean;
  status: 503;
}

export interface Crm360ParityLeadPort {
  findLeadById(organizationId: string, leadId: string): Promise<unknown>;
}

export interface Crm360ParityBoardPort {
  getBoardLeads(organizationId: string, funnel?: string, pipelineId?: string): Promise<unknown>;
}

export interface Crm360ParityActivitiesPort {
  findActivitiesPaginated(
    organizationId: string,
    date?: string,
    page?: number,
    limit?: number,
  ): Promise<{
    data: unknown[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }>;
}

export interface Crm360ParityDeps {
  leads?: Crm360ParityLeadPort;
  board?: Crm360ParityBoardPort;
  activities?: Crm360ParityActivitiesPort;
}

/** Ids reais são cuid/uuid (< 40 chars); acima disso nunca existe → 404 sem consultar serviço. */
const MAX_LEAD_ID_LENGTH = 128;
const MAX_TIMELINE_LIMIT = 50;
const MAX_ACTIVITIES_LIMIT = 200;

/**
 * Mesma limpeza de artefato de cópia do controller irmão (FIX-PIPELINES-45):
 * NFKC dobra fullwidth/NBSP e zero-width/BOM/hífen suave são removidos;
 * só-invisível vale como ausente.
 */
function cleanId(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .trim()
    : '';
}

/** Query repetida/objeto (qs) não é string única — presente exige valor único não-vazio. */
function queryString(req: Request, name: string): string | undefined | null {
  const value = (req.query as Record<string, unknown>)[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !cleanId(value)) return null;
  return cleanId(value);
}

/** Inteiro estrito (`2abc`/`1.9` não coagem em silêncio); fora da faixa → null. */
function queryInt(req: Request, name: string, min: number, max: number): number | undefined | null {
  const raw = queryString(req, name);
  if (raw === undefined || raw === null) return raw;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

export class Crm360ParityController {
  constructor(private readonly resolveDeps: () => Crm360ParityDeps) {}

  /**
   * `instance` do RFC 7807 sem eco: query fora (núcleo C45 também corta) e
   * leadId/tenant da sessão substituídos por placeholder — id em path não
   * volta no corpo de erro.
   */
  private safeInstance(req: Request): string {
    let instance = (req.originalUrl || req.url || '/').split('?')[0] || '/';
    const leadId = cleanId(req.params?.leadId);
    const organizationId = cleanId((req as AuthRequest).user?.organizationId);
    for (const [value, placeholder] of [
      [leadId, ':leadId'],
      [organizationId, ':organizationId'],
    ] as const) {
      if (!value) continue;
      instance = instance.split(value).join(placeholder);
      const encoded = encodeURIComponent(value);
      if (encoded !== value) instance = instance.split(encoded).join(placeholder);
    }
    return instance;
  }

  /** Corpo único C45; `capability` é a única extensão sobre o núcleo do Hugo. */
  private sendError(
    req: Request,
    res: Response,
    status: number,
    error: string,
    code: ApiErrorCode,
    extra?: { capability?: Crm360ParityCapability; retryable?: boolean },
  ): void {
    const body = {
      ...buildApiErrorBody(status, error, {
        code,
        retryable: extra?.retryable,
        requestId: resolveRequestId(req, res),
        instance: this.safeInstance(req),
      }),
      ...(extra?.capability ? { capability: extra.capability } : {}),
    };
    const accept = req.header?.('accept') ?? req.headers?.accept;
    if (typeof accept === 'string' && accept.includes('application/problem+json')) {
      res.setHeader('Content-Type', 'application/problem+json; charset=utf-8');
    }
    res.status(status).json(body);
  }

  /** Tenant só da sessão; sem tenant, 401 genérico C45 e nenhum serviço é chamado. */
  private requireOrganizationId(req: Request, res: Response): string | null {
    const organizationId = cleanId((req as AuthRequest).user?.organizationId);
    if (!organizationId) {
      this.sendError(req, res, 401, 'Autenticação necessária.', 'UNAUTHORIZED');
      return null;
    }
    return organizationId;
  }

  /**
   * 503 tipado C45. `retryable` pela natureza: porta não registrada é
   * transitória (true, padrão 5xx do núcleo); capacidade sem serviço real é
   * ausência de produto — repetir não resolve (false explícito).
   */
  private unavailable(
    req: Request,
    res: Response,
    capability: Crm360ParityCapability,
    error: string,
    retryable?: boolean,
  ): void {
    this.sendError(req, res, 503, error, 'CAPABILITY_UNAVAILABLE', { capability, retryable });
  }

  private badRequest(req: Request, res: Response, error: string): void {
    this.sendError(req, res, 400, error, 'VALIDATION_ERROR');
  }

  private leadNotFound(req: Request, res: Response): void {
    // Cross-tenant e inexistente são a mesma resposta: não vaza existência nem id.
    this.sendError(req, res, 404, 'Lead não encontrado.', 'NOT_FOUND');
  }

  /** leadId limpo da rota; vazio → 400, gigante → 404 (nunca existe), ok → string. */
  private leadIdParam(req: Request, res: Response): string | null {
    const leadId = cleanId(req.params.leadId);
    if (!leadId) {
      this.badRequest(req, res, 'leadId é obrigatório.');
      return null;
    }
    if (leadId.length > MAX_LEAD_ID_LENGTH) {
      this.leadNotFound(req, res);
      return null;
    }
    return leadId;
  }

  private async findLead(
    req: Request,
    res: Response,
    capability: Crm360ParityCapability,
  ): Promise<{ organizationId: string; lead: Record<string, unknown> } | null> {
    const organizationId = this.requireOrganizationId(req, res);
    if (!organizationId) return null;
    const leadId = this.leadIdParam(req, res);
    if (!leadId) return null;
    const { leads } = this.resolveDeps();
    if (!leads) {
      this.unavailable(req, res, capability, 'Serviço de leads indisponível no servidor.');
      return null;
    }
    const lead = await leads.findLeadById(organizationId, leadId);
    if (!lead || typeof lead !== 'object') {
      this.leadNotFound(req, res);
      return null;
    }
    return { organizationId, lead: lead as Record<string, unknown> };
  }

  /** GET /leads/:leadId — detalhe real do lead do tenant da sessão. */
  getLeadDetail = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const found = await this.findLead(req, res, 'leadDetail');
      if (!found) return;
      res.json({ success: true, data: found.lead });
    } catch (error) {
      logger.error({ err: error }, 'crm360.parity.getLeadDetail falhou');
      next(error);
    }
  };

  /**
   * GET /leads/:leadId/timeline?cursor=<id do último evento>&limit=1..50
   * A leitura real já vem limitada pelo repositório (teto + timelineTruncated);
   * cursor/limit recortam essa lista sem fingir paginação além do teto —
   * `sourceLimitReached` avisa quando a fonte truncou.
   */
  getLeadTimeline = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limit = queryInt(req, 'limit', 1, MAX_TIMELINE_LIMIT);
      if (limit === null)
        return this.badRequest(req, res, `limit deve ser inteiro de 1 a ${MAX_TIMELINE_LIMIT}.`);
      const cursor = queryString(req, 'cursor');
      if (cursor === null)
        return this.badRequest(req, res, 'cursor deve ser uma string única não-vazia.');

      const found = await this.findLead(req, res, 'leadTimeline');
      if (!found) return;
      const timeline = found.lead.timeline;
      if (!Array.isArray(timeline)) {
        return this.unavailable(
          req,
          res,
          'leadTimeline',
          'Timeline do lead indisponível: a leitura do lead não trouxe eventos.',
          false,
        );
      }
      let start = 0;
      if (cursor !== undefined) {
        const index = timeline.findIndex(
          (event) =>
            !!event &&
            typeof event === 'object' &&
            cleanId((event as Record<string, unknown>).id) === cursor,
        );
        if (index === -1)
          return this.badRequest(req, res, 'cursor desconhecido para esta timeline.');
        start = index + 1;
      }
      const pageSize = limit ?? MAX_TIMELINE_LIMIT;
      const items = timeline.slice(start, start + pageSize);
      const hasMoreInSource = start + items.length < timeline.length;
      const last = items[items.length - 1] as Record<string, unknown> | undefined;
      res.json({
        success: true,
        data: {
          items,
          nextCursor: hasMoreInSource && last ? cleanId(last.id) || null : null,
          truncated: hasMoreInSource || found.lead.timelineTruncated === true,
          sourceLimitReached: found.lead.timelineTruncated === true,
        },
      });
    } catch (error) {
      logger.error({ err: error }, 'crm360.parity.getLeadTimeline falhou');
      next(error);
    }
  };

  /** GET /deals/pipeline?funnel=&pipelineId= — board real (estágios + leads) do tenant. */
  getDealsPipeline = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = this.requireOrganizationId(req, res);
      if (!organizationId) return;
      const funnel = queryString(req, 'funnel');
      const pipelineId = queryString(req, 'pipelineId');
      if (funnel === null || pipelineId === null) {
        return this.badRequest(
          req,
          res,
          'funnel e pipelineId devem ser strings únicas não-vazias.',
        );
      }
      const { board } = this.resolveDeps();
      if (!board) {
        return this.unavailable(
          req,
          res,
          'dealsPipeline',
          'Serviço de pipeline indisponível no servidor.',
        );
      }
      const data = await board.getBoardLeads(organizationId, funnel, pipelineId);
      res.json({ success: true, data });
    } catch (error) {
      logger.error({ err: error }, 'crm360.parity.getDealsPipeline falhou');
      next(error);
    }
  };

  /**
   * GET /activities?cursor=<página opaca emitida aqui>&limit=1..200
   * O serviço real pagina por página; o cursor do cliente é a próxima página
   * como string opaca — cursor fora do formato emitido é 400, não página 1
   * silenciosa.
   */
  getActivitiesFeed = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = this.requireOrganizationId(req, res);
      if (!organizationId) return;
      const limit = queryInt(req, 'limit', 1, MAX_ACTIVITIES_LIMIT);
      if (limit === null) {
        return this.badRequest(req, res, `limit deve ser inteiro de 1 a ${MAX_ACTIVITIES_LIMIT}.`);
      }
      const cursor = queryString(req, 'cursor');
      if (cursor === null)
        return this.badRequest(req, res, 'cursor deve ser uma string única não-vazia.');
      let page = 1;
      if (cursor !== undefined) {
        if (!/^\d+$/.test(cursor))
          return this.badRequest(req, res, 'cursor desconhecido para este feed.');
        page = Number.parseInt(cursor, 10);
        if (!Number.isSafeInteger(page) || page < 1) {
          return this.badRequest(req, res, 'cursor desconhecido para este feed.');
        }
      }
      const { activities } = this.resolveDeps();
      if (!activities) {
        return this.unavailable(
          req,
          res,
          'activitiesFeed',
          'Serviço de atividades indisponível no servidor.',
        );
      }
      const result = await activities.findActivitiesPaginated(
        organizationId,
        undefined,
        page,
        limit,
      );
      const { meta } = result;
      res.json({
        success: true,
        data: {
          items: result.data,
          nextCursor: meta.page < meta.totalPages ? String(meta.page + 1) : null,
          meta,
        },
      });
    } catch (error) {
      logger.error({ err: error }, 'crm360.parity.getActivitiesFeed falhou');
      next(error);
    }
  };

  /**
   * GET /leads/:leadId/health-score — sem serviço real por lead.
   * O healthScore de commercial-intelligence é da organização inteira (e
   * restrito à gestão) e o ChurnPredictionService exige indicadores de conta
   * (MRR, tickets, queda de uso) que não existem por lead; inventar insumo ou
   * reusar o score da org como se fosse do cliente seria dado fabricado (§25).
   * Tenant e existência do lead são validados antes (cross-tenant → 404).
   */
  getCustomerHealthScore = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const found = await this.findLead(req, res, 'customerHealthScore');
      if (!found) return;
      this.unavailable(
        req,
        res,
        'customerHealthScore',
        'Health score por cliente ainda não tem serviço real no backend; nenhum score foi calculado.',
        false,
      );
    } catch (error) {
      logger.error({ err: error }, 'crm360.parity.getCustomerHealthScore falhou');
      next(error);
    }
  };

  /**
   * GET /inbox — sem serviço real de inbox omnichannel.
   * Existe só o helper de roteamento (notifications/inbox/router.ts), o webhook
   * do provedor de chat e o sino de notificações in-app — nenhum é uma caixa
   * omnichannel do tenant; devolver notificações como se fossem conversas
   * seria sucesso fabricado (§25).
   */
  getOmnichannelInbox = async (req: Request, res: Response, _next: NextFunction) => {
    const organizationId = this.requireOrganizationId(req, res);
    if (!organizationId) return;
    this.unavailable(
      req,
      res,
      'omnichannelInbox',
      'Inbox omnichannel ainda não tem serviço real no backend; nenhuma conversa foi listada.',
      false,
    );
  };
}
