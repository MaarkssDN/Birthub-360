// src/features/api-keys/apiKeyV1.routes.ts
//
// Superfície máquina-a-máquina /api/v1, piloto somente leitura (lote L2 da
// spec do Ciro 20): adaptadores finos sobre os mesmos controllers das rotas
// humanas — nenhuma regra de negócio duplicada e nenhum afrouxamento do
// RBAC humano (papel 'API' continua barrado em requireRole). Cada mount em
// src/bootstrap/routes.ts declara o escopo exigido via apiKeyAuth(scope);
// rota sem escopo declarado não é montada (fail-closed por construção).
// Fora do piloto: escrita, export, delete, import, enrich (spec, tabela de
// mapeamento) — entram em lotes próprios, se Marcelo conceder.

import { type NextFunction, type Request, type Response, Router } from 'express';
import { auditAccessMiddleware } from '../../lib/security/auditLog.middleware.js';
import { container } from '../../shared/di/container.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import type { ContactController } from '../contacts/presentation/ContactController.js';
import type { LeadController } from '../crm/presentation/LeadController.js';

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
