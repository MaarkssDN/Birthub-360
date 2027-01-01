import type { NextFunction, Request, Response } from 'express';
import { isPlaybookKey, type PlaybookKey } from '../../config/playbooks.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';

/**
 * Filtro `brand` das listagens das matrizes de playbook.
 *
 * Antes, os controllers só aceitavam `typeof === 'string'` e repassavam o
 * valor cru ao repositório (`where.brand = brand`):
 * - `?brand=%20geral%20` (colar de planilha/URL montada à mão) não casava o
 *   `brand` gravado sem bordas e a listagem voltava vazia em silêncio;
 * - `?brand=geral&brand=geral` chega como array no Express, caía no
 *   `typeof` e o filtro sumia — listava todas as marcas como se o recorte
 *   valesse.
 *
 * Agora: apara bordas, vazio/só-espaços = sem filtro (como ausente, que é o
 * comportamento que o repositório já tinha para `''`), repetido com o mesmo
 * valor deduplica, e repetido com valores distintos ou tipo não-string é
 * 400 honesto em vez de filtro ignorado.
 *
 * Cópia de PDF/planilha/página ainda traz largura total ou invisível
 * (`?brand=ｇｅｒａｌ`, `geral\u200B`): só o `trim()` não casava o `brand`
 * limpo (listagem vazia), repetido em variante virava 400 falso e
 * só-invisível passava como filtro. NFKC dobra fullwidth/NBSP para ASCII e
 * zero-width/BOM/hífen suave são removidos — nunca distinguem marca real.
 */
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;

/**
 * Limpeza de cópia para a escrita das matrizes (FIX-PLAYBOOKS-32): a leitura
 * já casava `brand` limpo (frente 29), mas criar/atualizar item repassava
 * brand/framework/categoria/segmento/persona crus ao schema — `ｇｅｒａｌ`
 * e `ＳＰＩＮ` eram rejeitados como inválidos sobre dado real e segmento/
 * persona fullwidth gravavam incasáveis para agrupamento e filtro. Mesma
 * limpeza do filtro: NFKC dobra fullwidth/NBSP para ASCII e zero-width/BOM/
 * hífen suave são removidos; acento/caixa do rótulo são preservados e
 * só-invisível vale como vazio (o schema segue rejeitando). Valor não-string
 * passa intacto para o schema rejeitar honestamente.
 */
export function cleanMatrixCopyText(value: unknown): unknown {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim()
    : value;
}

/**
 * Fronteira dos repositórios Prisma das matrizes (FIX-PLAYBOOKS-34):
 * chamador direto (roleplay, promoção curada, IA/interno) não passa pelo
 * use case da frente 32 — tenant/id/brand e campo máquina/rótulo em
 * variante consultavam/gravavam fantasma e só-invisível passava como
 * presente. Obrigatório limpo ou 400 sem consultar/gravar; brand fora do
 * domínio também é 400, não registro incasável.
 */
export function requireMatrixCopyText(value: unknown, field: string): string {
  const cleaned = cleanMatrixCopyText(value);
  if (typeof cleaned !== 'string' || !cleaned) {
    throw new AppError(`${field} inválido`, 400);
  }
  return cleaned;
}

export function requireMatrixBrand(value: unknown): PlaybookKey {
  const brand = requireMatrixCopyText(value, 'brand');
  if (!isPlaybookKey(brand)) {
    throw new AppError('brand inválido', 400);
  }
  return brand;
}

/**
 * Texto livre obrigatório na fronteira do repositório: grafia/fullwidth é
 * preservada, mas invisível sai e só-invisível não grava campo em branco.
 */
export function requireMatrixFreeText(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new AppError(`${field} inválido`, 400);
  }
  const cleaned = value.replace(INVISIBLE_COPY_CHARS, '').trim();
  if (!cleaned) {
    throw new AppError(`${field} inválido`, 400);
  }
  return cleaned;
}

/**
 * Fronteira HTTP das matrizes (FIX-PLAYBOOKS-35): a rota valida o body com
 * `validateRequest(schema)` ANTES do use case da frente 32 limpar a cópia —
 * `brand: 'ｇｅｒａｌ'`, `framework: 'ＳＰＩＮ'` e categoria fullwidth eram
 * rejeitados como inválidos sobre dado real, e texto livre só-invisível
 * passava no `trim().min(1)` como presente. Este middleware roda antes da
 * validação: campo máquina/rótulo casa a forma limpa (NFKC + invisível fora)
 * e texto livre preserva a grafia/fullwidth, só o invisível sai — só-invisível
 * vira vazio e a validação segue rejeitando honestamente. Body não-objeto
 * passa intacto para a validação rejeitar; campo ausente segue ausente
 * (update parcial não ganha campo).
 */
export function cleanMatrixBodyCopyMiddleware(
  labelFields: readonly string[],
  freeTextFields: readonly string[],
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const body: unknown = req.body;
    if (body !== null && typeof body === 'object' && !Array.isArray(body)) {
      const cleaned: Record<string, unknown> = { ...(body as Record<string, unknown>) };
      for (const field of labelFields) {
        if (field in cleaned) cleaned[field] = cleanMatrixCopyText(cleaned[field]);
      }
      for (const field of freeTextFields) {
        const value = cleaned[field];
        if (typeof value === 'string') {
          cleaned[field] = value.replace(INVISIBLE_COPY_CHARS, '');
        }
      }
      req.body = cleaned;
    }
    next();
  };
}

export function parseBrandFilter(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;

  const values = Array.isArray(raw) ? raw : [raw];
  const distinct = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') {
      throw new AppError('Filtro brand inválido', 400);
    }
    const trimmed = value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim();
    if (trimmed) distinct.add(trimmed);
  }

  if (distinct.size === 0) return undefined;
  if (distinct.size > 1) {
    throw new AppError('Filtro brand repetido com valores diferentes', 400);
  }
  return [...distinct][0];
}
