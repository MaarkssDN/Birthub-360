import type { LeadFunnel } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '../../../lib/logger.js';
import { LEAD_STATUS } from '../../../lib/zod.js';
import { clampQueryLimit, clampQueryPage } from '../../../shared/http/queryLimit.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { automationEngine } from '../../automations/automation.engine.js';
import type { LeadUseCases } from '../application/LeadUseCases.js';

const UTF8_BOM = String.fromCharCode(0xfeff);

/**
 * FIX-LEADS-38: cópia de PDF/planilha/página traz funnel/status em largura
 * total ou com zero-width — funnel válido era descartado em silêncio e
 * status válido virava 400 falso. NFKC dobra fullwidth/NBSP para ASCII e
 * zero-width/BOM/hífen suave saem antes do trim; acento real preservado
 * (enum continua exigindo a grafia gravada), só-invisível vira vazio.
 */
function cleanCopyFilter(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
}

/**
 * Dispara as automações sem bloquear a resposta.
 *
 * O motor já engole os próprios erros; o `.catch` aqui registra eventuais exceções não tratadas
 * sem bloquear o fluxo do controller.
 */
function fireAutomations(event: Parameters<typeof automationEngine.handle>[0]): void {
  void automationEngine.handle(event).catch((err) => {
    logger.error({ err, event }, 'Erro não tratado no disparo assíncrono de automações');
  });
}

export class LeadController {
  constructor(private leadUseCases: LeadUseCases) {}

  getLeads = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const page = clampQueryPage(req.query.page);
      const limit = clampQueryLimit(req.query.limit);
      const requestedFunnel =
        typeof req.query.funnel === 'string' ? cleanCopyFilter(req.query.funnel) : undefined;
      const funnel: LeadFunnel | undefined =
        requestedFunnel === 'Lead' || requestedFunnel === 'Negocio' ? requestedFunnel : undefined;
      // Mesmo padrão de ContactController.getContacts: `req.query.q`/`req.query.status`
      // podem chegar como array (`?q=a&q=b`) ou objeto (`?q[x]=y`), não só string —
      // `as string | undefined` só engana o TypeScript, não o runtime (CodeQL: "Type
      // confusion through parameter tampering").
      const query = typeof req.query.q === 'string' ? req.query.q : undefined;
      // FIX-LEADS-22: status ia cru ao repositório, que o traduz via
      // toPrismaLeadStatus (fallback: devolve o valor como veio) e o injeta no
      // where do enum Prisma — status inválido, com bordas (" Lead Recebido ")
      // ou só-espaços virava erro de enum do Prisma (500) em vez de filtro
      // válido/400. Aparado e validado contra LEAD_STATUS na borda: vazio =
      // sem filtro, fora do enum = 400 honesto sem consultar.
      const rawStatus =
        typeof req.query.status === 'string' ? cleanCopyFilter(req.query.status) : undefined;
      if (rawStatus && !(LEAD_STATUS as readonly string[]).includes(rawStatus)) {
        throw new AppError(`status inválido: "${rawStatus}".`, 400);
      }
      const status = rawStatus || undefined;
      const result = await this.leadUseCases.findLeads(orgId, status, page, limit, funnel, query);
      res.json({ success: true, data: result.data, meta: result.meta });
    } catch (error: any) {
      next(error);
    }
  };

  getLeadById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const lead = await this.leadUseCases.findLeadById(orgId, routeParam(req.params.id, 'id'));
      if (!lead) {
        res.status(404).json({ success: false, error: 'Lead not found' });
        return;
      }
      res.json({ success: true, data: lead });
    } catch (error: any) {
      next(error);
    }
  };

  createLead = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: userId, role } = (req as AuthRequest).user;
      const lead = await this.leadUseCases.createLead(orgId, req.body, { userId, role });
      fireAutomations({
        organizationId: orgId,
        trigger: 'Lead criado',
        entity: 'Lead',
        entityId: (lead as { id: string }).id,
        data: { ...(lead as unknown as Record<string, unknown>) },
      });
      res.status(201).json({ success: true, data: lead });
    } catch (error: any) {
      next(error);
    }
  };

  updateLead = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const leadId = routeParam(req.params.id, 'id');
      // Corpo nulo/array/vazio ou status não-texto virava TypeError 500 ou
      // atualização vazia com sucesso declarado.
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        throw new AppError('Corpo da atualização deve ser um objeto.', 400);
      }
      if (Object.keys(req.body).length === 0) {
        throw new AppError('Nenhum campo informado para atualização.', 400);
      }
      if (
        req.body.status !== undefined &&
        (typeof req.body.status !== 'string' || !req.body.status.trim())
      ) {
        throw new AppError('status deve ser um texto não vazio.', 400);
      }
      let lead:
        | Awaited<ReturnType<typeof this.leadUseCases.updateLeadStatus>>
        | Awaited<ReturnType<typeof this.leadUseCases.updateLead>>;
      let statusMudou = false;
      if (req.body.status && Object.keys(req.body).length === 1) {
        lead = await this.leadUseCases.updateLeadStatus(
          orgId,
          leadId,
          req.body.status,
          actorUserId,
        );
        statusMudou = true;
      } else {
        lead = await this.leadUseCases.updateLead(orgId, leadId, req.body, actorUserId);
        statusMudou = req.body.status != null;
      }

      if (statusMudou) {
        fireAutomations({
          organizationId: orgId,
          trigger: 'Lead mudou de status',
          entity: 'Lead',
          entityId: leadId,
          data: { ...(lead as unknown as Record<string, unknown>) },
        });
      }

      res.json({ success: true, data: lead });
    } catch (error: any) {
      next(error);
    }
  };

  deleteLead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      await this.leadUseCases.deleteLead(orgId, routeParam(req.params.id, 'id'));
      res.status(204).send();
    } catch (error: any) {
      next(error);
    }
  };

  enrichLead = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const result = await this.leadUseCases.enrichLead(orgId, routeParam(req.params.id, 'id'));
      if ('pending' in result) {
        res.status(202).json({ success: true, data: { status: 'processing' } });
        return;
      }
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };

  exportCsv = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const csv = await this.leadUseCases.exportLeadsCsv(orgId);
      const filename = `leads-bitrix24-${new Date().toISOString().slice(0, 10)}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(UTF8_BOM + csv);
    } catch (error: any) {
      next(error);
    }
  };

  exportToBitrix24 = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const { leadId, connectionId, statusId, assignedById } = req.body as {
        leadId?: string;
        connectionId?: unknown;
        statusId?: unknown;
        assignedById?: unknown;
      };
      // Sempre usa uma conexão salva em Integrações (ver bitrix.service.ts) — não aceita mais
      // uma webhookUrl solta no corpo, pra ter uma única fonte de verdade da conexão.
      // connectionId/statusId/assignedById são opcionais: sem eles, o comportamento é o
      // mesmo de antes (primeira conexão da organização, sem STATUS_ID/ASSIGNED_BY_ID
      // explícitos no Bitrix).
      const result = await this.leadUseCases.exportLeadToBitrix(orgId, leadId, {
        connectionId: typeof connectionId === 'string' ? connectionId : undefined,
        statusId: typeof statusId === 'string' ? statusId : undefined,
        assignedById: typeof assignedById === 'string' ? assignedById : undefined,
      });
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };

  importFromBitrix24 = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const result = await this.leadUseCases.importRecentBitrixLeads(orgId);
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };

  enrichBatch = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const rawLeadIds: unknown = req.body?.leadIds;
      // `leadIds: [{}]` chegava ao `where.id.in` do Prisma e virava 500: só aceita lista (≤ 500)
      // de ids string não vazios; ausente/`null` mantém o lote padrão do tenant.
      if (
        rawLeadIds !== undefined &&
        rawLeadIds !== null &&
        (!Array.isArray(rawLeadIds) ||
          rawLeadIds.length === 0 ||
          rawLeadIds.length > 500 ||
          new Set(rawLeadIds).size !== rawLeadIds.length ||
          rawLeadIds.some(
            (id) => typeof id !== 'string' || id.trim().length === 0 || id.length > 128,
          ))
      ) {
        throw new AppError('leadIds deve ser uma lista de 1 a 500 ids únicos de lead.', 400);
      }
      const leadIds = Array.isArray(rawLeadIds) ? (rawLeadIds as string[]) : undefined;
      const result = await this.leadUseCases.enqueueBatchEnrichment(orgId, leadIds);
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };

  triggerStaleFollowups = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      // Inteiro estrito com teto: days negativo/parcial/gigante não dispara automação errada.
      const days = clampQueryLimit(req.query.days, { defaultLimit: 3, maxLimit: 365 });
      // days inválido não vira 3 em silêncio nem aceita negativo/enorme:
      // a automação dispararia para a janela errada com sucesso declarado.
      const rawDays = req.query.days;
      if (rawDays !== undefined && (typeof rawDays !== 'string' || !/^\d+$/.test(rawDays))) {
        throw new AppError('days deve ser um inteiro entre 1 e 365.', 400);
      }
      const days = rawDays === undefined ? 3 : Number(rawDays);
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        throw new AppError('days deve ser um inteiro entre 1 e 365.', 400);
      }
      // FIX-LEADS-48: days copiado fullwidth/invisível caía no padrão 3 em
      // silêncio; só-invisível/ausente segue o padrão.
      const days =
        parseInt(typeof req.query.days === 'string' ? cleanCopyFilter(req.query.days) : '', 10) ||
        3;
      // FIX-LEADS-48 + Ravi: limpa artefatos de cópia (fullwidth/zero-width) antes de validar
      // o inteiro estrito entre 1 e 365 — inválido rejeita com 400 sem mascarar como 3.
      let days = 3;
      if (rawDays !== undefined) {
        if (typeof rawDays !== 'string') {
          throw new AppError('days deve ser um inteiro entre 1 e 365.', 400);
        }
        const cleanedDays = cleanCopyFilter(rawDays);
        if (!/^\d+$/.test(cleanedDays)) {
          throw new AppError('days deve ser um inteiro entre 1 e 365.', 400);
        }
        days = Number(cleanedDays);
        if (!Number.isInteger(days) || days < 1 || days > 365) {
          throw new AppError('days deve ser um inteiro entre 1 e 365.', 400);
        }

      // Dispara a automação para leads que não mudam de status há X dias
      fireAutomations({
        organizationId: orgId,
        trigger: 'Lead mudou de status',
        entity: 'Lead',
        entityId: 'BATCH',
        data: { daysStale: days },
      });

      res.json({
        success: true,
        message: `Follow-up automation triggered for leads stale for ${days} days.`,
      });
    } catch (error: any) {
      next(error);
    }
  };

  batchUpdate = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId, id: actorUserId } = (req as AuthRequest).user;
      const { leadIds, updates } = req.body as {
        leadIds?: string[];
        updates?: {
          status?: string;
          owner?: string;
          tags?: string[];
          addTags?: string[];
          removeTags?: string[];
        };
      };
      if (!Array.isArray(leadIds) || leadIds.length === 0) {
        res
          .status(400)
          .json({ success: false, error: 'leadIds é obrigatório e deve conter ao menos um id.' });
        return;
      }
      if (
        leadIds.length > 500 ||
        leadIds.some((id) => typeof id !== 'string' || id.trim().length === 0) ||
        new Set(leadIds).size !== leadIds.length
      ) {
        res.status(400).json({
          success: false,
          error: 'leadIds deve conter até 500 ids únicos (texto não vazio).',
        });
        return;
      }
      if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
        res.status(400).json({
          success: false,
          error: 'updates deve ser um objeto com as alterações desejadas.',
        });
        return;
      }
      // Campo desconhecido/vazio não é ignorado com sucesso declarado: o
      // caller acreditaria que alterou algo que nunca foi aplicado.
      const updateKeys = Object.keys(updates).filter(
        (k) => (updates as Record<string, unknown>)[k] !== undefined,
      );
      const allowedKeys = new Set(['status', 'owner', 'tags', 'addTags', 'removeTags']);
      const tagListValid = (value: unknown) =>
        Array.isArray(value) &&
        value.length <= 100 &&
        value.every((tag) => typeof tag === 'string' && tag.trim().length > 0);
      if (
        updateKeys.length === 0 ||
        updateKeys.some((k) => !allowedKeys.has(k)) ||
        (updates.status !== undefined &&
          (typeof updates.status !== 'string' || !updates.status.trim())) ||
        (updates.owner !== undefined &&
          (typeof updates.owner !== 'string' || !updates.owner.trim())) ||
        (updates.tags !== undefined && !tagListValid(updates.tags)) ||
        (updates.addTags !== undefined && !tagListValid(updates.addTags)) ||
        (updates.removeTags !== undefined && !tagListValid(updates.removeTags)) ||
        (updates.tags !== undefined &&
          (updates.addTags !== undefined || updates.removeTags !== undefined))
      ) {
        res.status(400).json({
          success: false,
          error:
            'updates deve conter apenas status/owner (texto não vazio) e/ou tags, addTags ou removeTags válidas, sem combinar tags com addTags/removeTags.',
        });
        return;
      }
      const result = await this.leadUseCases.batchUpdateLeads(orgId, leadIds, updates, actorUserId);

      // Um evento por lead que mudou de status de fato — cada um com o próprio id real,
      // para que ações de automação (ligação, atividade, cadência) recebam um entityId
      // válido em vez do id sintético 'BATCH'.
      for (const lead of result.statusChangedLeads ?? []) {
        fireAutomations({
          organizationId: orgId,
          trigger: 'Lead mudou de status',
          entity: 'Lead',
          entityId: (lead as { id: string }).id,
          data: { ...(lead as unknown as Record<string, unknown>) },
        });
      }

      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };
}
