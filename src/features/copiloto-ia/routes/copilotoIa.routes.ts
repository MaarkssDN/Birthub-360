import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env } from '../../../config/env.js';
import {
  COPILOTO_IA_MANAGEMENT_ROLES,
  COPILOTO_IA_ROLES,
} from '../../../lib/auth/authorization.js';
import { container } from '../../../shared/di/container.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import type { CopilotoIaController } from '../presentation/CopilotoIaController.js';

const router = Router();

// Camada de autorização própria da rota, além de `authenticateToken`/`requireTenant` já aplicados
// no mount de `src/bootstrap/routes.ts` — defesa em profundidade, mesmo padrão de
// `commercial-intelligence`/`mesa-tratamento`.
router.use(requireRole([...COPILOTO_IA_ROLES]));

// Camada extra (defesa em profundidade dupla, mesmo padrão de `managementRoles` em
// bitrix.routes.ts): configurar o mapeamento de campo e disparar o writeback real no Bitrix são
// mais restritos que o resto do módulo (ADMIN/GESTOR, não CLOSER/SDR).
const managementRoles = requireRole([...COPILOTO_IA_MANAGEMENT_ROLES]);

// Limitador dedicado só do endpoint que chama o gateway de IA (mesmo desenho
// SEC-008b/commercial-intelligence: por organização, não por IP). Store em
// memória nesta fatia — limite por processo; compartilhar via Redis é a
// evolução registrada para os limitadores (Tália 25), sem mudar a cota aqui.
const contextualAssistantLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.AI_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) =>
    (req as AuthRequest).user?.organizationId || ipKeyGenerator(req.ip || 'unknown'),
  message: {
    success: false,
    error: 'Muitas chamadas de IA para esta organização — tente novamente em alguns minutos.',
  },
});

function resolve(): CopilotoIaController {
  return container.resolve<CopilotoIaController>('CopilotoIaController');
}

router.get('/leads/lookup', (req, res, next) => resolve().lookupLead(req, res, next));
router.get('/leads/search', (req, res, next) => resolve().searchLeads(req, res, next));
// Copiloto comercial contextual (Luca 74): chat governado pela matriz Ada.
router.post('/contextual-assistant', contextualAssistantLimiter, (req, res, next) =>
  resolve().askContextualAssistant(req, res, next),
);
router.post('/conversations', (req, res, next) => resolve().createConversation(req, res, next));
router.get('/conversations', (req, res, next) => resolve().listConversations(req, res, next));
router.get('/conversations/:id', (req, res, next) => resolve().getConversation(req, res, next));
router.post('/conversations/:id/start', (req, res, next) => resolve().startCapture(req, res, next));
router.post('/conversations/:id/stop', (req, res, next) => resolve().stopCapture(req, res, next));
router.post('/conversations/:id/ready', (req, res, next) => resolve().markReady(req, res, next));
router.post('/conversations/:id/fail', (req, res, next) => resolve().markFailed(req, res, next));
router.post('/conversations/:id/cancel', (req, res, next) => resolve().cancel(req, res, next));
router.post('/conversations/:id/consent', (req, res, next) =>
  resolve().recordConsent(req, res, next),
);
router.post('/conversations/:id/audio/upload-url', (req, res, next) =>
  resolve().requestAudioUploadUrl(req, res, next),
);
router.post('/conversations/:id/audio/complete', (req, res, next) =>
  resolve().completeAudioUpload(req, res, next),
);
router.post('/conversations/:id/transcript-segments', (req, res, next) =>
  resolve().addTranscriptSegments(req, res, next),
);
router.post('/conversations/:id/insights', (req, res, next) =>
  resolve().createInsight(req, res, next),
);
router.get('/conversations/:id/insights', (req, res, next) =>
  resolve().listInsights(req, res, next),
);
router.post('/conversations/:id/crm-field-suggestions', (req, res, next) =>
  resolve().createCrmFieldSuggestion(req, res, next),
);
router.patch('/crm-field-suggestions/:id/approve', (req, res, next) =>
  resolve().approveCrmFieldSuggestion(req, res, next),
);
router.patch('/crm-field-suggestions/:id/reject', (req, res, next) =>
  resolve().rejectCrmFieldSuggestion(req, res, next),
);
router.get('/leads/:leadId/deal-health', (req, res, next) =>
  resolve().listDealHealthSnapshots(req, res, next),
);
router.post('/leads/:leadId/deal-health', (req, res, next) =>
  resolve().createDealHealthSnapshot(req, res, next),
);

// ─── Onda 6 — Coaching + Handoff ────────────────────────────────────────
router.get('/conversations/:id/coaching', (req, res, next) =>
  resolve().getCoachingEvaluation(req, res, next),
);
router.get('/conversations/:id/handoff', (req, res, next) =>
  resolve().getHandoffSummary(req, res, next),
);

// ─── Onda 7 — SLA/tempo de resposta no WhatsApp ────────────────────────────
router.get('/leads/:leadId/whatsapp-response-time', (req, res, next) =>
  resolve().getWhatsAppResponseTimeStats(req, res, next),
);
// ─── Trilha C.1 — Next Best Action (Próxima Melhor Ação) ───────────────────
router.get('/leads/:leadId/next-best-action', (req, res, next) =>
  resolve().getNextBestAction(req, res, next),
);

// ─── Onda 4 — mapeamento de campo Bitrix + writeback (ADMIN/GESTOR) ────────
router.get('/bitrix-field-mappings', managementRoles, (req, res, next) =>
  resolve().listBitrixFieldMappings(req, res, next),
);
router.post('/bitrix-field-mappings', managementRoles, (req, res, next) =>
  resolve().upsertBitrixFieldMapping(req, res, next),
);
router.delete('/bitrix-field-mappings/:id', managementRoles, (req, res, next) =>
  resolve().deleteBitrixFieldMapping(req, res, next),
);
router.post('/crm-field-suggestions/:id/writeback', managementRoles, (req, res, next) =>
  resolve().writebackCrmFieldSuggestion(req, res, next),
);

export const copilotoIaRoutes = router;
