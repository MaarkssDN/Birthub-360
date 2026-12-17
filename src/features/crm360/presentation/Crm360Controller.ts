import type { NextFunction, Request, Response } from 'express';
import { logger } from '../../../lib/logger.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { publishCrmStageChange } from '../../../shared/services/crmEventBus.js';
import type { Crm360UseCases } from '../application/Crm360UseCases.js';

export class Crm360Controller {
  constructor(private crm360UseCases: Crm360UseCases) {}

  /**
   * FIX-PIPELINES-8: handlers de pipeline/board/mover/converter acessavam
   * `req.user.organizationId` sem guarda — sessão sem usuário/organização virava
   * TypeError 500 em vez de 401 (overview/deals já tinham a guarda da 1ª frente).
   * Retorna o orgId ou já responde 401 e devolve null.
   */
  private requireOrganizationId(req: Request, res: Response): string | null {
    const orgId = (req as AuthRequest).user?.organizationId;
    if (typeof orgId !== 'string' || !orgId.trim()) {
      res.status(401).json({ success: false, error: 'Organização não identificada na sessão.' });
      return null;
    }
    return orgId;
  }

  getOverview = async (req: Request, res: Response, next: NextFunction) => {
    // FIX-PIPELINES-DEALS-20261215: sem organização ou com falha real, responder
    // success:true com KPIs zerados é falso sucesso — o cockpit exibia "pipeline vazio"
    // para o que era erro de autenticação/banco. O frontend já trata erro (CrmOverview).
    const orgId = (req as AuthRequest).user?.organizationId;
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
    const orgId = (req as AuthRequest).user?.organizationId;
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
        funnel?.trim() || undefined,
        pipelineId?.trim() || undefined,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  moveRecord = async (req: Request, res: Response, next: NextFunction) => {
    const orgId = this.requireOrganizationId(req, res);
    if (!orgId) return;
    const actorUserId = (req as AuthRequest).user?.id;
    // Body nulo/sem stageId válido virava TypeError/erro de validação do Prisma (500);
    // entrada do cliente é 400.
    const body = (req.body ?? {}) as { stageId?: unknown; expectedCloseDate?: unknown };
    if (typeof body.stageId !== 'string' || !body.stageId.trim()) {
      return res
        .status(400)
        .json({ success: false, error: 'stageId é obrigatório e deve ser uma string.' });
    }
    const stageId = body.stageId.trim();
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
    try {
      const leadId = routeParam(req.params.id, 'id');
      const data = await this.crm360UseCases.updateLeadStage(
        orgId,
        leadId,
        stageId,
        expectedCloseDate ? new Date(expectedCloseDate) : undefined,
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
      const leadId = routeParam(req.params.id, 'id');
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
      const search = typeof req.query.q === 'string' ? req.query.q : undefined;
      const data = await this.crm360UseCases.listProducts(orgId, search);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  createProduct = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = (req as AuthRequest).user.organizationId;
      const data = await this.crm360UseCases.createProduct(orgId, req.body);
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getDealItems = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = (req as AuthRequest).user.organizationId;
      const data = await this.crm360UseCases.getDealItems(
        orgId,
        routeParam(req.params.leadId, 'leadId'),
      );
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
        req.body,
        actorUserId,
      );
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  removeDealItem = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = (req as AuthRequest).user.organizationId;
      await this.crm360UseCases.removeDealItem(
        orgId,
        routeParam(req.params.leadId, 'leadId'),
        routeParam(req.params.id, 'id'),
      );
      res.status(204).send();
    } catch (error: any) {
      next(error);
    }
  };

  listDocuments = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = (req as AuthRequest).user.organizationId;
      const leadId = typeof req.query.leadId === 'string' ? req.query.leadId : undefined;
      const data = await this.crm360UseCases.listDocuments(orgId, leadId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  createDocument = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const data = await this.crm360UseCases.createDocument(orgId, req.body, actorUserId);
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  updateDocumentContent = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const data = await this.crm360UseCases.updateDocumentContent(
        orgId,
        routeParam(req.params.id, 'id'),
        req.body,
        actorUserId,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  listDocumentVersions = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = (req as AuthRequest).user.organizationId;
      const data = await this.crm360UseCases.listDocumentVersions(
        orgId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  updateDocumentStatus = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const { status } = req.body;
      const data = await this.crm360UseCases.updateDocumentStatus(
        orgId,
        routeParam(req.params.id, 'id'),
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
      const { connectionId, paymentIntentId } = req.body;
      const data = await this.crm360UseCases.reconcileFaturaStripePayment(
        orgId,
        routeParam(req.params.id, 'id'),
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
      const data = await this.crm360UseCases.recordDocumentView(
        routeParam(req.params.token, 'token'),
      );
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
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const data = await this.crm360UseCases.requestDocumentSignature(
        orgId,
        routeParam(req.params.id, 'id'),
        actorUserId,
        req.body,
      );
      res.status(201).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };
}
