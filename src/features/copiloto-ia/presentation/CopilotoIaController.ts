import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AuditService } from '../../../lib/audit/audit.service.js';
import { getUploadUrl } from '../../../lib/storage/index.js';
import {
  type ContextualCopilotPort,
  ContextualCopilotRequestError,
} from '../../../shared/contracts/contextualCopilot.contract.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { CopilotoBitrixWritebackUseCases } from '../application/CopilotoBitrixWritebackUseCases.js';
import type { CopilotoIaUseCases } from '../application/CopilotoIaUseCases.js';
import type {
  CopilotoConversationSource,
  CopilotoConversationStatus,
  CopilotoCrmEntityType,
} from '../domain/CopilotoIa.js';
import { enqueueTranscribeConversationJob } from '../jobs/transcribeConversation.worker.js';

const VALID_SOURCES: CopilotoConversationSource[] = ['MEET', 'CALL', 'WHATSAPP', 'MANUAL', 'OTHER'];
const VALID_STATUSES: CopilotoConversationStatus[] = [
  'SCHEDULED',
  'CAPTURING',
  'PROCESSING',
  'READY',
  'FAILED',
  'CANCELLED',
];
const VALID_ENTITY_TYPES: CopilotoCrmEntityType[] = ['LEAD', 'COMPANY', 'CONTACT'];

function requireString(body: Record<string, unknown>, field: string): string {
  const value = body[field];
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(`Campo obrigatório: "${field}".`, 400);
  }
  return value;
}

function optionalString(body: Record<string, unknown>, field: string): string | undefined {
  const value = body[field];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function requireNumber(body: Record<string, unknown>, field: string): number {
  const value = body[field];
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new AppError(`Campo obrigatório numérico: "${field}".`, 400);
  }
  return value;
}

export class CopilotoIaController {
  constructor(
    private useCases: CopilotoIaUseCases,
    private writebackUseCases: CopilotoBitrixWritebackUseCases,
    private contextualCopilot?: ContextualCopilotPort,
  ) {}

  lookupLead = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const query = typeof req.query.q === 'string' ? req.query.q : '';
      const lead = await this.useCases.lookupLead(organizationId, query);
      res.json({ success: true, data: lead });
    } catch (error: any) {
      next(error);
    }
  };

  searchLeads = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const query = typeof req.query.q === 'string' ? req.query.q : '';
      const leads = await this.useCases.searchLeads(organizationId, query);
      res.json({ success: true, data: leads });
    } catch (error: any) {
      next(error);
    }
  };

  /**
   * Copiloto comercial contextual (Luca 74): primeiro chamador HTTP do gateway
   * com `toolContext` da matriz Ada. Organização/papel saem só da sessão
   * autenticada; o corpo é validado na porta e campos privilegiados são
   * rejeitados lá, nunca repassados.
   */
  askContextualAssistant = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.contextualCopilot) {
        throw new AppError('Copiloto contextual não configurado neste ambiente.', 503);
      }
      const { id: userId, organizationId, role } = (req as AuthRequest).user;
      const result = await this.contextualCopilot.ask({ userId, organizationId, role }, req.body);
      res.json({ success: true, data: result });
    } catch (error: any) {
      if (error instanceof ContextualCopilotRequestError) {
        next(new AppError(error.message, error.statusCode));
        return;
      }
      next(error);
    }
  };

  createConversation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const body = req.body as Record<string, unknown>;
      const source = requireString(body, 'source') as CopilotoConversationSource;
      if (!VALID_SOURCES.includes(source)) {
        throw new AppError(`source inválido. Valores aceitos: ${VALID_SOURCES.join(', ')}.`, 400);
      }
      const conversation = await this.useCases.createConversation(
        organizationId,
        {
          source,
          title: optionalString(body, 'title'),
          externalMeetingId: optionalString(body, 'externalMeetingId'),
          leadId: optionalString(body, 'leadId'),
          companyId: optionalString(body, 'companyId'),
          contactId: optionalString(body, 'contactId'),
        },
        userId,
      );
      res.status(201).json({ success: true, data: conversation });
    } catch (error: any) {
      next(error);
    }
  };

  listConversations = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const query = req.query as Record<string, string | undefined>;
      const status =
        query.status && VALID_STATUSES.includes(query.status as CopilotoConversationStatus)
          ? (query.status as CopilotoConversationStatus)
          : undefined;
      const conversations = await this.useCases.listConversations(organizationId, {
        status,
        leadId: query.leadId || undefined,
        companyId: query.companyId || undefined,
        contactId: query.contactId || undefined,
      });
      res.json({ success: true, data: conversations });
    } catch (error: any) {
      next(error);
    }
  };

  getConversation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const conversation = await this.useCases.getConversation(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data: conversation });
    } catch (error: any) {
      next(error);
    }
  };

  startCapture = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const conversation = await this.useCases.startCapture(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data: conversation });
    } catch (error: any) {
      next(error);
    }
  };

  stopCapture = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const conversation = await this.useCases.stopCapture(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data: conversation });
    } catch (error: any) {
      next(error);
    }
  };

  markReady = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const conversation = await this.useCases.markReady(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data: conversation });
    } catch (error: any) {
      next(error);
    }
  };

  markFailed = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const conversation = await this.useCases.markFailed(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data: conversation });
    } catch (error: any) {
      next(error);
    }
  };

  cancel = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const conversation = await this.useCases.cancel(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data: conversation });
    } catch (error: any) {
      next(error);
    }
  };

  recordConsent = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const body = req.body as Record<string, unknown>;
      const granted = body.granted === true;
      const method = requireString(body, 'method');
      const textVersion = requireString(body, 'textVersion');
      const actorId = optionalString(body, 'actorId') ?? userId;
      const conversationId = routeParam(req.params.id, 'id');
      const record = await this.useCases.recordConsent(organizationId, conversationId, {
        method,
        textVersion,
        actorId,
        granted,
      });
      // Consentimento é o registro mais sensível deste módulo (base legal da captura) —
      // auditoria explícita além do que a extensão automática do Prisma cobre, mesmo padrão de
      // src/features/lgpd/lgpd.routes.ts. Chamada aqui (não em CopilotoIaUseCases) para manter a
      // camada de aplicação testável sem Postgres real — ver AGENTS.md deste módulo.
      await AuditService.log({
        action: 'UPDATE',
        entity: 'COPILOTO_IA_CONSENT',
        entityId: conversationId,
        actorId,
        tenantId: organizationId,
        ipAddress: req.ip,
        afterState: { granted, method, textVersion },
      });
      res.status(201).json({ success: true, data: record });
    } catch (error: any) {
      next(error);
    }
  };

  requestAudioUploadUrl = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const conversationId = routeParam(req.params.id, 'id');
      await this.useCases.assertCanUploadAudio(organizationId, conversationId);

      const body = req.body as Record<string, unknown>;
      const mimeType =
        typeof body.mimeType === 'string' && body.mimeType.trim()
          ? body.mimeType.trim()
          : 'audio/webm';
      const extension = mimeType.split('/')[1]?.split(';')[0] || 'bin';
      const objectKey = `copiloto-ia/${organizationId}/${conversationId}/${randomUUID()}.${extension}`;

      const { signedUrl } = await getUploadUrl(objectKey, mimeType);
      res.json({ success: true, data: { signedUrl, objectKey, mimeType } });
    } catch (error: any) {
      next(error);
    }
  };

  completeAudioUpload = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const conversationId = routeParam(req.params.id, 'id');
      const body = req.body as Record<string, unknown>;

      const conversation = await this.useCases.completeAudioUpload(organizationId, conversationId, {
        objectKey: requireString(body, 'objectKey'),
        mimeType: requireString(body, 'mimeType'),
        sizeBytes: requireNumber(body, 'sizeBytes'),
        durationMs: typeof body.durationMs === 'number' ? body.durationMs : undefined,
      });

      // Enfileirado aqui (não em CopilotoIaUseCases) pelo mesmo motivo de AuditService.log acima:
      // manter `application/` testável sem depender de Redis/BullMQ real.
      await enqueueTranscribeConversationJob({ conversationId, organizationId });

      res.json({ success: true, data: conversation });
    } catch (error: any) {
      next(error);
    }
  };

  addTranscriptSegments = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const body = req.body as Record<string, unknown>;
      const rawSegments = Array.isArray(body.segments) ? body.segments : [body];
      const segments = rawSegments.map((raw) => {
        // `segments: [null]`/itens não-objeto → 400 (antes: TypeError em `segment.speakerLabel` → 500).
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new AppError('Cada segmento de transcrição deve ser um objeto.', 400);
        }
        const segment = raw as Record<string, unknown>;
        return {
          speakerLabel: optionalString(segment, 'speakerLabel'),
          startMs: requireNumber(segment, 'startMs'),
          endMs: requireNumber(segment, 'endMs'),
          text: requireString(segment, 'text'),
          confidence:
            typeof segment.confidence === 'number' ? (segment.confidence as number) : undefined,
        };
      });
      const created = await this.useCases.addTranscriptSegments(
        organizationId,
        routeParam(req.params.id, 'id'),
        segments,
      );
      res.status(201).json({ success: true, data: created });
    } catch (error: any) {
      next(error);
    }
  };

  createInsight = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const body = req.body as Record<string, unknown>;
      const insight = await this.useCases.createInsight(
        organizationId,
        routeParam(req.params.id, 'id'),
        {
          type: requireString(body, 'type'),
          valueJson: body.valueJson ?? {},
          confidence: typeof body.confidence === 'number' ? body.confidence : undefined,
          evidenceSegmentIds: Array.isArray(body.evidenceSegmentIds)
            ? (body.evidenceSegmentIds as string[])
            : undefined,
        },
      );
      res.status(201).json({ success: true, data: insight });
    } catch (error: any) {
      next(error);
    }
  };

  listInsights = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const insights = await this.useCases.listInsights(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data: insights });
    } catch (error: any) {
      next(error);
    }
  };

  createCrmFieldSuggestion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const body = req.body as Record<string, unknown>;
      const entityType = requireString(body, 'entityType') as CopilotoCrmEntityType;
      if (!VALID_ENTITY_TYPES.includes(entityType)) {
        throw new AppError(
          `entityType inválido. Valores aceitos: ${VALID_ENTITY_TYPES.join(', ')}.`,
          400,
        );
      }
      const suggestion = await this.useCases.createCrmFieldSuggestion(
        organizationId,
        routeParam(req.params.id, 'id'),
        {
          entityType,
          entityId: requireString(body, 'entityId'),
          fieldCode: requireString(body, 'fieldCode'),
          previousValue: optionalString(body, 'previousValue'),
          suggestedValue: requireString(body, 'suggestedValue'),
          confidence: typeof body.confidence === 'number' ? body.confidence : undefined,
        },
      );
      res.status(201).json({ success: true, data: suggestion });
    } catch (error: any) {
      next(error);
    }
  };

  approveCrmFieldSuggestion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const suggestionId = routeParam(req.params.id, 'id');
      const suggestion = await this.useCases.approveCrmFieldSuggestion(
        organizationId,
        suggestionId,
        userId,
      );
      // Aprovação é uma decisão humana sobre gravar um valor no CRM (mesmo antes do writeback
      // real — Onda 4/8 — existir) — auditoria explícita, mesmo raciocínio do consentimento acima.
      await AuditService.log({
        action: 'UPDATE',
        entity: 'COPILOTO_IA_CRM_FIELD_SUGGESTION',
        entityId: suggestionId,
        actorId: userId,
        tenantId: organizationId,
        ipAddress: req.ip,
        beforeState: { status: 'PENDING' },
        afterState: { status: 'APPROVED', fieldCode: suggestion.fieldCode },
      });
      res.json({ success: true, data: suggestion });
    } catch (error: any) {
      next(error);
    }
  };

  rejectCrmFieldSuggestion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const suggestionId = routeParam(req.params.id, 'id');
      const suggestion = await this.useCases.rejectCrmFieldSuggestion(
        organizationId,
        suggestionId,
        userId,
      );
      await AuditService.log({
        action: 'UPDATE',
        entity: 'COPILOTO_IA_CRM_FIELD_SUGGESTION',
        entityId: suggestionId,
        actorId: userId,
        tenantId: organizationId,
        ipAddress: req.ip,
        beforeState: { status: 'PENDING' },
        afterState: { status: 'REJECTED', fieldCode: suggestion.fieldCode },
      });
      res.json({ success: true, data: suggestion });
    } catch (error: any) {
      next(error);
    }
  };

  createDealHealthSnapshot = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const body = req.body as Record<string, unknown>;
      const snapshot = await this.useCases.recordDealHealthSnapshot(organizationId, {
        leadId: routeParam(req.params.leadId, 'leadId'),
        score: requireNumber(body, 'score'),
        factorsJson: body.factorsJson ?? {},
      });
      res.status(201).json({ success: true, data: snapshot });
    } catch (error: any) {
      next(error);
    }
  };

  listDealHealthSnapshots = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const snapshots = await this.useCases.listDealHealthSnapshots(
        organizationId,
        routeParam(req.params.leadId, 'leadId'),
      );
      res.json({ success: true, data: snapshots });
    } catch (error: any) {
      next(error);
    }
  };

  // ─── Onda 4 — mapeamento de campo Bitrix + writeback ────────────────────

  listBitrixFieldMappings = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const mappings = await this.writebackUseCases.listFieldMappings(organizationId);
      res.json({ success: true, data: mappings });
    } catch (error: any) {
      next(error);
    }
  };

  upsertBitrixFieldMapping = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const body = req.body as Record<string, unknown>;
      const entityType = requireString(body, 'entityType') as CopilotoCrmEntityType;
      if (!VALID_ENTITY_TYPES.includes(entityType)) {
        throw new AppError(
          `entityType inválido. Valores aceitos: ${VALID_ENTITY_TYPES.join(', ')}.`,
          400,
        );
      }
      const mapping = await this.writebackUseCases.upsertFieldMapping(organizationId, {
        entityType,
        semanticField: requireString(body, 'semanticField'),
        bitrixFieldCode: requireString(body, 'bitrixFieldCode'),
      });
      // Configuração de mapeamento é decisão administrativa que muda o destino de toda escrita
      // futura no Bitrix — auditada explicitamente, mesmo padrão do resto do módulo.
      await AuditService.log({
        action: 'UPDATE',
        entity: 'COPILOTO_IA_BITRIX_FIELD_MAPPING',
        entityId: mapping.id,
        actorId: userId,
        tenantId: organizationId,
        ipAddress: req.ip,
        afterState: { ...mapping },
      });
      res.status(201).json({ success: true, data: mapping });
    } catch (error: any) {
      next(error);
    }
  };

  deleteBitrixFieldMapping = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const mappingId = routeParam(req.params.id, 'id');
      await this.writebackUseCases.deleteFieldMapping(organizationId, mappingId);
      await AuditService.log({
        action: 'DELETE',
        entity: 'COPILOTO_IA_BITRIX_FIELD_MAPPING',
        entityId: mappingId,
        actorId: userId,
        tenantId: organizationId,
        ipAddress: req.ip,
      });
      res.status(204).send();
    } catch (error: any) {
      next(error);
    }
  };

  writebackCrmFieldSuggestion = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const suggestion = await this.writebackUseCases.writebackSuggestion(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      // EXPORT é a mesma ação usada por exportLeadToBitrixNow (outboundSync.ts) para escrita
      // real no Bitrix — mantém o mesmo vocabulário de auditoria em toda a plataforma.
      await AuditService.log({
        action: 'EXPORT',
        entity: 'COPILOTO_IA_CRM_FIELD_SUGGESTION',
        entityId: suggestion.id,
        actorId: userId,
        tenantId: organizationId,
        ipAddress: req.ip,
        afterState: { status: suggestion.status, writebackError: suggestion.writebackError },
      });
      res.json({ success: true, data: suggestion });
    } catch (error: any) {
      next(error);
    }
  };

  // ─── Onda 6 — Coaching + Handoff ─────────────────────────────────────────

  getCoachingEvaluation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const evaluation = await this.useCases.getCoachingEvaluation(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data: evaluation });
    } catch (error: any) {
      next(error);
    }
  };

  getHandoffSummary = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const handoff = await this.useCases.getHandoffSummary(
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      res.json({ success: true, data: handoff });
    } catch (error: any) {
      next(error);
    }
  };

  // ─── Onda 7 — SLA/tempo de resposta no WhatsApp ─────────────────────────

  getWhatsAppResponseTimeStats = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const stats = await this.useCases.getWhatsAppResponseTimeStats(
        organizationId,
        routeParam(req.params.leadId, 'leadId'),
      );
      res.json({ success: true, data: stats });
    } catch (error: any) {
      next(error);
    }
  };

  getNextBestAction = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const recommendation = await this.useCases.getNextBestAction(
        organizationId,
        routeParam(req.params.leadId, 'leadId'),
      );
      res.json({ success: true, data: recommendation });
    } catch (error: any) {
      next(error);
    }
  };
}
