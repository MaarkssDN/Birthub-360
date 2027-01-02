import { Router } from 'express';
import { container } from '../../../shared/di/container.js';
import {
  type Crm360ParityActivitiesPort,
  type Crm360ParityBoardPort,
  Crm360ParityController,
  type Crm360ParityDeps,
  type Crm360ParityLeadPort,
} from '../presentation/Crm360ParityController.js';

/**
 * N81 — as 6 rotas de paridade mobile que faltavam ao mapa
 * `CRM360_PARITY_ENDPOINT_MAP` (só `/overview` existia em crm360.routes.ts).
 *
 * Montagem: incluído em `crm360.routes.ts`, logo vivo hoje em `/api/crm/*`
 * atrás do mesmo `authenticateToken` + `requireTenant` do mount. O mapa do
 * cliente promete o prefixo `/api/crm360/*`, que não existe no bootstrap
 * (dono 22 Hugo, em execução — §14, não tocado aqui): se o G4 escolher o mapa
 * como canônico, basta o Hugo alias-montar este router exportado em
 * `/api/crm360` com os mesmos middlewares; se escolher as rotas reais
 * (80 Navi, PR #1565), o mapa é corrigido para cá. As duas saídas usam estas
 * mesmas rotas, sem duplicar handler.
 *
 * As portas são resolvidas por nome a cada requisição (padrão das rotas
 * irmãs): serviço não registrado vira indisponível tipado no controller,
 * nunca 500 nem sucesso fabricado.
 */
function resolvePort<T>(name: string): T | undefined {
  try {
    return container.resolve<T>(name);
  } catch {
    return undefined;
  }
}

function resolveDeps(): Crm360ParityDeps {
  return {
    leads: resolvePort<Crm360ParityLeadPort>('LeadUseCases'),
    board: resolvePort<Crm360ParityBoardPort>('Crm360UseCases'),
    activities: resolvePort<Crm360ParityActivitiesPort>('ActivityUseCases'),
  };
}

const controller = new Crm360ParityController(resolveDeps);

const router = Router();

router.get('/leads/:leadId', (req, res, next) => controller.getLeadDetail(req, res, next));
router.get('/leads/:leadId/timeline', (req, res, next) =>
  controller.getLeadTimeline(req, res, next),
);
router.get('/leads/:leadId/health-score', (req, res, next) =>
  controller.getCustomerHealthScore(req, res, next),
);
// Literal antes de qualquer padrão /deals/:leadId/* irmão: 'pipeline' nunca é leadId.
router.get('/deals/pipeline', (req, res, next) => controller.getDealsPipeline(req, res, next));
router.get('/activities', (req, res, next) => controller.getActivitiesFeed(req, res, next));
router.get('/inbox', (req, res, next) => controller.getOmnichannelInbox(req, res, next));

export const crm360ParityRoutes = router;
