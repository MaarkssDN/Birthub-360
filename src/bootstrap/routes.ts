import type { Express } from 'express';
import { activityRoutes } from '../features/activities/routes/activity.routes.js';
import { analyticsRoutes } from '../features/analytics/routes/analytics.routes.js';
import { eventsRoutes } from '../features/analytics/routes/events.routes.js';
import { apiKeyAuth, apiKeyAuthByMethod } from '../features/api-keys/apiKey.middleware.js';
import { apiKeyRoutes } from '../features/api-keys/apiKey.routes.js';
import {
  apiKeyV1ContactRoutes,
  apiKeyV1DealRoutes,
  apiKeyV1LeadRoutes,
  apiKeyV1ReportRoutes,
} from '../features/api-keys/apiKeyV1.routes.js';
import { attachmentRoutes } from '../features/attachments/routes/attachment.routes.js';
import { authExtraRoutes } from '../features/auth/routes/auth-extra.routes.js';
import { automationRoutes } from '../features/automations/routes/automation.routes.js';
import { usageRoutes } from '../features/billing/routes/usage.routes.js';
import { bugReportRouter } from '../features/bug-reports/routes/bugReport.routes.js';
import { cadenceRoutes } from '../features/cadence/cadence.routes.js';
import {
  privateBookingRouter,
  publicBookingRouter,
} from '../features/calendar/routes/booking.routes.js';
import { commercialIntelligenceRoutes } from '../features/commercial-intelligence/routes/commercialIntelligence.routes.js';
import { companyRoutes } from '../features/companies/routes/company.routes.js';
import { contactRoutes } from '../features/contacts/routes/contact.routes.js';
import { copilotoIaRoutes } from '../features/copiloto-ia/routes/copilotoIa.routes.js';
import { companyDedupRoutes } from '../features/crm/routes/companyDedup.routes.js';
import { leadRoutes } from '../features/crm/routes/lead.routes.js';
import { leadDedupRoutes } from '../features/crm/routes/leadDedup.routes.js';
import { savedViewRoutes } from '../features/crm/routes/savedView.routes.js';
import { crm360Routes } from '../features/crm360/routes/crm360.routes.js';
import { featureFlagsRouter } from '../features/feature-flags/routes/featureFlags.routes.js';
import { gamificationRoutes } from '../features/gamification/routes/gamification.routes.js';
import { birthVoiceRoutes } from '../features/integrations/birth-voice/birthVoice.routes.js';
import { bitrixRoutes } from '../features/integrations/bitrix/bitrix.routes.js';
import { hubTasksRoutes } from '../features/integrations/bitrix/hubTasks.routes.js';
import { emailRoutes } from '../features/integrations/email/email.routes.js';
import { googleRoutes } from '../features/integrations/google/google.routes.js';
import { omieRoutes } from '../features/integrations/omie/omie.routes.js';
import { integrationsPingRoutes } from '../features/integrations/routes/integrationsPing.routes.js';
import { externalCrmRoutes } from '../features/integrations/shared/externalCrm.routes.js';
import { slackRoutes } from '../features/integrations/slack/slack.routes.js';
import { stripeRoutes } from '../features/integrations/stripe/stripe.routes.js';
import { threecxRoutes } from '../features/integrations/threecx/threecx.routes.js';
import {
  evolutionWebhookRoutes,
  whatsappRoutes,
} from '../features/integrations/whatsapp/whatsapp.routes.js';
import { agentRoutes } from '../features/intelligence/routes/agent.routes.js';
import { commercialAgentRoutes } from '../features/intelligence/routes/commercial-agent.routes.js';
import { intelligenceRoutes } from '../features/intelligence/routes/intelligence.routes.js';
import { promptRoutes } from '../features/intelligence/routes/prompt.routes.js';
import { accessRequestRoutes } from '../features/job-roles/routes/accessRequest.routes.js';
import { agentBuilderRoutes } from '../features/job-roles/routes/agentBuilder.routes.js';
import { agentBusRoutes } from '../features/job-roles/routes/agentBus.routes.js';
import { agentCatalogRoutes } from '../features/job-roles/routes/agentCatalog.routes.js';
import { capabilityRoutes } from '../features/job-roles/routes/capability.routes.js';
import { jobRoleRoutes } from '../features/job-roles/routes/jobRole.routes.js';
import { memoryRoutes } from '../features/job-roles/routes/memory.routes.js';
import { roleSupervisorRoutes } from '../features/job-roles/routes/roleSupervisor.routes.js';
import { workspaceRoutes } from '../features/job-roles/routes/workspace.routes.js';
import { knowledgeRoutes } from '../features/knowledge/knowledge.routes.js';
import { publicLeadCaptureRouter } from '../features/landing/routes/leadCapture.routes.js';
import { dsrRequestRoutes } from '../features/lgpd/dsrRequest.routes.js';
import { lgpdRouter } from '../features/lgpd/lgpd.routes.js';
import { accountIntelligenceRoutes } from '../features/market-intelligence/server/accountIntelligence.routes.js';
import { marketIntelligenceCompanyRoutes } from '../features/market-intelligence/server/marketIntelligenceCompany.routes.js';
import { mesaTratamentoRoutes } from '../features/mesa-tratamento/routes/mesaTratamento.routes.js';
import { mobileFieldMeetingRoutes } from '../features/mobile/server/mobileFieldMeeting.routes.js';
import { moduleAccessRoutes } from '../features/module-access/routes/moduleAccess.routes.js';
import { noteRoutes } from '../features/notes/routes/note.routes.js';
import { notificationRoutes } from '../features/notifications/notification.routes.js';
import { sseService } from '../features/notifications/sse.service.js';
import { onboardingProgressRoutes } from '../features/onboarding/server/onboardingProgress.routes.js';
import { organizationModulesRoutes } from '../features/organization-modules/routes/organizationModules.routes.js';
import { livingPlaybookRoutes } from '../features/playbook/living-playbook/routes/living-playbook.routes.js';
import { objectionMatrixRoutes } from '../features/playbook/objection-matrix/routes/objection-matrix.routes.js';
import { qualificationMatrixRoutes } from '../features/playbook/qualification-matrix/routes/qualification-matrix.routes.js';
import { prospectingRoutes } from '../features/prospecting/routes/prospecting.routes.js';
import { prospectingToolsRoutes } from '../features/prospecting/routes/prospecting-tools.routes.js';
import { publicLeadRoutes } from '../features/public-leads/publicLead.routes.js';
import { roleplayRoutes } from '../features/roleplay/routes/roleplay.routes.js';
import { salesOrchestrationRoutes } from '../features/sales-orchestration/server/salesOrchestration.routes.js';
import { pillarSettingsRoutes } from '../features/settings/routes/pillarSettings.routes.js';
import { socialSellingRoutes } from '../features/social-selling/server/socialSelling.routes.js';
import { teamRoutes } from '../features/team/routes/team.routes.js';
import { voiceCommandRoutes } from '../features/voice-hub/commands/voice-command.routes.js';
import { COMMERCIAL_INTELLIGENCE_ROLES, COPILOTO_IA_ROLES } from '../lib/auth/authorization.js';
import {
  apiNotFoundOrMethodNotAllowed,
  unsupportedMethodGuard,
} from '../shared/http/methodNotAllowed.js';
import { type AuthRequest, authenticateToken } from '../shared/middlewares/authenticateToken.js';
import { requireTenant } from '../shared/middlewares/authorization.js';
import { idempotencyKeyMiddleware } from '../shared/middlewares/idempotencyKey.js';
import { requireRole } from '../shared/middlewares/requireRole.js';
import { unavailableLegacyModule } from './legacyModuleGate.js';

/**
 * Monta todas as rotas de API protegidas (autenticação + tenant + papel, conforme o módulo) e o
 * fallback 404 de `/api/*`. Deve ser montado depois do parser JSON, do handler de auth e do
 * BullBoard, e antes do fallback de frontend — mesma posição do server.ts original.
 */
export function mountFeatureRoutes(app: Express): void {
  // 405 para método não suportado (TRACE/QUERY...) ANTES dos gates de autenticação abaixo (ST204).
  app.use('/api', unsupportedMethodGuard(app));
  // Precisa vir ANTES de '/api/companies': o path de 1 segmento
  // '/api/companies/market-intelligence' colidiria com companyRoutes 'GET /:id' (que trataria
  // "market-intelligence" como um id de empresa) se companyRoutes fosse verificado primeiro. Ver
  // o comentário de topo de marketIntelligenceCompany.routes.ts.
  app.use(
    '/api/companies/market-intelligence',
    authenticateToken,
    requireTenant,
    marketIntelligenceCompanyRoutes,
  );
  // Montado ANTES de /api/companies pelo mesmo motivo do /api/leads/dedup acima.
  app.use('/api/companies/dedup', authenticateToken, requireTenant, companyDedupRoutes);
  app.use('/api/companies', authenticateToken, requireTenant, companyRoutes);
  app.use('/api/contacts', authenticateToken, requireTenant, contactRoutes);
  // Montado ANTES de /api/leads de propósito: rota mais específica primeiro (mesmo que hoje não
  // colida com nenhum padrão de lead.routes.ts, evita qualquer ambiguidade futura).
  app.use('/api/leads/dedup', authenticateToken, requireTenant, leadDedupRoutes);
  // idempotencyKeyMiddleware: dedup por X-Idempotency-Key namespaced por org (outbox mobile,
  // Agente 85). Sem header → passthrough; só cacheia respostas 2xx. Ver src/shared/middlewares/
  // idempotencyKey.ts — store em memória (limitação documentada, persistência → handoff 01).
  app.use('/api/leads', authenticateToken, requireTenant, idempotencyKeyMiddleware, leadRoutes);
  // Endpoint PÚBLICO da landing (sem authenticateToken / requireTenant). Prefixo
  // /api/public/demo-leads propositalmente distinto do /api/leads autenticado — não abre
  // o CRM. O tenant é resolvido só por LANDING_LEAD_ORGANIZATION_ID no servidor.
  app.use('/api/public/demo-leads', publicLeadRoutes);
  app.use('/api/crm/saved-views', authenticateToken, requireTenant, savedViewRoutes);
  app.use('/api/crm', authenticateToken, requireTenant, crm360Routes);
  app.use(
    '/api/playbook/qualification-matrix',
    authenticateToken,
    requireTenant,
    qualificationMatrixRoutes,
  );
  app.use(
    '/api/playbook/objection-matrix',
    authenticateToken,
    requireTenant,
    objectionMatrixRoutes,
  );
  app.use('/api/playbook/living-playbook', authenticateToken, requireTenant, livingPlaybookRoutes);
  // CREATE_NOTE do outbox mobile (Agente 85) também precisa de dedup — este mount é separado
  // de /api/leads, então o middleware é reaplicado aqui.
  app.use(
    '/api/leads/:leadId/notes',
    authenticateToken,
    requireTenant,
    idempotencyKeyMiddleware,
    noteRoutes,
  );
  // CRM-004: Note deixou de ser exclusiva de Lead — mesmo router, montado também nos prefixos de
  // Company/Contact (NoteController resolve a entidade pelo param que realmente chegou).
  app.use('/api/companies/:companyId/notes', authenticateToken, requireTenant, noteRoutes);
  app.use('/api/contacts/:contactId/notes', authenticateToken, requireTenant, noteRoutes);
  // CRM-005: primeiro modelo de anexo/arquivo para CRM — mesmo padrão de montagem em três
  // prefixos usado acima por noteRoutes.
  app.use('/api/leads/:leadId/attachments', authenticateToken, requireTenant, attachmentRoutes);
  app.use(
    '/api/companies/:companyId/attachments',
    authenticateToken,
    requireTenant,
    attachmentRoutes,
  );
  app.use(
    '/api/contacts/:contactId/attachments',
    authenticateToken,
    requireTenant,
    attachmentRoutes,
  );
  app.use('/api/activities', authenticateToken, requireTenant, activityRoutes);
  app.use('/api/mesa-tratamento', authenticateToken, requireTenant, mesaTratamentoRoutes);
  app.use('/api/prospecting', authenticateToken, requireTenant, prospectingRoutes);
  app.use('/api/prospecting/tools', authenticateToken, requireTenant, prospectingToolsRoutes);
  // authenticateToken já rodou pra estas 3 (junto com o aiLimiter, ver SEC-008b em rateLimiters.ts) —
  // só falta requireTenant aqui, chamar de novo seria uma segunda consulta de sessão redundante.
  app.use('/api/intelligence', requireTenant, intelligenceRoutes);
  app.use('/api/commercial-agent', authenticateToken, requireTenant, commercialAgentRoutes);
  app.use('/api/prompts', authenticateToken, requireTenant, promptRoutes);
  app.use('/api/analytics', authenticateToken, requireTenant, analyticsRoutes);
  app.use('/api/events', authenticateToken, requireTenant, eventsRoutes);
  // Comercial Inteligente — módulo executivo restrito (ver AGENTS.md/CLAUDE.md e
  // src/lib/auth/authorization.ts). `requireRole` aqui é defesa em profundidade: o router em
  // commercialIntelligence.routes.ts já se protege sozinho (router.use(requireRole(...))), mas
  // o mount explícito garante que NENHUM caminho de acesso a este módulo (direto por URL,
  // include futuro em outro arquivo, etc.) escapa da checagem de papel no servidor.
  app.use(
    '/api/commercial-intelligence',
    authenticateToken,
    requireTenant,
    requireRole([...COMMERCIAL_INTELLIGENCE_ROLES]),
    commercialIntelligenceRoutes,
  );
  // Copiloto Comercial IA (fundação — Onda 1). `requireRole` aqui é defesa em profundidade: o
  // router em copilotoIa.routes.ts já se protege sozinho (router.use(requireRole(...))), mesmo
  // desenho do mount de Comercial Inteligente logo acima.
  app.use(
    '/api/copiloto-ia',
    authenticateToken,
    requireTenant,
    requireRole([...COPILOTO_IA_ROLES]),
    copilotoIaRoutes,
  );
  app.use('/api/roleplay', authenticateToken, requireTenant, roleplayRoutes);
  app.use('/api/knowledge', requireTenant, knowledgeRoutes);
  app.use('/api/lgpd', authenticateToken, requireTenant, lgpdRouter);
  app.use('/api/feature-flags', authenticateToken, requireTenant, featureFlagsRouter);
  // authenticateToken + bugReportLimiter já rodaram pra esta rota (ver rateLimiters.ts) — só
  // falta requireTenant aqui, mesmo padrão de /api/intelligence.
  app.use('/api/bug-reports', requireTenant, bugReportRouter);
  app.use('/api/notifications', authenticateToken, requireTenant, notificationRoutes);

  app.get('/api/notifications/stream', authenticateToken, requireTenant, (req, res) => {
    const { organizationId } = (req as AuthRequest).user;
    sseService.addClient(req, res, organizationId);
  });

  app.use('/api/automations', authenticateToken, requireTenant, automationRoutes);
  // ADMIN-only: consumo/custo de IA da organização. A Sidebar (src/components/layout/Sidebar.tsx)
  // já trata este item como admin-only na navegação — este era o lado que faltava (rota
  // administrativa sem autorização real por cargo, achado da Onda 1/Roadmap v2, Agente 02).
  app.use(
    '/api/usage',
    authenticateToken,
    requireTenant,
    requireRole(['ADMIN', 'GESTOR']),
    usageRoutes,
  );
  // Coaching semanal por IA (Piloto 007) — cada vendedor só gera o próprio, sem restrição de papel.
  app.use('/api/gamification', authenticateToken, requireTenant, gamificationRoutes);
  // Webhook da Evolution API (Blueprint 45 Onda 1): quem chama é o container da Evolution
  // (rede interna), sem sessão de usuário — autenticação própria por segredo em header +
  // validação de tenant no handler. Montado ANTES do mount autenticado abaixo; só expõe
  // POST /api/whatsapp/evolution/webhook.
  app.all('/api/whatsapp/evolution/webhook', (req, res, next) => {
    if (req.method === 'POST') return next();
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Método não permitido' });
  });
  app.use('/api/whatsapp', evolutionWebhookRoutes);
  app.use('/api/whatsapp', authenticateToken, requireTenant, whatsappRoutes);
  app.use('/api/integrations/birth-voice', authenticateToken, requireTenant, birthVoiceRoutes);
  app.use('/api/integrations/3cx', authenticateToken, requireTenant, threecxRoutes);

  // Imported legacy modules do not yet share the canonical identity and tenant data model.
  // Never execute their routers against the shared database before those adapters are verified.
  app.use('/api/voice-commands', authenticateToken, requireTenant, voiceCommandRoutes);
  app.use('/api/voice-hub', authenticateToken, requireTenant, unavailableLegacyModule('voice-hub'));
  app.use('/api/outbound', authenticateToken, requireTenant, unavailableLegacyModule('outbound'));
  app.use(
    '/api/dialer-3cx',
    authenticateToken,
    requireTenant,
    unavailableLegacyModule('dialer-3cx'),
  );

  app.use('/api/integrations/email', authenticateToken, requireTenant, emailRoutes);
  app.use('/api/integrations/slack', authenticateToken, requireTenant, slackRoutes);
  app.use('/api/integrations/stripe', authenticateToken, requireTenant, stripeRoutes);
  app.use('/api/integrations/omie', authenticateToken, requireTenant, omieRoutes);
  app.use('/api/google', authenticateToken, requireTenant, googleRoutes);
  app.use('/api/bitrix', authenticateToken, requireTenant, bitrixRoutes);
  app.use('/api/integrations/external-crm', authenticateToken, requireTenant, externalCrmRoutes);
  app.use('/api/integrations', authenticateToken, requireTenant, integrationsPingRoutes);
  app.use('/api/bitrix', authenticateToken, requireTenant, hubTasksRoutes);
  app.use('/api/team', authenticateToken, requireTenant, teamRoutes);
  app.use('/api/module-access', authenticateToken, requireTenant, moduleAccessRoutes);
  // Módulos de produto da organização + conclusão do /setup (SetupWizard). Antes não existia rota
  // e o /setup caía no 404 catch-all de /api abaixo (P0 #693).
  app.use('/api/organization-modules', authenticateToken, requireTenant, organizationModulesRoutes);
  // Progresso de onboarding por usuário no servidor (B2-17) — fatia desligada por padrão:
  // sem a flag ONBOARDING_SERVER_PROGRESS_ENABLED na organização, GET/PUT respondem 404.
  app.use('/api/onboarding/progress', authenticateToken, requireTenant, onboardingProgressRoutes);
  // Settings por pilar (Onda F1) — persistência real em `Setting` por org.
  // GET para o tenant; PUT restrito a ADMIN dentro do próprio router.
  app.use('/api/settings/pillars', authenticateToken, requireTenant, pillarSettingsRoutes);
  // Fundação Multi-Cargo (PROMPT 1) — catálogo de cargos/agentes é leitura livre por usuário
  // autenticado; gestão de atribuição de cargo (`/assignments/**`) exige ADMIN dentro do próprio
  // router (mesmo padrão de team.routes.ts/moduleAccess.routes.ts).
  app.use('/api/job-roles', authenticateToken, requireTenant, jobRoleRoutes);
  app.use('/api/agents', authenticateToken, requireTenant, agentCatalogRoutes);
  app.use('/api/capabilities', authenticateToken, requireTenant, capabilityRoutes);
  app.use('/api/role-supervisor', authenticateToken, requireTenant, roleSupervisorRoutes);
  // PROMPT 6 — Workspaces por Login/Cargo: mesmo padrão de mount independente de
  // /api/module-access (rota "me" própria, não aninhada em /api/job-roles).
  app.use('/api/workspace', authenticateToken, requireTenant, workspaceRoutes);
  // PROMPT 7 — Cross-Role Authorization + Aprovações: mesmo padrão de mount independente.
  app.use('/api/access-requests', authenticateToken, requireTenant, accessRequestRoutes);
  // PROMPT 8 — Agent Bus + Handoffs: mesmo padrão de mount independente.
  app.use('/api/agent-bus', authenticateToken, requireTenant, agentBusRoutes);
  // PROMPT 9 — Memória + Aprendizado Contínuo Governado: mesmo padrão de mount independente.
  app.use('/api/memory', authenticateToken, requireTenant, memoryRoutes);
  // PROMPT 10 — Agent Builder / Fábrica de Agentes: mesmo padrão de mount independente.
  app.use('/api/agent-builder', authenticateToken, requireTenant, agentBuilderRoutes);
  app.use('/api/auth-extra', authenticateToken, requireTenant, authExtraRoutes);
  // Gestão de API keys do tenant — só ADMIN cria/lista/revoga (MEL-07).
  app.use('/api/api-keys', authenticateToken, requireTenant, requireRole(['ADMIN']), apiKeyRoutes);
  // Superfície máquina-a-máquina /api/v1 (L2+L3 leitura, L4 escrita):
  // cada mount declara o escopo por método; ativação controlada por kill
  // switch global + flag por organização, ambas desligadas por padrão
  // (apiKey.activation.ts) — montar não ativa.
  app.use(
    '/api/v1/leads',
    apiKeyAuthByMethod({ GET: 'leads:read', POST: 'leads:write', PUT: 'leads:write' }),
    requireTenant,
    apiKeyV1LeadRoutes,
  );
  app.use('/api/v1/contacts', apiKeyAuth('contacts:read'), requireTenant, apiKeyV1ContactRoutes);
  app.use(
    '/api/v1/deals',
    apiKeyAuthByMethod({ GET: 'deals:read', POST: 'deals:write', PUT: 'deals:write' }),
    requireTenant,
    apiKeyV1DealRoutes,
  );
  app.use('/api/v1/reports', apiKeyAuth('reports:read'), requireTenant, apiKeyV1ReportRoutes);
  app.use('/api/agent', requireTenant, agentRoutes);
  app.use('/api/cadence', authenticateToken, requireTenant, cadenceRoutes);
  app.use('/api/calendar/booking-links', privateBookingRouter);
  app.use('/api/calendar/book', publicBookingRouter);
  // Canal público de solicitação DSR (LGPD art. 18) — sem authenticateToken/
  // requireTenant (o titular não tem conta); tenant resolvido no servidor,
  // rate limit dedicado em rateLimiters.ts. Montado ANTES de '/api/public'
  // para não depender da ordem de fallthrough do router da landing.
  app.use('/api/public/data-subject-requests', dsrRequestRoutes);
  // Captura pública de lead da landing — sem authenticateToken/requireTenant (o lead
  // ainda não tem conta). Rate limit dedicado em rateLimiters.ts; sem persistência em
  // banco, o envio real é por e-mail (ver leadCapture.routes.ts).
  app.use('/api/public', publicLeadCaptureRouter);

  // Rotas de inteligência de conta (LDR, /accounts/...) — checagem de papel própria
  // (requireRole dentro do router).
  app.use('/api/market-intelligence', authenticateToken, requireTenant, accountIntelligenceRoutes);
  app.use('/api/sales-orchestration', authenticateToken, requireTenant, salesOrchestrationRoutes);
  app.use('/api/social-selling', authenticateToken, requireTenant, socialSellingRoutes);
  app.use(
    '/api/mobile',
    authenticateToken,
    requireTenant,
    idempotencyKeyMiddleware,
    mobileFieldMeetingRoutes,
  );

  // Qualquer /api/* que não bateu em nenhuma rota acima deve 404 aqui, e nunca
  // cair no fallback do Vite/SPA (mountFrontend, em frontend.ts): em dev, `vite.middlewares`
  // reprocessa requisições sem arquivo correspondente e isso re-executa toda a cadeia de
  // middlewares (incluindo o apiLimiter) repetidamente para a mesma requisição,
  // estourando o rate limit em segundos com uma única chamada a um endpoint
  // inexistente (ex.: /api/analytics/overview, que nunca teve rota registrada).
  // Caminho que existe para outro método (ex.: QUERY/DELETE em rota só-GET) → 405 + Allow
  // (ST204 do Schemathesis); caminho inexistente continua 404.
  app.use('/api', apiNotFoundOrMethodNotAllowed(app));
}
