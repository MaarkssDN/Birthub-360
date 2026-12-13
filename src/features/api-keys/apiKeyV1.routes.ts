// src/features/api-keys/apiKeyV1.routes.ts
//
// Superfície máquina-a-máquina /api/v1, somente leitura (lotes L2+L3 da
// spec do Ciro 20): adaptadores finos sobre os mesmos controllers/use cases
// das rotas humanas — nenhuma regra de negócio duplicada e nenhum
// afrouxamento do RBAC humano (papel 'API' continua barrado em requireRole).
// Cada mount em src/bootstrap/routes.ts declara o escopo exigido via
// apiKeyAuth(scope); rota sem escopo declarado não é montada (fail-closed
// por construção). Fora daqui: escrita, export, delete, import, enrich,
// heatmap/timeline (spec, tabela de mapeamento) — lotes próprios, se
// Marcelo conceder. As travas de ativação seguem desligadas por padrão;
// montar a rota não ativa nada.

import { type NextFunction, type Request, type Response, Router } from 'express';
import { auditAccessMiddleware } from '../../lib/security/auditLog.middleware.js';
import { container } from '../../shared/di/container.js';
import { clampQueryLimit, clampQueryPage } from '../../shared/http/queryLimit.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import type { AnalyticsController } from '../analytics/presentation/AnalyticsController.js';
import type { ContactController } from '../contacts/presentation/ContactController.js';
import type { LeadUseCases } from '../crm/application/LeadUseCases.js';
import type { LeadController } from '../crm/presentation/LeadController.js';
import type { Crm360Controller } from '../crm360/presentation/Crm360Controller.js';

/**
 * organizationId vem só da chave. Query forjada é rejeitada (400) em vez de
 * ignorada em silêncio, para o integrador perceber o erro de contrato.
 */
function rejectForgedOrganizationId(req: Request, _res: Response, next: NextFunction): void {
  if ('organizationId' in req.query) {
    next(new AppError('organizationId é resolvido pela API key e não deve ser enviado.', 400));
    return;
  }
  next();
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
    const { organizationId } = (req as AuthRequest).user;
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
