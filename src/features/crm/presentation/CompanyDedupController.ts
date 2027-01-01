import type { NextFunction, Request, Response } from 'express';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import type {
  CompanyDedupConfirmedGroup,
  CompanyDeduplicationOptions,
  CompanyDeduplicationService,
} from '../application/CompanyDeduplicationService.js';

/**
 * Item 13 (Inteligência de Dados & Enriquecimento) — mesmo padrão de dois passos do
 * `LeadDedupController`: preview (só leitura) e merge (destrutivo, soft-delete + limpeza da
 * cadeia de Account Intelligence da empresa duplicada) exigem confirmação explícita separada.
 *
 * FIX-CODIGO-6-20261215 (paridade com Lead FIX-CODIGO-3): o merge aceita os grupos
 * confirmados no preview (`{ groups: [{ survivorId, duplicateIds }], maxGroups? }`) e só
 * mescla grupo idêntico ao confirmado. Body vazio mescla sem confirmação, mas sob o
 * teto de rodada do serviço (default 100 grupos, `groupsRemaining` reporta o resto
 * para a próxima chamada) — não mescla mais tudo numa rodada só como na main.
 *
 * Unmerge (FIX-CODIGO-8) NÃO tem endpoint neste controller/porte — é service-only
 * (`executeCompanyUnmerge`); expor rota exige decisão própria (ver PORT-COMPANY.md).
 */
const MAX_CONFIRMED_GROUPS = 500;
const MAX_DUPLICATES_PER_GROUP = 1000;

export function parseCompanyMergeBody(body: unknown): CompanyDeduplicationOptions | null {
  if (body === undefined || body === null) return {};
  if (typeof body !== 'object' || Array.isArray(body)) return null;
  const { groups, maxGroups } = body as { groups?: unknown; maxGroups?: unknown };

  const options: CompanyDeduplicationOptions = {};
  if (maxGroups !== undefined) {
    if (typeof maxGroups !== 'number' || !Number.isFinite(maxGroups)) return null;
    options.maxGroups = maxGroups;
  }
  if (groups === undefined) return options;
  if (!Array.isArray(groups) || groups.length > MAX_CONFIRMED_GROUPS) return null;

  const confirmedGroups: CompanyDedupConfirmedGroup[] = [];
  for (const group of groups) {
    if (typeof group !== 'object' || group === null) return null;
    const { survivorId, duplicateIds } = group as {
      survivorId?: unknown;
      duplicateIds?: unknown;
    };
    if (typeof survivorId !== 'string' || survivorId.length === 0) return null;
    if (
      !Array.isArray(duplicateIds) ||
      duplicateIds.length === 0 ||
      duplicateIds.length > MAX_DUPLICATES_PER_GROUP ||
      !duplicateIds.every((id) => typeof id === 'string' && id.length > 0) ||
      duplicateIds.includes(survivorId)
    ) {
      return null;
    }
    confirmedGroups.push({ survivorId, duplicateIds: duplicateIds as string[] });
  }
  options.confirmedGroups = confirmedGroups;
  return options;
}

export class CompanyDedupController {
  constructor(private companyDeduplicationService: CompanyDeduplicationService) {}

  preview = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const result = await this.companyDeduplicationService.previewDuplicates(orgId);
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };

  merge = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const options = parseCompanyMergeBody(req.body);
      if (!options) {
        res.status(400).json({ success: false, error: 'Payload de merge inválido' });
        return;
      }
      const result = await this.companyDeduplicationService.deduplicate(orgId, options);
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };
}
