import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AuditService } from '../../../lib/audit/audit.service.js';
import { getUploadUrl } from '../../../lib/storage/index.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { CopilotoBitrixWritebackUseCases } from '../application/CopilotoBitrixWritebackUseCases.js';
import type { CopilotoIaUseCases } from '../application/CopilotoIaUseCases.js';
import { cleanLeadLookupQuery } from '../application/leadLookup.js';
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

// FIX-LEADS-69: fronteira HTTP — artefato de cópia (fullwidth/invisível) em enum/id/código
// casa a forma limpa antes de validar enum/filtro (antes: enum em variante era 400 indevido e
// filtro status em variante era ignorado, alargando a listagem). Só-invisível vale ausente:
// obrigatório falha explícito, opcional vira undefined, filtro informado falha sem alargar.
// Texto livre (título, transcrição, valor sugerido) preserva a grafia — só o só-invisível sai.
const cleanCopy = cleanLeadLookupQuery;

function requireString(body: Record<string, unknown>, field: string): string {
  const value = body[field];
  if (typeof value !== 'string' || !cleanCopy(value)) {
    throw new AppError(`Campo obrigatório: "${field}".`, 400);
  }
  return value;
}

function optionalString(body: Record<string, unknown>, field: string): string | undefined {
  const value = body[field];
  return typeof value === 'string' && cleanCopy(value) ? value : undefined;
}

/** Id/código/enum obrigatório: devolve a forma limpa. */
function requireCode(body: Record<string, unknown>, field: string): string {
  return cleanCopy(requireString(body, field));
}

/** Id/código opcional: forma limpa, ou undefined se ausente/só-invisível. */
function optionalCode(body: Record<string, unknown>, field: string): string | undefined {
  const value = optionalString(body, field);
  return value === undefined ? undefined : cleanCopy(value);
}

/** Parâmetro de rota (id) na forma limpa; só-invisível é 400 explícito, nunca consulta fantasma. */
function cleanParam(value: string | string[] | undefined, name: string): string {
  const cleaned = cleanCopy(routeParam(value, name));
  if (!cleaned) throw new AppError(`Parâmetro de rota "${name}" inválido.`, 400);
  return cleaned;
}

/** Filtro de query informado: forma limpa; informado mas só-invisível falha sem alargar a lista. */
function cleanQueryFilter(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined;
  const cleaned = cleanCopy(value);
  if (!cleaned) throw new AppError(`Filtro "${field}" inválido.`, 400);
  return cleaned;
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

  createConversation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const body = req.body as Record<string, unknown>;
      const source = requireCode(body, 'source') as CopilotoConversationSource;
      if (!VALID_SOURCES.includes(source)) {
        throw new AppError(`source inválido. Valores aceitos: ${VALID_SOURCES.join(', ')}.`, 400);
      }
      const conversation = await this.useCases.createConversation(
        organizationId,
        {
          source,
          title: optionalString(body, 'title'),
          externalMeetingId: optionalCode(body, 'externalMeetingId'),
          leadId: optionalCode(body, 'leadId'),
          companyId: optionalCode(body, 'companyId'),
          contactId: optionalCode(body, 'contactId'),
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
      const { organizationId, id: userId, role } = (req as AuthRequest).user;
      const query = req.query as Record<string, string | undefined>;
      const status =
        query.status && VALID_STATUSES.includes(query.status as CopilotoConversationStatus)
          ? (query.status as CopilotoConversationStatus)
          : undefined;
      const conversations = await this.useCases.listConversations(
        organizationId,
        {
          status,
          leadId: query.leadId || undefined,
          companyId: query.companyId || undefined,
          contactId: query.contactId || undefined,
        },
        { userId, role },
      );
      const rawStatus = cleanQueryFilter(query.status, 'status');
      if (
        rawStatus !== undefined &&
        !VALID_STATUSES.includes(rawStatus as CopilotoConversationStatus)
      ) {
        throw new AppError(`status inválido. Valores aceitos: ${VALID_STATUSES.join(', ')}.`, 400);
      }
      const status = rawStatus as CopilotoConversationStatus | undefined;
      const conversations = await this.useCases.listConversations(organizationId, {
        status,
        leadId: cleanQueryFilter(query.leadId, 'leadId'),
        companyId: cleanQueryFilter(query.companyId, 'companyId'),
        contactId: cleanQueryFilter(query.contactId, 'contactId'),
      });
      res.json({ success: true, data: conversations });
    } catch (error: any) {
      next(error);
    }
  };

  getConversation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId, role } = (req as AuthRequest).user;
      const conversation = await this.useCases.getConversation(
        organizationId,
        routeParam(req.params.id, 'id'),
        { userId, role },
        cleanParam(req.params.id, 'id'),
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
        cleanParam(req.params.id, 'id'),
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
        cleanParam(req.params.id, 'id'),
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
        cleanParam(req.params.id, 'id'),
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
        cleanParam(req.params.id, 'id'),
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
        cleanParam(req.params.id, 'id'),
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
      // actorId nunca vem do corpo: consentimento e auditoria registram sempre o usuário
      // autenticado, senão qualquer SDR/CLOSER registraria consentimento em nome de outro.
      const actorId = userId;
      const conversationId = routeParam(req.params.id, 'id');
      const method = requireCode(body, 'method');
      const textVersion = requireCode(body, 'textVersion');
      const actorId = optionalCode(body, 'actorId') ?? userId;
      const conversationId = cleanParam(req.params.id, 'id');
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
      const conversationId = cleanParam(req.params.id, 'id');
      await this.useCases.assertCanUploadAudio(organizationId, conversationId);

      const body = req.body as Record<string, unknown>;
      const mimeType =
        typeof body.mimeType === 'string' && cleanCopy(body.mimeType)
          ? cleanCopy(body.mimeType)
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
      const conversationId = cleanParam(req.params.id, 'id');
      const body = req.body as Record<string, unknown>;

      const conversation = await this.useCases.completeAudioUpload(organizationId, conversationId, {
        objectKey: requireCode(body, 'objectKey'),
        mimeType: requireCode(body, 'mimeType'),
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
        cleanParam(req.params.id, 'id'),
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
        cleanParam(req.params.id, 'id'),
        {
          type: requireCode(body, 'type'),
          valueJson: body.valueJson ?? {},
          confidence: typeof body.confidence === 'number' ? body.confidence : undefined,
          evidenceSegmentIds: Array.isArray(body.evidenceSegmentIds)
            ? [
                ...new Set(
                  body.evidenceSegmentIds
                    .filter((id): id is string => typeof id === 'string')
                    .map(cleanCopy)
                    .filter(Boolean),
                ),
              ]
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
        cleanParam(req.params.id, 'id'),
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
      const entityType = requireCode(body, 'entityType') as CopilotoCrmEntityType;
      if (!VALID_ENTITY_TYPES.includes(entityType)) {
        throw new AppError(
          `entityType inválido. Valores aceitos: ${VALID_ENTITY_TYPES.join(', ')}.`,
          400,
        );
      }
      const suggestion = await this.useCases.createCrmFieldSuggestion(
        organizationId,
        cleanParam(req.params.id, 'id'),
        {
          entityType,
          entityId: requireCode(body, 'entityId'),
          fieldCode: requireCode(body, 'fieldCode'),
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
      const suggestionId = cleanParam(req.params.id, 'id');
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
      const suggestionId = cleanParam(req.params.id, 'id');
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
        leadId: cleanParam(req.params.leadId, 'leadId'),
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
        cleanParam(req.params.leadId, 'leadId'),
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
      const entityType = requireCode(body, 'entityType') as CopilotoCrmEntityType;
      if (!VALID_ENTITY_TYPES.includes(entityType)) {
        throw new AppError(
          `entityType inválido. Valores aceitos: ${VALID_ENTITY_TYPES.join(', ')}.`,
          400,
        );
      }
      const mapping = await this.writebackUseCases.upsertFieldMapping(organizationId, {
        entityType,
        semanticField: requireCode(body, 'semanticField'),
        bitrixFieldCode: requireCode(body, 'bitrixFieldCode'),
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
      const mappingId = cleanParam(req.params.id, 'id');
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
        cleanParam(req.params.id, 'id'),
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
        cleanParam(req.params.id, 'id'),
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
        cleanParam(req.params.id, 'id'),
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
        cleanParam(req.params.leadId, 'leadId'),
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
        cleanParam(req.params.leadId, 'leadId'),
      );
      res.json({ success: true, data: recommendation });
    } catch (error: any) {
      next(error);
    }
  };
}
