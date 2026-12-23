import { randomUUID } from 'node:crypto';
import { ReportSource } from '@prisma/client';
import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import {
  analyzeCompetitors,
  analyzeSentiment,
  categorizeLead,
  createColdCallScript,
  draftFollowUp,
  evaluateDealRisk,
  extractActionItems,
  extractKeywords,
  generateElevatorPitch,
  generateEmailDraft,
  generateLinkedInMessage,
  generateMeetingAgenda,
  generateObjectionHandling,
  identifyPainPoints,
  type PiiValue,
  predictConversionScore,
  scoreLeadQuality,
  suggestNextAction,
  summarizeLead,
  summarizeMeetingNotes,
  translateText,
} from '../../../lib/ai/features.js';
import {
  createRequestAbortSignal,
  getGroqTelemetrySnapshot,
  logAiUsage,
  runWithinRequestBudget,
} from '../../../lib/ai/gateway.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { leadsQueue } from '../../../lib/queue/index.js';
import { clampQueryLimit } from '../../../shared/http/queryLimit.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { sendError } from '../../../shared/middlewares/errorHandler.js';
import { requirePlatformOperator } from '../../../shared/middlewares/requirePlatformOperator.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import { validateRequest } from '../../../shared/middlewares/validateRequest.js';
import { aiService } from '../services/ai.service.js';
import { listAiSettings, saveAiSettings } from '../services/ai-settings.service.js';
import {
  appendAssistantTurn,
  listAssistantHistory,
} from '../services/assistant-history.service.js';
import {
  compensateIntentNow,
  confirmCompensationIntent,
  createCompensationIntent,
  recoverExpiredCompensationIntents,
} from '../services/compensation-intent.service.js';
import {
  assertPiiExternalConsent,
  PiiConsentRequiredError,
} from '../services/guardrails.service.js';
import {
  approvePendingAction,
  discardPendingAction,
  listActionsAwaitingOutcome,
  listFailedApprovedActions,
  listPendingActions,
  recordActionOutcome,
  retryPendingAction,
} from '../services/pending-actions.service.js';
import {
  cleanRoleplayCopyText,
  finishRoleplaySession,
  listRoleplaySessions,
} from '../services/roleplay-session.service.js';
import { generateAssistantStream } from '../services/studio/generators/assistant.js';
import {
  assistantRequestSchema,
  type StudioGenerationRequest,
  studioGenerationSchema,
  studioService,
} from '../services/studio.service.js';
import { analyzeOrgWinLoss, persistWinLossReport } from '../services/winLossAnalysis.worker.js';
import { aiSuiteRouter } from './ai-suite.routes.js';
import { reportRoutes } from './report.routes.js';
import { swarmObservabilityRoutes } from './swarm-observability.routes.js';

const router = Router();

router.use('/suite', aiSuiteRouter);

// Telemetria em tempo real da Groq Cloud (TTFT, tokens, custo estimado)
router.get(
  '/telemetry/groq',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = (req as AuthRequest).user?.organizationId;
      const snapshot = await getGroqTelemetrySnapshot(organizationId);
      res.json({ success: true, data: snapshot });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  '/studio',
  validateRequest(studioGenerationSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const { signal, cleanup, deadlineAt } = createRequestAbortSignal(res);
    try {
      const result = await studioService.generate(req.body as StudioGenerationRequest, {
        signal,
        deadlineAt,
      });
      if (!signal.aborted) res.json({ result });
    } catch (error: any) {
      if (signal.aborted) return;
      logger.error({ err: error }, 'Error generating AI studio artifact');
      next(error);
    } finally {
      cleanup();
    }
  },
);

// Custom AI Tools (DT-006: persistência real no PostgreSQL via Prisma)
router.get(
  '/tools/custom',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const tools = await prisma.customAiTool.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ success: true, data: tools });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  '/tools/custom',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const { name, category, prompt } = req.body;
      if (!name || !category || !prompt) {
        res.status(400).json({ success: false, error: 'name, category e prompt são obrigatórios' });
        return;
      }
      const tool = await prisma.customAiTool.create({
        data: {
          organizationId,
          name,
          category,
          prompt,
        },
      });
      res.json({ success: true, data: tool });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  '/tools/custom/:id',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const { id } = req.params;
      await prisma.customAiTool.deleteMany({
        where: { id: String(id), organizationId },
      });
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  },
);

// Histórico de conversa do Chatbook (AssistantMessage) — GET carrega ao montar/trocar de marca,
// POST /studio/stream grava os dois turnos (usuário + assistente) ao final de cada resposta.
router.get(
  '/chatbook/history',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const brand = cleanRoleplayCopyText(String(req.query.brand || '')).toLowerCase();
      if (brand !== 'geral') {
        res.status(400).json({ success: false, error: 'brand deve ser "geral".' });
        return;
      }
      // Recupera turnos órfãos de processo morto antes de expor o histórico.
      await recoverExpiredCompensationIntents(organizationId);
      const messages = await listAssistantHistory(organizationId, userId, brand);
      res.json({ success: true, data: messages });
    } catch (error: any) {
      next(error);
    }
  },
);

// Streaming (SSE) do Chatbook — só o kind "assistant" do Studio, o único cuja saída é texto livre
// sem schema JSON (ver Fase 2 do plano: roleplay/training continuam via /studio, sem streaming).
router.post(
  '/studio/stream',
  validateRequest(assistantRequestSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const request = req.body as z.infer<typeof assistantRequestSchema>;
    const { organizationId, id: userId } = (req as AuthRequest).user;
    if (!request.brandKey) {
      res
        .status(400)
        .json({ success: false, error: 'brandKey é obrigatório para /studio/stream.' });
      return;
    }
    const brandKey = request.brandKey;
    const { signal, cleanup, deadlineAt } = createRequestAbortSignal(res);
    try {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const result = await generateAssistantStream(
        request,
        (chunk) => {
          res.write(`event: delta\ndata: ${JSON.stringify({ delta: chunk })}\n\n`);
        },
        { signal, deadlineAt },
      );

      // Histórico pós-geração dentro do orçamento restante (abort/deadline não
      // grava turno). Intent durável gravado ANTES da escrita, com ids
      // pré-gerados: processo morto entre escrita tardia e delete não perde
      // a compensação (recuperação oportunística na leitura do histórico).
      const turnIds: [string, string] = [randomUUID(), randomUUID()];
      const intent = await createCompensationIntent({
        organizationId,
        actorId: userId,
        kind: 'assistant-turn',
        targetIds: turnIds,
      });
      const savedIds = await runWithinRequestBudget(
        { signal, deadlineAt },
        () =>
          appendAssistantTurn(
            organizationId,
            userId,
            brandKey,
            request.inputs.question,
            result.answer,
            turnIds,
          ),
        async () => {
          try {
            await compensateIntentNow(intent);
          } catch (err) {
            logger.warn(
              { err, organizationId, userId },
              'Falha ao remover turno órfão pós-abort; intent pendente para recuperação',
            );
          }
        },
      );
      // appendTurn devolve [] em falha de persistência (resposta já entregue):
      // sem turno gravado, o intent fica pendente e a recuperação só limpa o
      // marcador. Turno gravado confirma o intent (nunca compensado).
      if (savedIds.length === turnIds.length) await confirmCompensationIntent(intent);

      res.write(`event: end\ndata: ${JSON.stringify({ capability: result.capability })}\n\n`);
      res.end();
    } catch (error: any) {
      if (signal.aborted) return;
      logger.error({ err: error }, 'Error streaming AI studio assistant');
      if (!res.headersSent) {
        next(error);
      } else {
        res.write(`event: error\ndata: ${JSON.stringify((error as Error).message)}\n\n`);
        res.end();
      }
    } finally {
      cleanup();
    }
  },
);

// Parecer técnico de fim de ligação do Roleplay (ver RoleplayHub.finishCall) — recebe a
// transcrição completa + avaliações por turno já calculadas em tempo real, dispara uma chamada de
// IA dedicada de avaliação de sessão (generateRoleplayEvaluation) e persiste em RoleplaySession
// (antes só existia em memória no componente, perdido ao recarregar — Piloto 008 em
// .claude/PILOTS.md).
const roleplayCopy = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? cleanRoleplayCopyText(value) : value),
    schema,
  );
const roleplayFinishSchema = z.object({
  brand: roleplayCopy(z.literal('geral')),
  brandName: roleplayCopy(z.string().trim().min(1).max(80)),
  brandDescription: roleplayCopy(z.string().trim().min(1).max(500)),
  personaId: roleplayCopy(z.string().trim().min(1).max(80)),
  personaLabel: roleplayCopy(z.string().trim().min(1).max(200)),
  personaKey: roleplayCopy(z.enum(['skeptical_cfo', 'strict_buyer', 'tech_director'])),
  difficulty: roleplayCopy(z.enum(['facil', 'medio', 'dificil'])),
  durationSeconds: z
    .number()
    .int()
    .min(0)
    .max(24 * 60 * 60),
  transcript: z
    .array(
      z.object({
        sender: roleplayCopy(z.enum(['bot', 'user'])),
        text: roleplayCopy(z.string().trim().min(1).max(2_000)),
      }),
    )
    .min(1)
    .max(200),
  turnEvaluations: z
    .array(
      z.object({
        clarity: z.number().int().min(0).max(100),
        objectionHandling: z.number().int().min(0).max(100),
        total: z.number().int().min(0).max(100),
        feedback: roleplayCopy(z.string().trim().min(1).max(800)),
      }),
    )
    .max(100),
});

router.post(
  '/roleplay/finish',
  validateRequest(roleplayFinishSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const body = req.body as z.infer<typeof roleplayFinishSchema>;
      const result = await finishRoleplaySession({ organizationId, userId, ...body });
      res.json({ success: true, data: result });
    } catch (error: any) {
      logger.error({ err: error }, 'Error generating roleplay session evaluation');
      next(error);
    }
  },
);

// Histórico de ligações do Roleplay — as sessões já eram persistidas por /roleplay/finish, mas até
// agora não havia rota para reler o que foi salvo (ver comentário de listRoleplaySessions).
router.get(
  '/roleplay/history',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const brand = String(req.query.brand || '');
      if (brand !== 'geral') {
        res.status(400).json({ success: false, error: 'brand deve ser "geral".' });
        return;
      }
      const sessions = await listRoleplaySessions(organizationId, userId, brand);
      res.json({ success: true, data: sessions });
    } catch (error: any) {
      logger.error({ err: error }, 'Error fetching roleplay session history');
      next(error);
    }
  },
);

const contentGenerationSchema = z.object({
  tool: z.string().min(1).max(80),
  leadId: z.string().min(1).max(100).optional(),
  competitor: z.string().trim().max(200).optional(),
  tone: z.string().trim().max(80).optional(),
  objective: z.string().trim().max(100).optional(),
  personaFallback: z.string().trim().max(200).optional(),
  brandId: z.literal('geral').default('geral'),
});

router.post(
  '/',
  validateRequest(contentGenerationSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { tool, leadId, competitor, tone, objective, personaFallback, brandId } =
        req.body as z.infer<typeof contentGenerationSchema>;
      const authRequest = req as AuthRequest;
      const result = await aiService.generateContent(tool, leadId, {
        competitor,
        tone,
        objective,
        personaFallback,
        brandId,
        organizationId: authRequest.user.organizationId,
      });
      res.json({ success: true, data: { result }, result });
    } catch (error: unknown) {
      const err = error as Error;
      if (err.message === 'Invalid tool' || err.message === 'Missing competitor') {
        sendError(req, res, 400, err.message);
        return;
      }
      logger.error({ err: error }, 'Error generating intelligence');
      next(error);
    }
  },
);

router.post('/qualify', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { leadId, companyInfo } = req.body as { leadId?: string; companyInfo?: string };

    if (!leadId) {
      sendError(req, res, 400, 'Missing leadId');
      return;
    }

    const organizationId = (req as AuthRequest).user.organizationId;

    // QUEUE-002: organizationId agora viaja no job — sem ele o worker não tinha como escopar a
    // query por tenant (ver createLeadsWorker em src/lib/queue/index.ts), e a atualização final
    // do lead sempre falhava sob RLS. `jobId` determinístico (por tenant+lead) faz um clique
    // duplo, ou um segundo pedido de qualificação antes do primeiro terminar, reaproveitar o job
    // já em fila/execução em vez de gastar uma segunda chamada de IA e correr duas atualizações
    // concorrentes do mesmo lead.
    let job: { id?: string };
    if (leadsQueue) {
      const jobId = `qualify-lead:${organizationId}:${leadId}`;
      const existing = await leadsQueue.getJob(jobId);
      const existingState = existing ? await existing.getState() : null;

      if (existing && existingState && ['waiting', 'active', 'delayed'].includes(existingState)) {
        // Já há uma qualificação em andamento para este lead — reaproveita em vez de
        // duplicar a chamada de IA e correr duas atualizações concorrentes do mesmo lead.
        job = existing;
      } else {
        // Job anterior com este id já terminou (completed/failed) ou nunca existiu: remove
        // antes de reusar o mesmo jobId — mesmo padrão de debounce-por-id já usado em
        // whatsappSignal.worker.ts, para nunca colidir com um job terminal retido pelo TTL
        // de `removeOnComplete`/`removeOnFail`.
        if (existing) await existing.remove().catch(() => {});
        job = await leadsQueue.add(
          'qualify-lead',
          // companyInfo é opcional — quando ausente, o worker busca os dados reais da empresa no CRM.
          { leadId, companyInfo: companyInfo || '', organizationId },
          { jobId },
        );
      }
    } else {
      job = { id: 'no-queue' };
    }

    res.status(202).json({
      message: 'Lead qualification started in background',
      jobId: job.id,
    });
  } catch (error: any) {
    logger.error({ err: error }, 'Error queuing lead qualification');
    next(error);
  }
});

import { loadAgentMemory } from '../agents/agentMemory.store.js';
import { SDRQualificationAgent } from '../agents/sdrQualification.agent.js';
import { buildAgentSessionKey } from '../agents/sessionKey.js';

router.post(
  '/agents/sdr/qualify',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { leadId, sessionId } = req.body as { leadId?: string; sessionId?: string };

      if (!leadId) {
        sendError(req, res, 400, 'Missing leadId');
        return;
      }
      if (
        sessionId !== undefined &&
        (typeof sessionId !== 'string' || sessionId.trim().length > 200)
      ) {
        res.status(400).json({ error: 'Invalid sessionId' });
        return;
      }

      // sessionId é gerado no servidor quando ausente e sempre namespaceado pelo usuário
      // autenticado: outro operador do mesmo tenant que adivinhe o valor não lê nem
      // sobrescreve o resultado alheio via GET /agents/sdr/status/:sessionId.
      const sid = sessionId?.trim() || randomUUID();
      const scopedSessionId = `user:${(req as AuthRequest).user.id}:${sid}`;

      // sessionId é gerado no servidor quando ausente e devolvido para polling. O agente
      // namespaceia checkpoint/AgentMemory por tenant+usuário autenticado (ALS), então
      // outro operador do mesmo tenant que adivinhe o valor não lê nem sobrescreve o
      // resultado alheio via GET /agents/sdr/status/:sessionId.
      const sid = sessionId?.trim() || randomUUID();
      const agent = new SDRQualificationAgent();
      agent.run(leadId, scopedSessionId).catch((err) => {
      agent.run(leadId, sid).catch((err) => {
        logger.error({ err, leadId }, 'SDR Agent background execution failed');
      });

      res.status(202).json({
        message: 'SDR Agent qualification started in background',
        leadId,
        sessionId: sid,
      });
    } catch (error: any) {
      logger.error({ err: error }, 'Error starting SDR Agent');
      next(error);
    }
  },
);

// A rota acima dispara o SDRQualificationAgent sem aguardar e devolve 202 imediatamente — sem esta
// rota não havia nenhuma forma de buscar o resultado depois (o cliente ficava sem saber quando/se a
// qualificação terminou). O agente persiste seu progresso em AgentMemory (sdrQualification.agent.ts
// updateMemory/recordAgentFailure), então "ainda não existe registro" é o sinal de "pendente".
// AI-003 (onda 31): 3 estados agora, não 2 — antes, "sem base legal LGPD" e "erro no grafo"
// deixavam a sessão sem nenhuma linha gravada, e esta rota reportava `pending` para sempre,
// indistinguível de uma execução ainda em andamento. `AgentMemory.status` torna isso explícito.
router.get(
  '/agents/sdr/status/:sessionId',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const sessionId = routeParam(req.params.sessionId, 'sessionId');
      const authRequest = req as AuthRequest;

      const memory = await loadAgentMemory({
        sessionId: `user:${authRequest.user.id}:${sessionId}`,
        sessionId: buildAgentSessionKey(
          authRequest.user.organizationId,
          authRequest.user.id,
          sessionId,
        ),
        agentType: 'SDR',
        organizationId: authRequest.user.organizationId,
      });

      if (!memory) {
        res.status(202).json({ status: 'pending', sessionId });
        return;
      }

      if (memory.status === 'Failed') {
        res.json({ status: 'failed', sessionId, error: memory.errorMessage });
        return;
      }

      res.json({ status: 'completed', sessionId, messages: memory.messages });
    } catch (error: any) {
      logger.error({ err: error }, 'Error fetching SDR agent status');
      next(error);
    }
  },
);

import { VectorSearchService } from '../services/vector-search.service.js';

router.get(
  '/search',
  requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      // Inteiro estrito (sem parse parcial), default/teto históricos 5/20.
      const limit = clampQueryLimit(req.query.limit, { defaultLimit: 5, maxLimit: 20 });

      if (!query) {
        sendError(req, res, 400, 'Search query (q) is required');
        return;
      }
      if (query.length > 2_000) {
        sendError(req, res, 400, 'Search query is too long');
        return;
      }

      const organizationId = (req as AuthRequest).user?.organizationId;
      const startTime = Date.now();
      const results = await VectorSearchService.searchChunks(query, organizationId, limit);

      await logAiUsage({
        promptId: 'search_vector_query',
        model: 'VectorSearch',
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        latencyMs: Date.now() - startTime,
      });

      res.json({ results });
    } catch (error: any) {
      logger.error({ err: error }, 'Error performing vector search');
      next(error);
    }
  },
);

// Rotas para AIPendingActions
router.get('/pending', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authRequest = req as AuthRequest;
    const db = authRequest.db || prisma;
    const pendingActions = await listPendingActions(db, authRequest.user.organizationId);
    res.json(pendingActions);
  } catch (error: any) {
    logger.error({ err: error }, 'Error fetching pending actions');
    next(error);
  }
});

// SEC-011: aprovar uma AIPendingAction dispara efeito real (enviar e-mail, criar nota/atividade —
// ver executeAction em aiPendingAction.service.ts), então é uma confirmação humana de ação de alto
// impacto, não uma leitura. Sem `requireRole` aqui, qualquer papel autenticado do tenant — inclusive
// VISUALIZADOR (só leitura, ROLE_HIERARCHY=10) — podia aprovar/descartar, contornando a hierarquia
// de papéis. Mesmo corte de VISUALIZADOR já aplicado por 01 em agent.routes.ts (`/swarm/mission`).
const pendingActionRoles = requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);

router.post(
  '/pending/:id/approve',
  pendingActionRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = routeParam(req.params.id, 'id');
      const authRequest = req as AuthRequest;
      const db = authRequest.db || prisma;
      const result = await approvePendingAction(
        db,
        authRequest.user.organizationId,
        id,
        authRequest.user.id,
      );
      if (!result) {
        res.status(404).json({ success: false, error: 'Ação pendente não encontrada.' });
        return;
      }

      logger.info(
        { actionId: id, sent: result.execution.sent, reason: result.execution.reason },
        'AI action approved',
      );

      res.json({ success: true, data: { action: result.action, execution: result.execution } });
    } catch (error: any) {
      logger.error({ err: error }, 'Error approving action');
      next(error);
    }
  },
);

router.delete(
  '/pending/:id',
  pendingActionRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authRequest = req as AuthRequest;
      const db = authRequest.db || prisma;
      const discarded = await discardPendingAction(
        db,
        authRequest.user.organizationId,
        routeParam(req.params.id, 'id'),
        authRequest.user.id,
      );
      if (!discarded) {
        res.status(404).json({ success: false, error: 'Ação pendente não encontrada.' });
        return;
      }
      res.status(204).send();
    } catch (error: any) {
      logger.error({ err: error }, 'Error discarding pending AI action');
      next(error);
    }
  },
);

// IA-07: lista ações aprovadas que falharam na execução e permite retry visível.
router.get(
  '/pending/failed',
  pendingActionRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authRequest = req as AuthRequest;
      const db = authRequest.db || prisma;
      const actions = await listFailedApprovedActions(db, authRequest.user.organizationId);
      res.json({ success: true, data: { actions } });
    } catch (error: any) {
      logger.error({ err: error }, 'Error fetching failed approved AI actions');
      next(error);
    }
  },
);

router.post(
  '/pending/:id/retry',
  pendingActionRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = routeParam(req.params.id, 'id');
      const authRequest = req as AuthRequest;
      const db = authRequest.db || prisma;
      const result = await retryPendingAction(db, authRequest.user.organizationId, id);
      if (!result) {
        res
          .status(404)
          .json({ success: false, error: 'Ação aprovada elegível para retry não encontrada.' });
        return;
      }
      res.json({ success: true, data: { action: result.action, execution: result.execution } });
    } catch (error: any) {
      logger.error({ err: error }, 'Error retrying pending AI action');
      next(error);
    }
  },
);

// Item 103 da constituição de produto (Closed-Loop Intelligence) — fecha o ciclo depois de
// `executeAndRecord`: fila de ações já executadas sem resultado de negócio registrado ainda.
router.get(
  '/pending/awaiting-outcome',
  pendingActionRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authRequest = req as AuthRequest;
      const db = authRequest.db || prisma;
      const actions = await listActionsAwaitingOutcome(db, authRequest.user.organizationId);
      res.json({ success: true, data: { actions } });
    } catch (error: any) {
      logger.error({ err: error }, 'Error fetching actions awaiting outcome');
      next(error);
    }
  },
);

const outcomeSchema = z.object({
  status: z.enum(['POSITIVE', 'NEGATIVE', 'NEUTRAL']),
  notes: z.string().trim().max(2000).optional(),
});

router.post(
  '/pending/:id/outcome',
  pendingActionRoles,
  validateRequest(outcomeSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authRequest = req as AuthRequest;
      const db = authRequest.db || prisma;
      const { status, notes } = req.body as z.infer<typeof outcomeSchema>;
      const result = await recordActionOutcome(
        db,
        authRequest.user.organizationId,
        routeParam(req.params.id, 'id'),
        authRequest.user.id,
        { status, notes },
      );
      if (!result) {
        res
          .status(404)
          .json({ success: false, error: 'Ação executada não encontrada para este id.' });
        return;
      }
      if (result.alreadyRecorded) {
        res
          .status(409)
          .json({ success: false, error: 'Esta ação já tem um resultado registrado.' });
        return;
      }
      res.json({ success: true, data: { action: result.action } });
    } catch (error: any) {
      logger.error({ err: error }, 'Error recording AI pending action outcome');
      next(error);
    }
  },
);

// Configuração de provider/modelo/temperatura por ferramenta de IA (usada pela tela AIConfigCenter).
// Sem registro para uma toolKey, `ai.service.ts` cai no TOOL_CONFIG hardcoded como padrão.
router.get(
  '/ai-settings',
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const settings = await listAiSettings();
      res.json({ success: true, data: settings });
    } catch (error: any) {
      logger.error({ err: error }, 'Error fetching AI engine settings');
      next(error);
    }
  },
);

const putAiSettingsSchema = z.object({
  settings: z.array(
    z.object({
      toolKey: z.string().min(1),
      provider: z.string().min(1),
      model: z.enum(['local-llama3', 'local-llama3-fast', 'qwen-coder', 'deepseek-coder']),
      temperature: z.number().min(0).max(2),
    }),
  ),
});

// Config global de IA (sem organizationId — afeta todos os tenants). ADMIN é um papel POR
// ORGANIZAÇÃO — qualquer ADMIN de qualquer tenant tinha esse papel, então `requireRole(['ADMIN'])`
// sozinho permitia que o admin de UM cliente mudasse o comportamento de IA de TODOS os outros
// tenants da plataforma (TENANT-002, auditoria de débito técnico). Mesma dupla trava usada em
// `/admin/queues` (ver bootstrap/bullBoard.ts) e `/metrics`: precisa das DUAS coisas — sessão
// ADMIN de tenant (`requireRole`) E o token de operador de infraestrutura, separado do RBAC de
// negócio (`requirePlatformOperator`, SEC-001/SEC-002).
router.put(
  '/ai-settings',
  requireRole(['ADMIN']),
  requirePlatformOperator,
  validateRequest(putAiSettingsSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { settings } = req.body as {
        settings: { toolKey: string; provider: string; model: string; temperature: number }[];
      };

      const saved = await saveAiSettings(settings);

      res.json({ success: true, data: saved });
    } catch (error: any) {
      logger.error({ err: error }, 'Error saving AI engine settings');
      next(error);
    }
  },
);

router.use(reportRoutes);

// AI Toolkit Endpoints (Expose the 20 functionalities to frontend via single proxy or discrete endpoints)
// `any[]` é deliberado aqui (COD-004): as 20 funções abaixo têm aridades e tipos de parâmetro
// diferentes entre si. `unknown[]` faria o TS rejeitar a atribuição de cada função concreta a este
// Record (contravariância de parâmetros — `unknown` não é atribuível a `string`), e não há um tipo
// de união prático que descreva "uma função de N parâmetros de texto, N variando por chave". A
// aridade real de cada uma é validada em runtime contra AI_TOOLKIT_ARITY logo abaixo.
const aiToolkitFunctions: Record<string, (...args: any[]) => Promise<unknown>> = {
  summarizeLead,
  generateEmailDraft,
  predictConversionScore,
  generateMeetingAgenda,
  draftFollowUp,
  scoreLeadQuality,
  suggestNextAction,
  generateObjectionHandling,
  analyzeCompetitors,
  generateElevatorPitch,
  identifyPainPoints,
  createColdCallScript,
  summarizeMeetingNotes,
  generateLinkedInMessage,
  evaluateDealRisk,
  analyzeSentiment,
  extractKeywords,
  categorizeLead,
  translateText,
  extractActionItems,
};

// Todas as funções do toolkit recebem apenas argumentos de texto — o número abaixo é a aridade
// real de cada uma (ver src/lib/ai/features.ts), usado para validar a chamada antes do dispatch.
const AI_TOOLKIT_ARITY: Record<string, number> = {
  summarizeLead: 1,
  generateEmailDraft: 2,
  predictConversionScore: 1,
  generateMeetingAgenda: 2,
  draftFollowUp: 1,
  scoreLeadQuality: 1,
  suggestNextAction: 2,
  generateObjectionHandling: 1,
  analyzeCompetitors: 1,
  generateElevatorPitch: 1,
  identifyPainPoints: 1,
  createColdCallScript: 2,
  summarizeMeetingNotes: 1,
  generateLinkedInMessage: 2,
  evaluateDealRisk: 1,
  analyzeSentiment: 1,
  extractKeywords: 1,
  categorizeLead: 1,
  translateText: 2,
  extractActionItems: 1,
};

// Normaliza o campo opcional `piiValues` do corpo da requisição: descarta silenciosamente
// entradas malformadas (não é um contrato de segurança — só controla o que é minimizado antes de
// ir pro provedor externo, então falhar aberto para "nenhum valor" é seguro e não bloqueia quem
// não sabe/precisa desse recurso).
function normalizePiiValues(raw: unknown): PiiValue[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is PiiValue =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as { token?: unknown }).token === 'string' &&
      (typeof (entry as { value?: unknown }).value === 'string' ||
        (entry as { value?: unknown }).value == null),
  );
}

router.post(
  '/toolkit/execute',
  requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const { signal, cleanup, deadlineAt } = createRequestAbortSignal(res);
    try {
      const { functionName, args, piiValues } = req.body as {
        functionName?: unknown;
        args?: unknown;
        piiValues?: unknown;
      };

      // LGPD (AI-007, mesmo gate de base.agent.ts/sdrQualification.agent.ts/ops.agent.ts): os
      // `args` aqui são texto livre digitado/colado por um operador humano (ex.: "Resumir
      // Anotações de Reunião", "Rascunho de E-mail") — pode conter nome/telefone/e-mail reais de
      // um titular, exatamente a mesma classe de risco que motivou o gate em base.agent.ts
      // ("texto livre da missão... pode conter PII de um titular real"). Faltava aqui: este
      // endpoint despachava para o gateway de IA externo sem nenhuma checagem de base legal.
      // `piiValues`/`minimizePii` (features.ts) só troca o valor por um token reversível — ainda é
      // tratamento de dado pessoal do titular, e continua exigindo a mesma base legal (ver
      // guardrails.service.ts:hasPiiExternalConsent).
      const organizationId = (req as AuthRequest).user?.organizationId ?? null;
      try {
        assertPiiExternalConsent(organizationId);
      } catch (error: any) {
        if (error instanceof PiiConsentRequiredError) {
          res.status(403).json({ success: false, error: error.message });
          return;
        }
        throw error;
      }

      if (typeof functionName !== 'string' || !aiToolkitFunctions[functionName]) {
        sendError(req, res, 400, 'Function not found in AI Toolkit');
        return;
      }

      const expectedArity = AI_TOOLKIT_ARITY[functionName];
      const isValidArgs =
        Array.isArray(args) &&
        args.length === expectedArity &&
        args.every((arg) => typeof arg === 'string' && arg.trim().length > 0);
      if (!isValidArgs) {
        res.status(400).json({
          error: `A função "${functionName}" espera ${expectedArity} argumento(s) de texto não vazio.`,
        });
        return;
      }

      // piiValues é opcional: quem chama a API e conhece um dado de PII no texto (ex.: nome do
      // contato de um lead) pode informá-lo aqui para que seja minimizado antes de ir ao
      // provedor de IA externo e restaurado na resposta — mesmo padrão de ai.service.ts/crmTools.ts.
      // O signal de desconexão vai como último argumento (options) de cada wrapper; só
      // generateEmailDraft tem organizationId entre piiValues e options.
      const toolkitFn = aiToolkitFunctions[functionName] as (...args: any[]) => Promise<unknown>;
      const result =
        functionName === 'generateEmailDraft'
          ? await toolkitFn(...(args as string[]), normalizePiiValues(piiValues), undefined, {
              signal,
              deadlineAt,
            })
          : await toolkitFn(...(args as string[]), normalizePiiValues(piiValues), {
              signal,
              deadlineAt,
            });
      if (!signal.aborted) res.json({ success: true, result });
    } catch (error: any) {
      if (signal.aborted) return;
      logger.error({ err: error }, 'Error executing AI Toolkit function');
      next(error);
    } finally {
      cleanup();
    }
  },
);

// ── Win/Loss Analysis ────────────────────────────────────────────────────────
// Roda a análise imediatamente (em vez de aguardar o cron de sexta) e devolve
// o resultado. Útil para o usuário disparar manualmente pela UI.
//
// REVOPS-004 (onda 5): esta rota reimplementava a mesma lógica de
// `winLossAnalysis.worker.ts` inline (com um `take` de mensagens diferente e um prompt
// diferente do cron — as duas execuções podiam enxergar contextos sutilmente diferentes
// para o mesmo lead). Agora reusa `analyzeOrgWinLoss` (única implementação) e persiste o
// resultado como `Report` (source: WIN_LOSS_ON_DEMAND), exposto por `GET .../latest` abaixo.
router.post(
  '/win-loss-analysis',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = (req as AuthRequest).user?.organizationId;
      if (!organizationId) {
        res.status(401).json({ success: false, error: 'Organização não identificada.' });
        return;
      }

      const result = await analyzeOrgWinLoss(organizationId);
      if (!result) {
        res.json({
          analysis:
            'Nenhum lead fechado nos últimos 7 dias para analisar. Aguarde o acúmulo de dados ou expanda o período de busca.',
        });
        return;
      }

      await persistWinLossReport(result, ReportSource.WIN_LOSS_ON_DEMAND);
      logger.info(
        { organizationId, leadsAnalyzed: result.leadsAnalyzed, tool: 'win-loss-analysis' },
        '[WinLoss] Análise manual disparada e persistida com sucesso',
      );

      res.json({ analysis: result.analysis, leadsAnalyzed: result.leadsAnalyzed });
    } catch (error: any) {
      logger.error({ err: error }, 'Falha no Win/Loss Analysis manual');
      next(error);
    }
  },
);

// REVOPS-004: expõe o último resultado persistido (automático de sexta OU manual, o que for mais
// recente) — antes desta correção a varredura automática nunca aparecia em lugar nenhum da UI
// (ver comentário removido de WinLossAnalysis.tsx). Mesmo padrão de GET /report/latest acima.
router.get(
  '/win-loss-analysis/latest',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = (req as AuthRequest).user.organizationId;
      const latest = await prisma.report.findFirst({
        where: {
          organizationId,
          source: { in: [ReportSource.WEEKLY_WIN_LOSS_AUTO, ReportSource.WIN_LOSS_ON_DEMAND] },
        },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ success: true, data: latest });
    } catch (error: any) {
      next(error);
    }
  },
);

router.use('/observability', swarmObservabilityRoutes);

export const intelligenceRoutes = router;
