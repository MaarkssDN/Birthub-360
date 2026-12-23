import type { NextFunction, Request, Response } from 'express';
import { clampQueryLimit, clampQueryPage } from '../../../../shared/http/queryLimit.js';
import { routeParam } from '../../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../../shared/middlewares/authenticateToken.js';
import { cleanMatrixCopyText, parseBrandFilter } from '../../brandFilter.js';
import type { ObjectionMatrixUseCases } from '../application/ObjectionMatrixUseCases.js';
import { generateObjectionSuggestions } from '../application/objectionGenerator.service.js';

export class ObjectionMatrixController {
  constructor(private useCases: ObjectionMatrixUseCases) {}

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const brand = parseBrandFilter(req.query.brand);
      // page/limit copiados (fullwidth/zero-width) casam o número limpo (FIX-PLAYBOOKS-35);
      // sem isso o parseInt caía no padrão e a listagem voltava à primeira página.
      const page = clampQueryPage(cleanMatrixCopyText(req.query.page));
      // Default legado das matrizes é 200 (usePlaybookMatrixData); o helper só
      // saneia: negativo/repetido/não numérico → 200, gigante → teto de 200.
      const limit = clampQueryLimit(cleanMatrixCopyText(req.query.limit), 200);
      const brand = typeof req.query.brand === 'string' ? req.query.brand : undefined;
      const page = clampQueryPage(req.query.page);
      // Default/teto históricos desta rota (200); entrada inválida, negativa,
      // fracionária ou array não chega mais ao Prisma como take inválido.
      const limit = clampQueryLimit(req.query.limit, { defaultLimit: 200, maxLimit: 200 });
      const result = await this.useCases.findItems(orgId, brand, page, limit);
      res.json({ success: true, data: result.data, meta: result.meta });
    } catch (error: any) {
      next(error);
    }
  };

  /** Item 7 de "IA Agêntica de Vendas": gera sugestões a partir de negócios REALMENTE perdidos —
   * nunca persiste sozinho. Cada sugestão aprovada vira um item real via `create` abaixo, mesmo
   * fluxo e mesma permissão de sempre (o gate de autorização não muda, só ganha uma etapa de
   * proposta antes). */
  generateSuggestions = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const result = await generateObjectionSuggestions(orgId);
      // `meta` (não um campo solto) porque apiFetch (src/lib/api.ts) só preserva o envelope
      // {data, meta} inteiro quando a chave 'meta' está presente na resposta — qualquer outra
      // chave irmã de `data` seria descartada no unwrap padrão {success, data}.
      res.json({
        success: true,
        data: result.suggestions,
        meta: { emptyReason: result.emptyReason },
      });
    } catch (error: any) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const item = await this.useCases.createItem(orgId, req.body);
      res.status(201).json({ success: true, data: item });
    } catch (error: any) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const item = await this.useCases.updateItem(orgId, routeParam(req.params.id, 'id'), req.body);
      res.json({ success: true, data: item });
    } catch (error: any) {
      next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      await this.useCases.deleteItem(orgId, routeParam(req.params.id, 'id'));
      res.status(204).send();
    } catch (error: any) {
      next(error);
    }
  };
}
