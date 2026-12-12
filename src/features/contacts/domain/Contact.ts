import type { Repository } from '../../../shared/domain/Repository.js';

import type { Contact } from '../../../shared/types/crm.js';
export type { Contact };

/** Campos ordenáveis da listagem de contatos (allowlist fechada — Blueprint 45 Onda 0B). */
export type ContactSortField = 'name' | 'seniority' | 'createdAt';

export interface ContactSort {
  field: ContactSortField;
  direction: 'asc' | 'desc';
}

export interface ContactRepository extends Repository<Contact> {
  findAllWithFilters(
    organizationId: string,
    query?: string,
    page?: number,
    limit?: number,
    sort?: ContactSort,
  ): Promise<{ data: Contact[]; meta: unknown }>;
}
