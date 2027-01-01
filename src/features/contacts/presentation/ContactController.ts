import type { NextFunction, Request, Response } from 'express';
import { cleanCopyIdentifier } from '../../../lib/zod.js';
import { clampQueryLimit, clampQueryPage } from '../../../shared/http/queryLimit.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import type { ContactUseCases } from '../application/ContactUseCases.js';
import type { ContactSort, ContactSortField } from '../domain/Contact.js';

const CONTACT_SORT_FIELDS: readonly ContactSortField[] = ['name', 'seniority', 'createdAt'];

/**
 * Parse de `sort`/`dir` com allowlist fechada (Blueprint 45 Onda 0B). Qualquer valor
 * não-string (array/objeto via `?sort[]=x`), campo fora da lista ou direção inválida
 * ignora a ordenação inteira e cai no default do repositório (createdAt desc) —
 * entrada do usuário nunca é interpolada em `orderBy`.
 */
export function parseContactSort(sort: unknown, dir: unknown): ContactSort | undefined {
  if (typeof sort !== 'string' || typeof dir !== 'string') return undefined;
  // FIX-LEADS-49: sort/dir copiados fullwidth/invisível caíam no default em
  // silêncio; limpa antes da allowlist (fora dela segue default).
  const field = cleanCopyIdentifier(sort);
  const direction = cleanCopyIdentifier(dir);
  if (!CONTACT_SORT_FIELDS.includes(field as ContactSortField)) return undefined;
  if (direction !== 'asc' && direction !== 'desc') return undefined;
  return { field: field as ContactSortField, direction };
}

export class ContactController {
  constructor(private contactUseCases: ContactUseCases) {}

  getContacts = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const page = clampQueryPage(req.query.page);
      const limit = clampQueryLimit(req.query.limit);
      // `req.query.q` pode chegar como array (`?q=a&q=b`) ou objeto (`?q[x]=y`), não só
      // string — `as string | undefined` só engana o TypeScript, não o runtime. Sem checar o
      // tipo de verdade, `query` seguia direto para `contactSearchIndexClauses`
      // (src/lib/crypto/piiIndex.ts), que chama `.replace`/`.includes` como se fosse sempre
      // string — um array nesse ponto derruba a rota com TypeError (CodeQL: "Type confusion
      // through parameter tampering"). Mesmo padrão já usado em outros controllers deste
      // projeto (ex.: Crm360Controller.ts) para qualquer `req.query` de busca livre.
      const query = typeof req.query.q === 'string' ? req.query.q : undefined;
      const sort = parseContactSort(req.query.sort, req.query.dir);
      const result = await this.contactUseCases.findContacts(orgId, query, page, limit, sort);
      res.json({ success: true, data: result.data, meta: result.meta });
    } catch (error: any) {
      next(error);
    }
  };

  getContactById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const contact = await this.contactUseCases.findContactById(
        orgId,
        routeParam(req.params.id, 'id'),
      );
      if (!contact) {
        res.status(404).json({ success: false, error: 'Contact not found' });
        return;
      }
      res.json({ success: true, data: contact });
    } catch (error: any) {
      next(error);
    }
  };

  createContact = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const contact = await this.contactUseCases.createContact(orgId, req.body);
      res.status(201).json({ success: true, data: contact });
    } catch (error: any) {
      next(error);
    }
  };

  updateContact = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const contact = await this.contactUseCases.updateContact(
        orgId,
        routeParam(req.params.id, 'id'),
        req.body,
      );
      res.json({ success: true, data: contact });
    } catch (error: any) {
      next(error);
    }
  };

  deleteContact = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      await this.contactUseCases.deleteContact(orgId, routeParam(req.params.id, 'id'));
      res.status(204).send();
    } catch (error: any) {
      next(error);
    }
  };

  enrichContact = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const result = await this.contactUseCases.enrichContact(
        orgId,
        routeParam(req.params.id, 'id'),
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
