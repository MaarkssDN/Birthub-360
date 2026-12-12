// Label acentuado ('Em análise'), não a chave crua do enum Prisma ('Em_analise') — o domínio e a
// API trabalham sempre com o label; só PrismaCompanyRepository (fronteira com o banco) conhece a
// chave do Prisma, via toPrismaCompanyStatus/fromPrismaCompanyStatus (src/lib/enumMap.ts). Ver
// achado da auditoria (PR #328): os dois tipos já divergiam aqui, mascarado por `as unknown as`
// nos dois lados — este import é a correção real, não outro cast.
import type { CompanyStatus } from '../../../lib/zod.js';
import type { Repository } from '../../../shared/domain/Repository.js';

import type { Company } from '../../../shared/types/crm.js';
export type { Company };

/** Campos ordenáveis da listagem de empresas (allowlist fechada — Blueprint 45, expansão DataTable). */
export type CompanySortField = 'tradeName' | 'segment' | 'city' | 'status' | 'createdAt';

export interface CompanySort {
  field: CompanySortField;
  direction: 'asc' | 'desc';
}

export interface CompanyRepository extends Repository<Company> {
  findAllWithFilters(
    organizationId: string,
    query?: string,
    page?: number,
    limit?: number,
    sort?: CompanySort,
  ): Promise<{ data: Company[]; meta: unknown }>;
  findById(organizationId: string, id: string): Promise<Company | null>;
  create(organizationId: string, data: Partial<Company>): Promise<Company>;
  update(organizationId: string, id: string, data: Partial<Company>): Promise<Company>;
  delete(organizationId: string, id: string): Promise<Company>;
}
