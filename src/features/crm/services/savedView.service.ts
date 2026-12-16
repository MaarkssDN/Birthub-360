import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type {
  SavedViewEntity,
  SavedViewFilters,
  SavedViewRepository,
} from '../domain/SavedView.js';
import { prismaSavedViewRepository } from '../infra/PrismaSavedViewRepository.js';

export type { SavedViewFilters, SavedViewEntity, SavedViewRepository };

const VALID_FUNNELS = new Set(['Lead', 'Negocio']);
const FILTER_KEYS = new Set(['owner', 'q']);

function requireId(value: string, field: string): string {
  const normalized = typeof value === 'string' ? value.trim() : '';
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
    if (typeof value !== 'string' || !value.trim()) {
      throw new AppError(`Filtro "${key}" deve ser uma string não vazia.`, 400);
    }
    validated[key] = value.trim();
  }
  return validated;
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
  }

  async createSavedView(
    organizationId: string,
    userId: string,
    input: { name?: string; funnel?: string; filters?: SavedViewFilters },
  ): Promise<SavedViewEntity> {
    // Corpo JSON não é tipado em runtime: `{"name": {}}` chegava a `.trim()` e virava 500.
    const org = requireId(organizationId, 'organizationId');
    const user = requireId(userId, 'userId');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name) {
      throw new AppError('Nome da view é obrigatório.', 400);
    }
    if (name.length > 200) {
      throw new AppError('Nome da view deve ter no máximo 200 caracteres.', 400);
    }
    if (typeof input.funnel !== 'string' || !VALID_FUNNELS.has(input.funnel)) {
      throw new AppError('Funil inválido — use "Lead" ou "Negocio".', 400);
    }

    const created = await this.repository.create({
      organizationId: org,
      userId: user,
      name,
      funnel: input.funnel,
      filters: validateFilters(input.filters),
    });
    if (created.organizationId !== org || created.userId !== user) {
      throw new AppError('Repositório retornou view de outro tenant/usuário.', 500);
    }
    return created;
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
