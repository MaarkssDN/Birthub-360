import type { NextFunction, Request, Response } from 'express';
import { clampQueryLimit, clampQueryPage } from '../../../shared/http/queryLimit.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import type { CompanyUseCases } from '../application/CompanyUseCases.js';
import type { CompanySort, CompanySortField } from '../domain/Company.js';

const COMPANY_SORT_FIELDS: readonly CompanySortField[] = [
  'tradeName',
  'segment',
  'city',
  'status',
  'createdAt',
];

/**
 * Parse de `sort`/`dir` com allowlist fechada (mesmo padrão de parseContactSort):
 * qualquer valor fora da lista — ou tipo errado (`?sort[x]=y`, `?sort=a&sort=b`) —
 * vira `undefined` e a listagem cai na ordem padrão do servidor (createdAt desc).
 * A entrada nunca é interpolada em orderBy.
 */
export function parseCompanySort(sort: unknown, dir: unknown): CompanySort | undefined {
  if (typeof sort !== 'string' || typeof dir !== 'string') return undefined;
  if (!COMPANY_SORT_FIELDS.includes(sort as CompanySortField)) return undefined;
  if (dir !== 'asc' && dir !== 'desc') return undefined;
  return { field: sort as CompanySortField, direction: dir };
}

export class CompanyController {
  constructor(private companyUseCases: CompanyUseCases) {}

  getCompanies = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const page = clampQueryPage(req.query.page);
      const limit = clampQueryLimit(req.query.limit);
      // Mesmo padrão de ContactController.getContacts: `req.query.q` pode chegar como array
      // (`?q=a&q=b`) ou objeto (`?q[x]=y`), não só string — `as string | undefined` só
      // engana o TypeScript, não o runtime (CodeQL: "Type confusion through parameter
      // tampering").
      const query = typeof req.query.q === 'string' ? req.query.q : undefined;
      const sort = parseCompanySort(req.query.sort, req.query.dir);
      const result = await this.companyUseCases.findCompanies(orgId, query, page, limit, sort);
      res.json({ success: true, data: result.data, meta: result.meta });
    } catch (error: any) {
      next(error);
    }
  };

  getCompanyById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const company = await this.companyUseCases.findCompanyById(
        orgId,
        routeParam(req.params.id, 'id'),
      );
      if (!company) {
        res.status(404).json({ success: false, error: 'Company not found' });
        return;
      }
      res.json({ success: true, data: company });
    } catch (error: any) {
      next(error);
    }
  };

  createCompany = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const company = await this.companyUseCases.createCompany(orgId, req.body);
      res.status(201).json({ success: true, data: company });
    } catch (error: any) {
      next(error);
    }
  };

  updateCompany = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const company = await this.companyUseCases.updateCompany(
        orgId,
        routeParam(req.params.id, 'id'),
        req.body,
      );
      res.json({ success: true, data: company });
    } catch (error: any) {
      next(error);
    }
  };

  deleteCompany = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      await this.companyUseCases.deleteCompany(orgId, routeParam(req.params.id, 'id'));
      res.status(204).send();
    } catch (error: any) {
      next(error);
    }
  };

  enrichCompany = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const result = await this.companyUseCases.enrichCompany(
        orgId,
        routeParam(req.params.id, 'id'),
        {
          cnpj: req.body?.cnpj,
          segmentKeywords: req.body?.segmentKeywords,
        },
      );
      if ('pending' in result) {
        res.status(202).json({ success: true, data: { status: 'processing' } });
        return;
      }
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };
}
