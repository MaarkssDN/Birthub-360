import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type {
  SavedViewEntity,
  SavedViewFilters,
  SavedViewRepository,
} from '../domain/SavedView.js';
import { prismaSavedViewRepository } from '../infra/PrismaSavedViewRepository.js';

export type { SavedViewEntity, SavedViewFilters, SavedViewRepository };

const VALID_FUNNELS = new Set(['Lead', 'Negocio']);
const FILTER_KEYS = new Set(['owner', 'q']);

// Cópia de PDF/planilha/página traz largura total e zero-width/BOM/hífen
// suave: nenhum faz parte de nome, funil, filtro ou id real. NFKC dobra
// fullwidth/NBSP para ASCII e o invisível sai antes do trim — só-invisível
// vale como vazio e a variante casa a forma limpa gravada.
// FIX-LEADS-55: cópia de PDF/planilha/página traz fullwidth/zero-width —
// nome só-invisível passava como presente, funil em variante caía em 400 e
// tenant/usuário/filtro em variante gravavam/consultavam fantasma.
// FIX-LEADS-55 / FIX-CRM-RECEITA: cópia de PDF/planilha/página traz fullwidth/zero-width —
// nome/filtro só-invisível rejeita com 400, funil em variante normaliza para Lead/Negocio
// e tenant/usuário/filtro em variante gravam/consultam na forma limpa.
function cleanCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const VALID_FUNNELS = new Map([
  ['lead', 'Lead'],
  ['negocio', 'Negocio'],
]);
function cleanFunnel(value: unknown): string | null {
  return VALID_FUNNELS.get(cleanCopyText(value).toLowerCase()) ?? null;
}
function cleanFilters(filters: unknown): SavedViewFilters {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return {};
  const raw = filters as Record<string, unknown>;
  const owner = cleanCopyText(raw.owner);
  const q = cleanCopyText(raw.q);
  return {
    ...(owner ? { owner } : {}),
    ...(q ? { q } : {}),
  };
}
function normalizeView(view: SavedViewEntity): SavedViewEntity {
  return {
    ...view,
    id: cleanCopyText(view.id) || view.id,
    organizationId: cleanCopyText(view.organizationId),
    userId: cleanCopyText(view.userId),
    name: cleanCopyText(view.name),
    funnel: cleanFunnel(view.funnel) ?? cleanCopyText(view.funnel),
    filters: cleanFilters(view.filters),
  };
}
/**
 * FIX-PIPELINES-61: o painel já normaliza a variante de cópia (frente 52),
 * mas o backend seguia cru — chamador direto/importação/IA com funil em
 * largura total levava 400, nome só-invisível passava no `trim()` e gravava
 * view fantasma, filtro dono/busca em variante nunca casava o board e
 * sessão/id em variante consultava tenant fantasma (lista vazia/404).
 * NFKC dobra fullwidth/NBSP e zero-width/BOM/hífen suave saem; só-invisível
 * vale como ausente.
 */
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .trim()
    : '';
}
const FILTER_KEYS = new Set(['owner', 'q']);


function requireId(value: string, field: string): string {
  const normalized = cleanCopyText(value);
  if (!normalized) throw new AppError(`${field} é obrigatório.`, 400);
  return normalized;
}

function validateFilters(filters: SavedViewFilters | undefined): SavedViewFilters {
  if (filters === undefined) return {};
  // Filtro malformado não vira {} em silêncio: a view salva filtraria
  // diferente do que o usuário pediu, sem nenhum sinal.
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
    throw new AppError('Filtros da view devem ser um objeto.', 400);
  }
  const unknown = Object.keys(filters).filter((k) => !FILTER_KEYS.has(k));
  if (unknown.length > 0) {
    throw new AppError(`Filtro(s) desconhecido(s): ${unknown.join(', ')}.`, 400);
  }
  const validated: SavedViewFilters = {};
  for (const key of ['owner', 'q'] as const) {
    const value = filters[key];
    if (value === undefined) continue;
    const cleaned = cleanCopyText(value);
    if (!cleaned) {
      throw new AppError(`Filtro "${key}" deve ser uma string não vazia.`, 400);
    }
    validated[key] = cleaned;
  }
  return validated;
function cleanFilters(filters: SavedViewFilters | undefined): SavedViewFilters {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return {};
  const owner = cleanCopyText(filters.owner);
  const q = cleanCopyText(filters.q);
  return { ...(owner ? { owner } : {}), ...(q ? { q } : {}) };
}

function cleanFiltersRead(filters: unknown): SavedViewFilters {
  const raw = filters as Record<string, unknown>;
  const owner = cleanCopyText(raw.owner);
  const q = cleanCopyText(raw.q);
  return {
    ...(owner ? { owner } : {}),
    ...(q ? { q } : {}),
  };
}

function normalizeView(view: SavedViewEntity): SavedViewEntity {
  return {
    ...view,
    id: cleanCopyText(view.id) || view.id,
    organizationId: cleanCopyText(view.organizationId),
    userId: cleanCopyText(view.userId),
    name: cleanCopyText(view.name),
    funnel: cleanFunnel(view.funnel) ?? cleanCopyText(view.funnel),
    filters: cleanFiltersRead(view.filters),
  };
}

export class SavedViewService {
  constructor(private readonly repository: SavedViewRepository = prismaSavedViewRepository) {}

  async listSavedViews(organizationId: string, userId: string): Promise<SavedViewEntity[]> {
    const org = requireId(organizationId, 'organizationId');
    const user = requireId(userId, 'userId');
    const views = await this.repository.listByUser(org, user);
    if (views.some((v) => v.organizationId !== org || v.userId !== user)) {
      throw new AppError('Repositório retornou view de outro tenant/usuário.', 500);
    }
    return views;
    const org = cleanCopyText(organizationId);
    const user = cleanCopyText(userId);
    if (!org || !user) return [];
    const seen = new Set<string>();
    return views.map(normalizeView).filter((view) => {
    const normalized = views.map(normalizeView);
    if (normalized.some((v) => v.organizationId !== org || v.userId !== user)) {
    return normalized.filter((view) => {
      if (seen.has(view.id)) return false;
      seen.add(view.id);
      return true;
    });
    return this.repository.listByUser(cleanCopyText(organizationId), cleanCopyText(userId));
  }

  async createSavedView(
    organizationId: string,
    userId: string,
    input: { name?: string; funnel?: string; filters?: SavedViewFilters },
  ): Promise<SavedViewEntity> {
    const org = cleanCopyText(organizationId);
    const user = cleanCopyText(userId);
    if (!org || !user) {
      throw new AppError('Tenant/usuário inválido.', 400);
    }
    // Corpo JSON não é tipado em runtime: `{"name": {}}` chegava a `.trim()` e virava 500.
    const org = requireId(organizationId, 'organizationId');
    const user = requireId(userId, 'userId');
    const name = cleanCopyText(input.name);
    if (!name) {
      throw new AppError('Nome da view é obrigatório.', 400);
    }
    if (name.length > 200) {
      throw new AppError('Nome da view deve ter no máximo 200 caracteres.', 400);
    }
    const funnel = cleanCopyText(input.funnel);
    if (!VALID_FUNNELS.has(funnel)) {
    const funnel = cleanFunnel(input.funnel);
    if (!funnel) {
      throw new AppError('Funil inválido — use "Lead" ou "Negocio".', 400);
    }

    const created = await this.repository.create({
      organizationId: org,
      userId: user,
      name,
      funnel,
      filters: validateFilters(input.filters),
    });
    if (created.organizationId !== org || created.userId !== user) {
      throw new AppError('Repositório retornou view de outro tenant/usuário.', 500);
    }
    return created;
    const normalized = normalizeView(created);
    if (normalized.organizationId !== org || normalized.userId !== user) {
    return normalized;
  }

  async deleteSavedView(organizationId: string, userId: string, id: string): Promise<void> {
    const org = requireId(organizationId, 'organizationId');
    const user = requireId(userId, 'userId');
    const viewId = requireId(id, 'id');
    const count = await this.repository.deleteById(org, user, viewId);
    const funnel = cleanCopyText(input.funnel);
    if (!VALID_FUNNELS.has(funnel)) {
    return this.repository.create({
      organizationId: cleanCopyText(organizationId),
      userId: cleanCopyText(userId),
      filters: cleanFilters(input.filters),
    return normalizeView(created);
    const org = cleanCopyText(organizationId);
    const user = cleanCopyText(userId);
    const viewId = cleanCopyText(id);
    if (!org || !user || !viewId) {
      throw new AppError('View não encontrada.', 404);
    const count = await this.repository.deleteById(
      cleanCopyText(organizationId),
      cleanCopyText(userId),
      cleanCopyText(id),
    );
    if (count === 0) {
      throw new AppError('View não encontrada.', 404);
    }
    if (count !== 1) {
      throw new AppError('Exclusão de view retornou contagem inconsistente.', 500);
    }
  }
}

export const savedViewService = new SavedViewService();

export function listSavedViews(organizationId: string, userId: string) {
  return savedViewService.listSavedViews(organizationId, userId);
}

export function createSavedView(
  organizationId: string,
  userId: string,
  input: { name?: string; funnel?: string; filters?: SavedViewFilters },
) {
  return savedViewService.createSavedView(organizationId, userId, input);
}

export async function deleteSavedView(organizationId: string, userId: string, id: string) {
  return savedViewService.deleteSavedView(organizationId, userId, id);
}
