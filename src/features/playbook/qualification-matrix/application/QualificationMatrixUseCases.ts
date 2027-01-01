import { BaseUseCases } from '../../../../shared/application/BaseUseCases.js';
import { cleanMatrixCopyText } from '../../brandFilter.js';
import {
  type QualificationMatrixItemInput,
  qualificationMatrixItemSchema,
} from '../../playbook.schema.js';
import type {
  QualificationMatrixItem,
  QualificationMatrixItemRepository,
} from '../domain/QualificationMatrixItem.js';

// Campos máquina/rótulo da escrita: cópia fullwidth/invisível casa a forma
// limpa antes do schema (FIX-PLAYBOOKS-32); texto livre segue como veio.
const COPY_FIELDS = ['brand', 'segment', 'persona', 'framework', 'questionCategory'] as const;

function cleanCopyFields<T extends Record<string, unknown>>(data: T): T {
  const cleaned: Record<string, unknown> = { ...data };
  for (const field of COPY_FIELDS) {
    if (field in cleaned) cleaned[field] = cleanMatrixCopyText(cleaned[field]) as never;
  }
  return cleaned as T;
}

export class QualificationMatrixUseCases extends BaseUseCases<
  QualificationMatrixItem,
  QualificationMatrixItemRepository
> {
  // biome-ignore lint/complexity/noUselessConstructor: expõe publicamente o construtor protected da base para a DI
  constructor(repository: QualificationMatrixItemRepository) {
    super(repository);
  }

  // Página fixa (1, 200) era um bug latente: organizações com mais de 200 perguntas cadastradas
  // numa marca perdiam os itens excedentes silenciosamente, mesmo o repositório já suportando
  // paginação real (`findAllWithFilters`) — achado do Piloto 017, corrigido propagando page/limit
  // até aqui em vez de fixá-los.
  // limit=200 preserva o default usado pelos chamadores legados que não passam `limit` (ex.:
  // usePlaybookMatrixData.ts, consumido pelo Chatbook) — só QualificationMatrixPage passa um
  // `limit` menor (paginação real de UI).
  async findItems(organizationId: string, brand?: string, page: number = 1, limit: number = 200) {
    return this.findAll(cleanMatrixCopyText(organizationId) as string, brand, page, limit);
  }

  async createItem(organizationId: string, data: QualificationMatrixItemInput) {
    const validated = qualificationMatrixItemSchema.parse(cleanCopyFields(data));
    return this.create(cleanMatrixCopyText(organizationId) as string, validated);
  }

  async updateItem(
    organizationId: string,
    id: string,
    data: Partial<QualificationMatrixItemInput>,
  ) {
    const validated = qualificationMatrixItemSchema.partial().parse(cleanCopyFields(data));
    return this.update(
      cleanMatrixCopyText(organizationId) as string,
      cleanMatrixCopyText(id) as string,
      validated,
    );
  }

  async deleteItem(organizationId: string, id: string) {
    return this.delete(
      cleanMatrixCopyText(organizationId) as string,
      cleanMatrixCopyText(id) as string,
    );
  }
}
