
import type { Repository } from '../../../shared/domain/Repository.js';

import type { Company } from '../../../shared/types/crm.js';
export type { Company };

export interface CompanyRepository extends Repository<Company> {
  findAllWithFilters(
    organizationId: string,
    query?: string,
    page?: number,
    limit?: number,
  ): Promise<{ data: Company[]; meta: unknown }>;
  findById(organizationId: string, id: string): Promise<Company | null>;
  create(organizationId: string, data: Partial<Company>): Promise<Company>;
  update(organizationId: string, id: string, data: Partial<Company>): Promise<Company>;
  delete(organizationId: string, id: string): Promise<Company>;
}
