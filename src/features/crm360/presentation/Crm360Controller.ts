import type { NextFunction, Request, Response } from 'express';
import { logger } from '../../../lib/logger.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { publishCrmStageChange } from '../../../shared/services/crmEventBus.js';
import type { Crm360UseCases } from '../application/Crm360UseCases.js';
import {
  crmDealItemSchema,
  crmDocumentSchema,
  crmDocumentSignatureRequestSchema,
  crmDocumentStatusUpdateSchema,
  crmDocumentUpdateSchema,
  crmProductSchema,
  crmReconcileFaturaStripePaymentSchema,
} from '../crm360.schema.js';

/**
 * FIX-CRM-RECEITA-39 — escrita de receita usa o corpo PARSEADO pelo schema,
 * nunca `req.body` cru: as rotas parseavam e descartavam o resultado, então
 * defaults (type/unit/currency/status/discount) nunca chegavam ao
 * repositório — produto mínimo passava na rota e reprovava no repo — e chave
 * desconhecida ia no spread do `create` do Prisma (500). Parse aqui garante
 * forma limpa (artefato de cópia), defaults e descarte de desconhecida em
 * qualquer caminho que chegue ao controller.
 */
/**
 * FIX-CRM-RECEITA-40 — filtro de query presente mas repetido (`?leadId=a&leadId=b`)
 * chega como array; descartá-lo listava tudo como se o filtro tivesse sido
 * aplicado. Presente exige string única; ausente segue sem filtro.
 */
function singleQueryValue(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new AppError(`Parâmetro de consulta "${name}" deve vir uma única vez.`, 400);
  }
  return value;
}

/**
 * FIX-PIPELINES-38/39/40/41/42/43/44/45: cópia de PDF/planilha/página traz funnel/pipelineId/
 * stageId/leadId/expectedCloseDate/id do item/documento/status/busca e campos de produto/documento em largura total ou com zero-width — só
 * `trim()` não casava o registro limpo e só-invisível passava como presente.
 * NFKC dobra fullwidth/NBSP para ASCII e zero-width/BOM/hífen suave são
 * removidos; só-invisível vale como vazio.
 */
function cleanCopyId(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

/**
 * FIX-PIPELINES-45: identidade da sessão (tenant/ator) também pode vir com
 * artefato de cópia (claim importado/IA) — crua consultava tenant fantasma
 * (board/documentos vazios em silêncio) e ator só-invisível passava como
 * identificado. Variante casa a forma limpa; só-invisível vale como ausente.
 */
function cleanSessionId(value: unknown): string {
  return typeof value === 'string' ? cleanCopyId(value) : '';
}

/**
 * FIX-PIPELINES-38/39/40/41/42/43/44/45: cópia de PDF/planilha/página traz funnel/pipelineId/
 * stageId/leadId/expectedCloseDate/id do item/documento/status/busca e campos de produto/documento em largura total ou com zero-width — só
 * `trim()` não casava o registro limpo e só-invisível passava como presente.
 * NFKC dobra fullwidth/NBSP para ASCII e zero-width/BOM/hífen suave são
 * removidos; só-invisível vale como vazio.
 */
function cleanCopyId(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

/**
 * FIX-PIPELINES-45: identidade da sessão (tenant/ator) também pode vir com
 * artefato de cópia (claim importado/IA) — crua consultava tenant fantasma
 * (board/documentos vazios em silêncio) e ator só-invisível passava como
 * identificado. Variante casa a forma limpa; só-invisível vale como ausente.
 */
function cleanSessionId(value: unknown): string {
  return typeof value === 'string' ? cleanCopyId(value) : '';
}

export class Crm360Controller {
  constructor(private crm360UseCases: Crm360UseCases) {}

  /**
   * FIX-PIPELINES-8: handlers de pipeline/board/mover/converter acessavam
   * `req.user.organizationId` sem guarda — sessão sem usuário/organização virava
   * TypeError 500 em vez de 401 (overview/deals já tinham a guarda da 1ª frente).
   * Retorna o orgId ou já responde 401 e devolve null.
   */
  private requireOrganizationId(req: Request, res: Response): string | null {
    const orgId = cleanSessionId((req as AuthRequest).user?.organizationId);
    if (!orgId) {
      res.status(401).json({ success: false, error: 'Organização não identificada na sessão.' });
      return null;
    }
    return orgId;
  }

  getOverview = async (req: Request, res: Response, next: NextFunction) => {
    // FIX-PIPELINES-DEALS-20261215: sem organização ou com falha real, responder
    // success:true com KPIs zerados é falso sucesso — o cockpit exibia "pipeline vazio"
    // para o que era erro de autenticação/banco. O frontend já trata erro (CrmOverview).
    const orgId = cleanSessionId((req as AuthRequest).user?.organizationId);
    if (!orgId) {
      return res
        .status(401)
        .json({ success: false, error: 'Organização não identificada na sessão.' });
    }
    try {
      const data = await this.crm360UseCases.getOverview(orgId);
      res.json({ success: true, data });
    } catch (error) {
      logger.error({ err: error, organizationId: orgId }, 'crm360.getOverview falhou');
      next(error);
    }
  };

  /**
   * GET /api/crm/deals
   * FIX-PIPELINES-DEALS-20261215: lista vazia só quando realmente não há negócios.
   * Sem organização → 401; falha de banco/RLS → erro propagado (antes: 200 + [],
   * indistinguível de "sem negócios").
   */
  getDeals = async (req: Request, res: Response, next: NextFunction) => {
    const orgId = cleanSessionId((req as AuthRequest).user?.organizationId);
    if (!orgId) {
      return res
        .status(401)
        .json({ success: false, error: 'Organização não identificada na sessão.' });
    }
    try {
      const data = await this.crm360UseCases.getDeals(orgId);
      return res.status(200).json(Array.isArray(data) ? data : []);
    } catch (error) {
      logger.error({ err: error, organizationId: orgId }, 'crm360.getDeals falhou');
      next(error);
    }
  };

  getPipelines = async (req: Request, res: Response, next: NextFunction) => {
    const orgId = this.requireOrganizationId(req, res);
    if (!orgId) return;
    try {
      const data = await this.crm360UseCases.getPipelines(orgId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getBoardLeads = async (req: Request, res: Response, next: NextFunction) => {
    const orgId = this.requireOrganizationId(req, res);
    if (!orgId) return;
    // Query repetida/objeto (qs) chegava castada como string e estourava 500 no Prisma.
    const { funnel, pipelineId } = req.query;
    if (
      (funnel !== undefined && typeof funnel !== 'string') ||
      (pipelineId !== undefined && typeof pipelineId !== 'string')
    ) {
      return res
        .status(400)
        .json({ success: false, error: 'funnel e pipelineId devem ser strings únicas.' });
    }
    try {
      const data = await this.crm360UseCases.getBoardLeads(
        orgId,
        (funnel && cleanCopyId(funnel)) || undefined,
        (pipelineId && cleanCopyId(pipelineId)) || undefined,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  moveRecord = async (req: Request, res: Response, next: NextFunction) => {
    const orgId = this.requireOrganizationId(req, res);
    if (!orgId) return;
    const actorUserId = cleanSessionId((req as AuthRequest).user?.id) || undefined;
    // Body nulo/sem stageId válido virava TypeError/erro de validação do Prisma (500);
    // entrada do cliente é 400.
    const body = (req.body ?? {}) as { stageId?: unknown; expectedCloseDate?: unknown };
    if (typeof body.stageId !== 'string' || !cleanCopyId(body.stageId)) {
      return res
        .status(400)
        .json({ success: false, error: 'stageId é obrigatório e deve ser uma string.' });
    }
    const stageId = cleanCopyId(body.stageId);
    const { expectedCloseDate } = body;
    if (
      expectedCloseDate !== undefined &&
      typeof expectedCloseDate !== 'string' &&
      typeof expectedCloseDate !== 'number'
    ) {
      return res
        .status(400)
        .json({ success: false, error: 'expectedCloseDate deve ser uma data válida.' });
    }
    const cleanExpectedCloseDate =
      typeof expectedCloseDate === 'string' ? cleanCopyId(expectedCloseDate) : expectedCloseDate;
    const parsedExpectedCloseDate = cleanExpectedCloseDate
      ? new Date(cleanExpectedCloseDate)
      : undefined;
    if (parsedExpectedCloseDate && Number.isNaN(parsedExpectedCloseDate.getTime())) {
      return res
        .status(400)
        .json({ success: false, error: 'expectedCloseDate deve ser uma data válida.' });
    }
    try {
      const leadId = cleanCopyId(routeParam(req.params.id, 'id'));
      if (!leadId) {
        return res
          .status(400)
          .json({ success: false, error: 'id é obrigatório e deve ser uma string.' });
      }
      const data = await this.crm360UseCases.updateLeadStage(
        orgId,
        leadId,
        stageId,
        parsedExpectedCloseDate,
        actorUserId,
      );

      if (data) {
        void publishCrmStageChange({
          organizationId: orgId,
          leadId,
          stageId,
          data: { ...(data as unknown as Record<string, unknown>) },
        });
      }

      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  convertLead = async (req: Request, res: Response, next: NextFunction) => {
    const orgId = this.requireOrganizationId(req, res);
    if (!orgId) return;
    try {
      const leadId = cleanCopyId(routeParam(req.params.id, 'id'));
      if (!leadId) {
        return res
          .status(400)
          .json({ success: false, error: 'id é obrigatório e deve ser uma string.' });
      }
      const data = await this.crm360UseCases.convertLead(orgId, leadId);

      if (data) {
        void publishCrmStageChange({
          organizationId: orgId,
          leadId,
          funnel: 'Negocio',
          data: { ...(data as unknown as Record<string, unknown>), converted: true },
        });
      }

      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  listProducts = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = (req as AuthRequest).user.organizationId;
      const search = singleQueryValue(req.query.q, 'q');
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const search =
        typeof req.query.q === 'string' ? cleanCopyId(req.query.q) || undefined : undefined;
      const data = await this.crm360UseCases.listProducts(orgId, search);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  createProduct = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = (req as AuthRequest).user.organizationId;
      const data = await this.crm360UseCases.createProduct(orgId, crmProductSchema.parse(req.body));
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const body = { ...((req.body ?? {}) as Record<string, unknown>) };
      for (const field of ['name', 'sku', 'type', 'category', 'unit', 'currency'] as const) {
        if (typeof body[field] === 'string') {
          const cleaned = cleanCopyId(body[field]);
          if (!cleaned && field !== 'sku' && field !== 'category') {
            return res
              .status(400)
              .json({ success: false, error: `${field} é obrigatório e deve ser uma string.` });
          }
          body[field] = cleaned || null;
        }
      }
      const data = await this.crm360UseCases.createProduct(orgId, body as never);
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getDealItems = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const leadId = cleanCopyId(routeParam(req.params.leadId, 'leadId'));
      if (!leadId) {
        return res
          .status(400)
          .json({ success: false, error: 'leadId é obrigatório e deve ser uma string.' });
      }
      const data = await this.crm360UseCases.getDealItems(orgId, leadId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  addDealItem = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const data = await this.crm360UseCases.addDealItem(
        orgId,
        routeParam(req.params.leadId, 'leadId'),
        crmDealItemSchema.parse(req.body),
        actorUserId,
      );
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const actorUserId = cleanSessionId((req as AuthRequest).user.id) || undefined;
      const leadId = cleanCopyId(routeParam(req.params.leadId, 'leadId'));
      if (!leadId) {
        return res
          .status(400)
          .json({ success: false, error: 'leadId é obrigatório e deve ser uma string.' });
      }
      // FIX-PIPELINES-44: chamador direto sem o parse da rota também normaliza.
      const body = { ...((req.body ?? {}) as Record<string, unknown>) };
      for (const field of ['productId', 'name', 'sku'] as const) {
        if (typeof body[field] === 'string') {
          const cleaned = cleanCopyId(body[field]);
          if (!cleaned && field === 'name') {
            return res
              .status(400)
              .json({ success: false, error: 'name é obrigatório e deve ser uma string.' });
          }
          body[field] = cleaned || null;
        }
      }
      const data = await this.crm360UseCases.addDealItem(orgId, leadId, body as never, actorUserId);
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  removeDealItem = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const leadId = cleanCopyId(routeParam(req.params.leadId, 'leadId'));
      const itemId = cleanCopyId(routeParam(req.params.id, 'id'));
      if (!leadId || !itemId) {
        return res
          .status(400)
          .json({ success: false, error: 'leadId e id são obrigatórios e devem ser strings.' });
      }
      await this.crm360UseCases.removeDealItem(orgId, leadId, itemId);
      res.status(204).send();
    } catch (error: any) {
      next(error);
    }
  };

  listDocuments = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = (req as AuthRequest).user.organizationId;
      const leadId = singleQueryValue(req.query.leadId, 'leadId');
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const leadId =
        typeof req.query.leadId === 'string'
          ? cleanCopyId(req.query.leadId) || undefined
          : undefined;
      const data = await this.crm360UseCases.listDocuments(orgId, leadId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  createDocument = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const data = await this.crm360UseCases.createDocument(
        orgId,
        crmDocumentSchema.parse(req.body),
        actorUserId,
      );
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const actorUserId = cleanSessionId((req as AuthRequest).user.id) || undefined;
      // FIX-PIPELINES-43: chamador direto sem o parse da rota também normaliza
      // campo máquina/rótulo de cópia; obrigatório só-invisível é 400.
      const body = { ...((req.body ?? {}) as Record<string, unknown>) };
      for (const field of ['number', 'type', 'status', 'title', 'currency'] as const) {
        if (typeof body[field] === 'string') {
          const cleaned = cleanCopyId(body[field]);
          if (!cleaned && (field === 'type' || field === 'title')) {
            return res
              .status(400)
              .json({ success: false, error: `${field} é obrigatório e deve ser uma string.` });
          }
          body[field] = cleaned || undefined;
        }
      }
      for (const field of ['leadId', 'companyId', 'contactId'] as const) {
        if (typeof body[field] === 'string') {
          body[field] = cleanCopyId(body[field]) || null;
        }
      }
      if (Array.isArray(body.lineItems)) {
        body.lineItems = body.lineItems.map((item) => {
          if (!item || typeof item !== 'object') return item;
          const cleanedItem = { ...(item as Record<string, unknown>) };
          for (const field of ['productId', 'name', 'sku'] as const) {
            if (typeof cleanedItem[field] === 'string') {
              cleanedItem[field] = cleanCopyId(cleanedItem[field]) || null;
            }
          }
          return cleanedItem;
        });
        const invalidItem = (body.lineItems as Record<string, unknown>[]).some(
          (item) => item && typeof item === 'object' && !item.name,
        );
        if (invalidItem) {
          return res
            .status(400)
            .json({ success: false, error: 'name é obrigatório e deve ser uma string.' });
        }
      }
      const data = await this.crm360UseCases.createDocument(orgId, body as never, actorUserId);
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  updateDocumentContent = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const actorUserId = cleanSessionId((req as AuthRequest).user.id) || undefined;
      const documentId = cleanCopyId(routeParam(req.params.id, 'id'));
      if (!documentId) {
        return res
          .status(400)
          .json({ success: false, error: 'id é obrigatório e deve ser uma string.' });
      }
      const body = { ...((req.body ?? {}) as Record<string, unknown>) };
      for (const field of ['title', 'currency'] as const) {
        if (typeof body[field] === 'string') {
          const cleaned = cleanCopyId(body[field]);
          if (!cleaned && field === 'title') {
            return res
              .status(400)
              .json({ success: false, error: 'title é obrigatório e deve ser uma string.' });
          }
          body[field] = cleaned || undefined;
        }
      }
      for (const field of ['validUntil', 'dueDate', 'changeReason'] as const) {
        if (typeof body[field] === 'string') {
          body[field] = cleanCopyId(body[field]) || null;
        }
      }
      if (Array.isArray(body.lineItems)) {
        body.lineItems = body.lineItems.map((item) => {
          if (!item || typeof item !== 'object') return item;
          const cleanedItem = { ...(item as Record<string, unknown>) };
          for (const field of ['productId', 'name', 'sku'] as const) {
            if (typeof cleanedItem[field] === 'string') {
              cleanedItem[field] = cleanCopyId(cleanedItem[field]) || null;
            }
          }
          return cleanedItem;
        });
        const invalidItem = (body.lineItems as Record<string, unknown>[]).some(
          (item) => item && typeof item === 'object' && !item.name,
        );
        if (invalidItem) {
          return res
            .status(400)
            .json({ success: false, error: 'name é obrigatório e deve ser uma string.' });
        }
      }
      const data = await this.crm360UseCases.updateDocumentContent(
        orgId,
        routeParam(req.params.id, 'id'),
        crmDocumentUpdateSchema.parse(req.body),
        documentId,
        body as never,
        actorUserId,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  listDocumentVersions = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const documentId = cleanCopyId(routeParam(req.params.id, 'id'));
      if (!documentId) {
        return res
          .status(400)
          .json({ success: false, error: 'id é obrigatório e deve ser uma string.' });
      }
      const data = await this.crm360UseCases.listDocumentVersions(orgId, documentId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  updateDocumentStatus = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const { status } = crmDocumentStatusUpdateSchema.parse(req.body);
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const actorUserId = cleanSessionId((req as AuthRequest).user.id) || undefined;
      const documentId = cleanCopyId(routeParam(req.params.id, 'id'));
      const status =
        typeof req.body?.status === 'string' ? cleanCopyId(req.body.status) : req.body?.status;
      if (!documentId || !status) {
        return res
          .status(400)
          .json({ success: false, error: 'id e status são obrigatórios e devem ser strings.' });
      }
      const data = await this.crm360UseCases.updateDocumentStatus(
        orgId,
        documentId,
        status,
        actorUserId,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  /** BILLING-003 (onda 5) — ver Crm360UseCases.reconcileFaturaStripePayment. */
  reconcileFaturaStripePayment = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const { connectionId, paymentIntentId } = crmReconcileFaturaStripePaymentSchema.parse(
        req.body,
      );
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const actorUserId = cleanSessionId((req as AuthRequest).user.id) || undefined;
      const documentId = cleanCopyId(routeParam(req.params.id, 'id'));
      const connectionId =
        typeof req.body?.connectionId === 'string'
          ? cleanCopyId(req.body.connectionId)
          : req.body?.connectionId;
      const paymentIntentId =
        typeof req.body?.paymentIntentId === 'string'
          ? cleanCopyId(req.body.paymentIntentId)
          : req.body?.paymentIntentId;
      if (!documentId || !connectionId || !paymentIntentId) {
        return res
          .status(400)
          .json({ success: false, error: 'id, connectionId e paymentIntentId são obrigatórios.' });
      }
      const data = await this.crm360UseCases.reconcileFaturaStripePayment(
        orgId,
        documentId,
        connectionId,
        paymentIntentId,
        actorUserId,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  /** Rota pública (sem `authenticateToken`) — ver `crm360Public.routes.ts`. */
  viewPublicDocument = async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Token copiado de PDF/e-mail/página em largura total ou com zero-width
      // nunca casava o uuid limpo; só-invisível é 404 sem consultar fantasma.
      const publicToken = cleanCopyId(routeParam(req.params.token, 'token'));
      const data = publicToken ? await this.crm360UseCases.recordDocumentView(publicToken) : null;
      if (!data) {
        res.status(404).json({ success: false, error: 'Proposta não encontrada.' });
        return;
      }
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  requestDocumentSignature = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = cleanSessionId((req as AuthRequest).user.organizationId);
      const actorUserId = cleanSessionId((req as AuthRequest).user.id) || undefined;
      const documentId = cleanCopyId(routeParam(req.params.id, 'id'));
      if (!documentId) {
        return res
          .status(400)
          .json({ success: false, error: 'id é obrigatório e deve ser uma string.' });
      }
      const body = { ...((req.body ?? {}) as Record<string, unknown>) };
      for (const field of ['signerEmail', 'signerName'] as const) {
        if (typeof body[field] === 'string') {
          const cleaned = cleanCopyId(body[field]);
          if (cleaned) body[field] = cleaned;
          else delete body[field];
        }
      }
      const data = await this.crm360UseCases.requestDocumentSignature(
        orgId,
        documentId,
        actorUserId,
        crmDocumentSignatureRequestSchema.parse(req.body),
        body as never,
      );
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };
}
