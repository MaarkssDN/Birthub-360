// src/features/api-keys/apiKeyV1.routes.ts
//
// Superfície máquina-a-máquina /api/v1 (lotes L2+L3 leitura, L4 escrita,
// spec do Ciro 20): adaptadores finos sobre os mesmos controllers/use cases
// das rotas humanas — nenhuma regra de negócio duplicada e nenhum
// afrouxamento do RBAC humano (papel 'API' continua barrado em requireRole).
// Cada mount em src/bootstrap/routes.ts declara o escopo por método via
// apiKeyAuthByMethod; método sem escopo mapeado não é montado (fail-closed
// por construção). Fora daqui: export, delete, import, enrich, batch,
// convert, heatmap/timeline (spec, tabela de mapeamento). Escritas exigem
// X-Idempotency-Key e gravam auditoria API_KEY_WRITE. As travas de ativação
// seguem desligadas por padrão; montar a rota não ativa nada.

import { createHash } from 'node:crypto';
import { type NextFunction, type Request, type Response, Router } from 'express';
import { AuditService } from '../../lib/audit/audit.service.js';
import { requestContext } from '../../lib/async-context.js';
import { auditAccessMiddleware } from '../../lib/security/auditLog.middleware.js';
import { leadSchema } from '../../lib/zod.js';
import { container } from '../../shared/di/container.js';
import { clampQueryLimit, clampQueryPage } from '../../shared/http/queryLimit.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { idempotencyKeyMiddleware } from '../../shared/middlewares/idempotencyKey.js';
import { validateRequest } from '../../shared/middlewares/validateRequest.js';
/**
 * Portas estruturais dos controllers/use cases das rotas humanas, resolvidos
 * pelo container de DI (raiz de composição: src/shared/di/setup.ts).
 * Importar os tipos das features donas (crm/crm360/contacts/analytics)
 * violaria no-cross-feature-imports; o contrato aqui é só o handler HTTP.
 */
type HttpHandler = (req: Request, res: Response, next: NextFunction) => unknown;
interface LeadControllerPort {
  getLeads: HttpHandler;
  getLeadById: HttpHandler;
  createLead: HttpHandler;
  updateLead: HttpHandler;
}
interface ContactControllerPort {
  getContacts: HttpHandler;
  getContactById: HttpHandler;
}
interface Crm360ControllerPort {
  getDealItems: HttpHandler;
  addDealItem: HttpHandler;
  moveRecord: HttpHandler;
}
interface AnalyticsControllerPort {
  getOverview: HttpHandler;
  getDashboard: HttpHandler;
  getSalesSummary: HttpHandler;
  getCohort: HttpHandler;
}
interface LeadUseCasesPort {
  findLeadById(organizationId: string, leadId: string): Promise<{ id: string } | null | undefined>;
  findLeads(
    organizationId: string,
    status: string | undefined,
    page: number,
    limit: number,
    funnel: string,
    query: string | undefined,
  ): Promise<{ data: unknown; meta: unknown }>;
}
/** Schema de corpo registrado no container pela raiz de composição. */
interface BodySchemaPort {
  parse(body: unknown): unknown;
}
type LeadController = LeadControllerPort;
type ContactController = ContactControllerPort;
type Crm360Controller = Crm360ControllerPort;
type AnalyticsController = AnalyticsControllerPort;
type LeadUseCases = LeadUseCasesPort;

/**
 * organizationId vem só da chave. Query forjada é rejeitada (400) em vez de
 * ignorada em silêncio, para o integrador perceber o erro de contrato.
 */
function rejectForgedOrganizationId(req: Request, _res: Response, next: NextFunction): void {
  const body = req.body as Record<string, unknown> | undefined;
  if ('organizationId' in req.query || (body && 'organizationId' in body)) {
    next(new AppError('organizationId é resolvido pela API key e não deve ser enviado.', 400));
    return;
  }
  next();
}

/**
 * L4: idempotência obrigatória na escrita v1. Reusa o middleware da casa
 * (namespace por organização, replay 2xx, conflito de payload 409, TTL 24h
 * em memória por processo — mesmo limite documentado lá); aqui só o header
 * deixa de ser opcional.
 */
function requireIdempotencyKey(req: Request, _res: Response, next: NextFunction): void {
  const raw = req.get('x-idempotency-key');
  if (!raw || raw.trim().length === 0) {
    next(new AppError('X-Idempotency-Key é obrigatório em escritas da API v1.', 400));
    return;
  }
  idempotencyKeyMiddleware(req, _res, next);
}

/**
 * Auditoria de escrita via chave (spec L4): ator apikey:<id>, org, rota,
 * entidade/id e escopo — nunca chave bruta/hash nem payload. Roda depois do
 * replay de idempotência na cadeia, então replay não duplica a trilha.
 * Best-effort: falha de auditoria não derruba a escrita já comitada.
 */
function auditApiKeyWrite(scope: string, entity: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const originalJson = res.json.bind(res);
    res.json = ((body?: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        const user = (req as AuthRequest).user;
        const data = (body as { data?: { id?: unknown } } | undefined)?.data;
        const entityId =
          typeof data?.id === 'string' ? data.id : String(req.params.id ?? req.params.leadId ?? '');
        const idempotencyKey = req.get('x-idempotency-key') ?? '';
        void requestContext
          .run({ tenantId: user.organizationId }, () =>
            AuditService.log({
              action: 'API_KEY_WRITE',
              entity,
              entityId: entityId || undefined,
              actorId: user.id,
              tenantId: user.organizationId,
              ipAddress: req.ip,
              afterState: {
                scope,
                route: `${req.method} ${req.baseUrl}${req.path}`,
                status: res.statusCode,
                idempotencyKeyHash: createHash('sha256').update(idempotencyKey).digest('hex'),
              },
            }),
          )
          .catch(() => undefined);
      }
      return originalJson(body);
    }) as Response['json'];
    next();
  };
}

/**
 * Guardas de escrita de lead via chave: `owner` não é atribuível pela API
 * (dono vem do round-robin da organização; nomear usuário pelo corpo
 * escaparia da posse e poderia apontar para outra org) e fechar negócio
 * ("Negócios Ganhos") exige confirmação humana real (gate CYC-007) — chave
 * de API não confirma fechamento. Defesa em profundidade: o gate de domínio
 * também rejeita triggeredBy 'apikey:*'.
 */
function guardLeadWriteBody(req: Request, _res: Response, next: NextFunction): void {
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.owner != null) {
    next(new AppError('owner não é atribuível pela API v1; a atribuição é da organização.', 400));
    return;
  }
  if (body.status === 'Negócios Ganhos') {
    next(
      new AppError(
        'Fechar um negócio exige confirmação humana no CRM; API key não confirma fechamento.',
        403,
      ),
    );
    return;
  }
  next();
}

/** Confere o lead na org da chave antes de escrever — outra org é 404. */
async function requireLeadInOrganization(req: Request, leadId: string): Promise<void> {
  const { organizationId } = (req as AuthRequest).user;
  const lead = await container
    .resolve<LeadUseCases>('LeadUseCases')
    .findLeadById(organizationId, leadId);
  if (!lead) throw new AppError('Lead não encontrado.', 404);
}

const MAX_ROUTE_ID_LENGTH = 128;
function guardIdLength(entity: string) {
  return (_req: Request, _res: Response, next: NextFunction, id: string): void => {
    if (id.length > MAX_ROUTE_ID_LENGTH) {
      next(new AppError(`${entity} não encontrado.`, 404));
      return;
    }
    next();
  };
}

export const apiKeyV1LeadRoutes = Router();
apiKeyV1LeadRoutes.use(rejectForgedOrganizationId);
apiKeyV1LeadRoutes.param('id', guardIdLength('Lead'));
apiKeyV1LeadRoutes.get('/', (req, res, next) =>
  container.resolve<LeadController>('LeadController').getLeads(req, res, next),
);
apiKeyV1LeadRoutes.get('/:id', (req, res, next) =>
  container.resolve<LeadController>('LeadController').getLeadById(req, res, next),
);
// L4 leads:write — mesmo schema/validação da rota humana. Fora: delete,
// import, enrich, batch-update, export (spec).
apiKeyV1LeadRoutes.post(
  '/',
  guardLeadWriteBody,
  validateRequest(leadSchema),
  requireIdempotencyKey,
  auditApiKeyWrite('leads:write', 'Lead'),
  (req, res, next) =>
    container.resolve<LeadController>('LeadController').createLead(req, res, next),
);
apiKeyV1LeadRoutes.put(
  '/:id',
  guardLeadWriteBody,
  validateRequest(leadSchema.partial()),
  requireIdempotencyKey,
  auditApiKeyWrite('leads:write', 'Lead'),
  async (req, res, next) => {
    try {
      await requireLeadInOrganization(req, String(req.params.id));
    } catch (error) {
      next(error);
      return;
    }
    return container.resolve<LeadController>('LeadController').updateLead(req, res, next);
  },
);

export const apiKeyV1ContactRoutes = Router();
apiKeyV1ContactRoutes.use(rejectForgedOrganizationId);
apiKeyV1ContactRoutes.param('id', guardIdLength('Contato'));
apiKeyV1ContactRoutes.get('/', (req, res, next) =>
  container.resolve<ContactController>('ContactController').getContacts(req, res, next),
);
// Detalhe de contato expõe PII direta — mesma auditoria de acesso da rota humana.
apiKeyV1ContactRoutes.get('/:id', auditAccessMiddleware('Contact'), (req, res, next) =>
  container.resolve<ContactController>('ContactController').getContactById(req, res, next),
);

// L3 deals:read — lista via LeadUseCases com funil Negocio forçado e
// paginação limitada (o getDeals do crm360 devolve a lista inteira sem
// teto e engole erro como 200 []; aqui erro propaga e página tem teto).
export const apiKeyV1DealRoutes = Router();
apiKeyV1DealRoutes.use(rejectForgedOrganizationId);
apiKeyV1DealRoutes.param('leadId', guardIdLength('Negócio'));
apiKeyV1DealRoutes.get('/', async (req, res, next) => {
  try {
    const { organizationId } = (req as AuthRequest).user;
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const result = await container
      .resolve<LeadUseCases>('LeadUseCases')
      .findLeads(
        organizationId,
        status,
        clampQueryPage(req.query.page),
        clampQueryLimit(req.query.limit),
        'Negocio',
        query,
      );
    res.json({ success: true, data: result.data, meta: result.meta });
  } catch (error) {
    next(error);
  }
});
// O getDealItems humano filtra por org e devolve [] para lead de outra org;
// na v1 o contrato é 404 sem vazar existência — confere o lead na org da
// chave antes de listar os itens.
apiKeyV1DealRoutes.get('/:leadId/items', async (req, res, next) => {
  try {
    const { organizationId } = (req as unknown as AuthRequest).user;
    const lead = await container
      .resolve<LeadUseCases>('LeadUseCases')
      .findLeadById(organizationId, String(req.params.leadId));
    if (!lead) {
      next(new AppError('Negócio não encontrado.', 404));
      return;
    }
    return container.resolve<Crm360Controller>('Crm360Controller').getDealItems(req, res, next);
  } catch (error) {
    return next(error);
  }
});

// L4 deals:write — item e estágio. Fora: delete de item, convert,
// produtos/documentos/Stripe (spec). Mover para etapa "Negócios Ganhos"
// cai no gate CYC-007, que rejeita ator apikey:* (fechamento é humano).
apiKeyV1DealRoutes.param('id', guardIdLength('Negócio'));
apiKeyV1DealRoutes.post(
  '/:leadId/items',
  requireIdempotencyKey,
  auditApiKeyWrite('deals:write', 'CrmDealItem'),
  async (req, res, next) => {
    try {
      await requireLeadInOrganization(req, String(req.params.leadId));
      // Corpo parseado, como na rota humana: chaves desconhecidas descartadas.
      req.body = container.resolve<BodySchemaPort>('CrmDealItemSchema').parse(req.body);
    } catch (error) {
      next(error);
      return;
    }
    return container.resolve<Crm360Controller>('Crm360Controller').addDealItem(req, res, next);
  },
);
apiKeyV1DealRoutes.put(
  '/records/:id/stage',
  requireIdempotencyKey,
  auditApiKeyWrite('deals:write', 'Lead'),
  async (req, res, next) => {
    try {
      await requireLeadInOrganization(req, String(req.params.id));
      req.body = container.resolve<BodySchemaPort>('MoveCrmRecordSchema').parse(req.body);
    } catch (error) {
      next(error);
      return;
    }
    return container.resolve<Crm360Controller>('Crm360Controller').moveRecord(req, res, next);
  },
);

// L3 reports:read — só agregados da org da chave (handlers de analytics já
// escopam por organizationId do principal). Fora: export, heatmap,
// realtime-cockpit e unified-timeline (spec).
export const apiKeyV1ReportRoutes = Router();
apiKeyV1ReportRoutes.use(rejectForgedOrganizationId);
apiKeyV1ReportRoutes.get('/overview', (req, res, next) =>
  container.resolve<AnalyticsController>('AnalyticsController').getOverview(req, res, next),
);
apiKeyV1ReportRoutes.get('/dashboard', (req, res, next) =>
  container.resolve<AnalyticsController>('AnalyticsController').getDashboard(req, res, next),
);
apiKeyV1ReportRoutes.get('/sales-summary', (req, res, next) =>
  container.resolve<AnalyticsController>('AnalyticsController').getSalesSummary(req, res, next),
);
apiKeyV1ReportRoutes.get('/cohort', (req, res, next) =>
  container.resolve<AnalyticsController>('AnalyticsController').getCohort(req, res, next),
);
