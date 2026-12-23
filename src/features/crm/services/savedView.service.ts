import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type {
  SavedViewEntity,
  SavedViewFilters,
  SavedViewRepository,
} from '../domain/SavedView.js';
import { prismaSavedViewRepository } from '../infra/PrismaSavedViewRepository.js';

export type { SavedViewEntity, SavedViewFilters, SavedViewRepository };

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
const FILTER_KEYS = new Set(['owner', 'q']);

function cleanFunnel(value: unknown): string | null {
  return VALID_FUNNELS.get(cleanCopyText(value).toLowerCase()) ?? null;
}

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
}

function cleanFiltersRead(filters: unknown): SavedViewFilters {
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
    filters: cleanFiltersRead(view.filters),
  };
}

export class SavedViewService {
  constructor(private readonly repository: SavedViewRepository = prismaSavedViewRepository) {}

  async listSavedViews(organizationId: string, userId: string): Promise<SavedViewEntity[]> {
    const org = requireId(organizationId, 'organizationId');
    const user = requireId(userId, 'userId');
    const views = await this.repository.listByUser(org, user);
    const normalized = views.map(normalizeView);
    if (normalized.some((v) => v.organizationId !== org || v.userId !== user)) {
      throw new AppError('Repositório retornou view de outro tenant/usuário.', 500);
    }
    const seen = new Set<string>();
    return normalized.filter((view) => {
      if (seen.has(view.id)) return false;
      seen.add(view.id);
      return true;
    });
  }

  async createSavedView(
    organizationId: string,
    userId: string,
    input: { name?: string; funnel?: string; filters?: SavedViewFilters },
  ): Promise<SavedViewEntity> {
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
    const normalized = normalizeView(created);
    if (normalized.organizationId !== org || normalized.userId !== user) {
      throw new AppError('Repositório retornou view de outro tenant/usuário.', 500);
    }
    return normalized;
  }

  async deleteSavedView(organizationId: string, userId: string, id: string): Promise<void> {
    const org = requireId(organizationId, 'organizationId');
    const user = requireId(userId, 'userId');
    const viewId = requireId(id, 'id');
    const count = await this.repository.deleteById(org, user, viewId);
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
