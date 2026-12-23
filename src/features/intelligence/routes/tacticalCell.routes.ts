/**
 * Rotas dos 3 agentes táticos da Célula Comercial (account-detective, promise-guardian e
 * devils-advocate) — URLs que o catálogo (`commercialAgentRegistry.ts`) prometia e que nunca
 * existiram (o personagem aparecia como "available" e a chamada dava 404).
 *
 * Arquivo separado de `commercialCell.routes.ts` para não estourar o gate de hotspot (>1000 linhas).
 * Montado como sub-router em `agent.routes.ts`: `/api/agent/commercial-cell/<agente>/run`.
 *
 * Regras (mesmas das 8 rotas da célula + AGENTS §25/§26):
 *   1. `organizationId` vem sempre de `req.user`; todo dado de CRM é lido com `req.db` (cliente
 *      escopado por tenant) E com `organizationId` explícito no where — recurso de outro tenant é
 *      indistinguível de inexistente (404);
 *   2. os motores são determinísticos e NÃO inventam dado: o que o CRM não tem fica `null`/listado
 *      em `dataGaps`, nunca um valor padrão;
 *   3. resposta `{ success: true, data }`.
 */
import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { fromPrismaLeadStatus } from '../../../lib/enumMap.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import { validateRequest } from '../../../shared/middlewares/validateRequest.js';
import { accountDetectiveAgent } from '../agents/tactical/accountDetective.agent.js';
import { devilsAdvocateAgent } from '../agents/tactical/devilsAdvocate.agent.js';
import { promiseGuardianAgent } from '../agents/tactical/promiseGuardian.agent.js';

const router = Router();
const writeRoles = requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);

const DAY_MS = 86_400_000;

function tenantDb(req: Request): NonNullable<AuthRequest['db']> {
  const db = (req as AuthRequest).db;
  if (!db) {
    // Nunca cair para um Prisma sem escopo de tenant.
    throw new AppError('Contexto de organização não inicializado.', 500);
  }
  return db;
}

const idField = z.string().trim().min(1).max(200);

// ─── account-detective ──────────────────────────────────────────────────────────────────────────

const accountDetectiveRunSchema = z.object({ companyId: idField });

router.post(
  '/commercial-cell/account-detective/run',
  writeRoles,
  validateRequest(accountDetectiveRunSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const { companyId } = req.body as z.infer<typeof accountDetectiveRunSchema>;
      const db = tenantDb(req);

      const company = await db.company.findFirst({
        where: { id: companyId, organizationId },
        select: {
          id: true,
          tradeName: true,
          legalName: true,
          cnpj: true,
          cnae: true,
          segment: true,
          employeeCount: true,
        },
      });
      if (!company) throw new AppError('Conta não encontrada.', 404);

      const [notes, contacts] = await Promise.all([
        db.note.findMany({
          where: { companyId: company.id },
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { content: true },
        }),
        db.contact.findMany({
          where: { companyId: company.id, organizationId },
          take: 20,
          select: { name: true, role: true },
        }),
      ]);

      const dossier = await accountDetectiveAgent.generateExecutiveDossier(
        organizationId,
        company.id,
        {
          companyName: company.tradeName || company.legalName,
          cnpj: company.cnpj ?? undefined,
          cnae: company.cnae ?? undefined,
          segment: company.segment ?? undefined,
          employeeCount: company.employeeCount ?? undefined,
          internalNotes: notes.map((n) => n.content),
          // O CRM não classifica influência: "não classificada" em vez de um nível inventado.
          knownContacts: contacts.map((c) => ({
            name: c.name,
            role: c.role ?? 'cargo não informado',
            influence: 'não classificada',
          })),
        },
      );
      res.json({ success: true, data: dossier });
    } catch (err) {
      next(err);
    }
  },
);

// ─── devils-advocate ────────────────────────────────────────────────────────────────────────────

const devilsAdvocateRunSchema = z.object({ dealId: idField });

router.post(
  '/commercial-cell/devils-advocate/run',
  writeRoles,
  validateRequest(devilsAdvocateRunSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const { dealId } = req.body as z.infer<typeof devilsAdvocateRunSchema>;
      const db = tenantDb(req);

      const deal = await db.lead.findFirst({
        where: { id: dealId, organizationId },
        select: {
          id: true,
          title: true,
          status: true,
          probability: true,
          expectedCloseAt: true,
          lastInteraction: true,
          company: { select: { tradeName: true, legalName: true } },
        },
      });
      if (!deal) throw new AppError('Negócio não encontrado.', 404);

      // Etapa atual = linha de histórico ainda aberta (exitedAt nulo) — fonte real de "dias na etapa".
      const currentStage = await db.leadStageHistory.findFirst({
        where: { leadId: deal.id, organizationId, exitedAt: null },
        orderBy: { enteredAt: 'desc' },
        select: { stageName: true, enteredAt: true },
      });

      let stageAverageDays: number | undefined;
      if (currentStage) {
        const closed = await db.leadStageHistory.findMany({
          where: {
            organizationId,
            stageName: currentStage.stageName,
            exitedAt: { not: null },
          },
          orderBy: { exitedAt: 'desc' },
          take: 200,
          select: { enteredAt: true, exitedAt: true },
        });
        const durations = closed
          .filter((row) => row.exitedAt)
          .map((row) => ((row.exitedAt as Date).getTime() - row.enteredAt.getTime()) / DAY_MS);
        if (durations.length > 0) {
          stageAverageDays =
            Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10;
        }
      }

      const now = Date.now();
      const analysis = await devilsAdvocateAgent.evaluateDealForecast(organizationId, deal.id, {
        dealTitle: deal.title ?? deal.company?.tradeName ?? deal.company?.legalName ?? undefined,
        currentStage: currentStage?.stageName ?? fromPrismaLeadStatus(deal.status),
        currentProbability: deal.probability ?? undefined,
        declaredCloseDate: deal.expectedCloseAt?.toISOString(),
        daysInCurrentStage: currentStage
          ? Math.floor((now - currentStage.enteredAt.getTime()) / DAY_MS)
          : undefined,
        daysSinceLastInteraction: deal.lastInteraction
          ? Math.floor((now - deal.lastInteraction.getTime()) / DAY_MS)
          : undefined,
        stageAverageDays,
      });

      // O CRM não rastreia objeções em aberto nem concorrentes por negócio: dizer isso, em vez de
      // deixar a ausência parecer "nenhuma objeção / nenhum concorrente".
      analysis.dataGaps.push(
        'objeções críticas sem resolução (não rastreadas no CRM)',
        'concorrentes mencionados (não rastreados no CRM)',
      );
      res.json({ success: true, data: analysis });
    } catch (err) {
      next(err);
    }
  },
);

// ─── promise-guardian ───────────────────────────────────────────────────────────────────────────

const promiseGuardianRunSchema = z.object({
  interactionId: idField,
  sourceType: z.enum(['meeting', 'voice_call', 'whatsapp', 'email']),
  content: z.string().trim().min(1).max(20_000),
  sellerName: z.string().trim().min(1).max(200),
  leadId: idField.optional(),
  dealId: idField.optional(),
});

router.post(
  '/commercial-cell/promise-guardian/run',
  writeRoles,
  validateRequest(promiseGuardianRunSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const body = req.body as z.infer<typeof promiseGuardianRunSchema>;
      const db = tenantDb(req);

      // leadId/dealId (ambos são Lead no CRM) precisam existir NESTE tenant.
      for (const id of new Set([body.leadId, body.dealId].filter(Boolean) as string[])) {
        const lead = await db.lead.findFirst({
          where: { id, organizationId },
          select: { id: true },
        });
        if (!lead) throw new AppError('Lead/negócio não encontrado.', 404);
      }

      const commitments = await promiseGuardianAgent.extractCommitmentsFromInteraction({
        organizationId,
        interactionId: body.interactionId,
        sourceType: body.sourceType,
        content: body.content,
        sellerName: body.sellerName,
        leadId: body.leadId,
        dealId: body.dealId,
      });

      res.json({
        success: true,
        data: {
          // Honestidade de estado: o motor guarda os compromissos só em memória do processo (sem
          // tabela) e nenhuma tarefa é criada no CRM. Persistência: handoff 70→11/12.
          persisted: false,
          status: 'pending_human_review',
          commitments,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export const tacticalCellRoutes = router;
