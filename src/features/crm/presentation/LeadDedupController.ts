import type { NextFunction, Request, Response } from 'express';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import type {
  ConfirmedLeadMergeGroup,
  LeadDeduplicationService,
} from '../application/LeadDeduplicationService.js';

const MAX_CONFIRMED_GROUPS = 500;
const MAX_DUPLICATES_PER_GROUP = 1000;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * FIX-CODIGO-12-20261215: valida o corpo do unmerge — só o ID da trilha LEAD_MERGE.
 * O serviço (executeLeadUnmerge) já tem as guardas de estado; aqui é só formato.
 */
export function parseLeadUnmergeBody(
  body: unknown,
): { ok: true; mergeAuditLogId: string } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Corpo do unmerge deve ser um objeto.' };
  }
  const { mergeAuditLogId } = body as { mergeAuditLogId?: unknown };
  if (!isNonEmptyString(mergeAuditLogId) || mergeAuditLogId.length > 200) {
    return { ok: false, error: 'mergeAuditLogId é obrigatório (texto não vazio).' };
  }
  return { ok: true, mergeAuditLogId };
}

/**
 * Valida o corpo opcional do merge: `groups` (IDs confirmados no preview) e `maxGroups`
 * (teto de lote). Ausente = comportamento anterior; presente e inválido = 400, nunca
 * merge silencioso sobre payload malformado.
 */
export function parseLeadMergeBody(
  body: unknown,
):
  | { ok: true; confirmedGroups?: ConfirmedLeadMergeGroup[]; maxGroups?: number }
  | { ok: false; error: string } {
  if (body === undefined || body === null) return { ok: true };
  if (typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Corpo do merge deve ser um objeto.' };
  }
  const { groups, maxGroups } = body as { groups?: unknown; maxGroups?: unknown };

  let confirmedGroups: ConfirmedLeadMergeGroup[] | undefined;
  if (groups !== undefined) {
    if (!Array.isArray(groups) || groups.length > MAX_CONFIRMED_GROUPS) {
      return {
        ok: false,
        error: `groups deve ser uma lista de até ${MAX_CONFIRMED_GROUPS} grupos confirmados.`,
      };
    }
    confirmedGroups = [];
    for (const group of groups) {
      const candidate = group as Partial<ConfirmedLeadMergeGroup> | null;
      if (
        !candidate ||
        typeof candidate !== 'object' ||
        !isNonEmptyString(candidate.contactId) ||
        !isNonEmptyString(candidate.survivorId) ||
        !Array.isArray(candidate.duplicateIds) ||
        candidate.duplicateIds.length === 0 ||
        candidate.duplicateIds.length > MAX_DUPLICATES_PER_GROUP ||
        !candidate.duplicateIds.every(isNonEmptyString) ||
        candidate.duplicateIds.includes(candidate.survivorId)
      ) {
        return {
          ok: false,
          error:
            'Cada grupo confirmado exige contactId, survivorId e duplicateIds (textos não vazios, sobrevivente fora dos duplicados).',
        };
      }
      confirmedGroups.push({
        contactId: candidate.contactId,
        survivorId: candidate.survivorId,
        duplicateIds: candidate.duplicateIds,
      });
    }
  }

  if (
    maxGroups !== undefined &&
    (typeof maxGroups !== 'number' || !Number.isInteger(maxGroups) || maxGroups < 1)
  ) {
    return { ok: false, error: 'maxGroups deve ser um inteiro positivo.' };
  }

  return { ok: true, confirmedGroups, maxGroups };
}

/**
 * CRM-002/003 (auditoria de débito técnico): caller real de LeadDeduplicationService, que até
 * a Onda CRM/RevOps era um serviço órfão (sem rota/job/cron nenhum). Dois passos de propósito —
 * preview (só leitura) e merge (destrutivo, soft-delete) — nunca um botão único que já mescla:
 * é uma operação irreversível o suficiente (soft-delete + reatribuição de 32 relações) pra exigir
 * confirmação explícita do usuário depois de ver os grupos. O merge aceita os grupos
 * confirmados no preview (só mescla o que foi visto) e o unmerge desfaz um merge a
 * partir do ID da trilha LEAD_MERGE, com as guardas de estado do serviço virando 409.
 */
export class LeadDedupController {
  constructor(private leadDeduplicationService: LeadDeduplicationService) {}

  preview = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const result = await this.leadDeduplicationService.previewDuplicates(orgId);
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };

  merge = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const parsed = parseLeadMergeBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ success: false, error: parsed.error });
        return;
      }
      const result = await this.leadDeduplicationService.deduplicateByEmail(orgId, {
        confirmedGroups: parsed.confirmedGroups,
        maxGroups: parsed.maxGroups,
      });
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };

  /**
   * FIX-CODIGO-12-20261215: expõe o unmerge da FIX-CODIGO-7 (antes serviço sem
   * rota — código morto). Guardas de estado do serviço viram 409, não 500.
   */
  unmerge = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const parsed = parseLeadUnmergeBody(req.body);
      if (!parsed.ok) {
        res.status(400).json({ success: false, error: parsed.error });
        return;
      }
      const result = await this.leadDeduplicationService.executeLeadUnmerge(
        orgId,
        parsed.mergeAuditLogId,
      );
      res.json({ success: true, data: result });
    } catch (error: any) {
      if (error instanceof Error && /^(executeLeadUnmerge|planLeadUnmerge):/.test(error.message)) {
        res.status(409).json({ success: false, error: error.message });
        return;
      }
      next(error);
    }
  };
}
