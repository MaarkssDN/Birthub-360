import type { Prisma } from '@prisma/client';
import { env } from '../../../config/env.js';
import { toDeterministicCnpj } from '../../../lib/cnpj.js';
import { fromPrismaCompanyStatus, toPrismaCompanyStatus } from '../../../lib/enumMap.js';
import { prisma } from '../../../lib/prisma.js';
import { searchCompaniesPage } from '../../../lib/search/index.js';
import {
  COMPANY_STATUS,
  type CompanyStatus,
  cleanCopyIdentifier,
  cleanCopyRecord,
} from '../../../lib/zod.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { Company, CompanyRepository } from '../domain/Company.js';

// O Prisma Client devolve a CHAVE do enum (ex.: "Em_analise"), nao o valor mapeado via @map no
// schema (ex.: "Em análise") — e so aceita a mesma chave em escritas. Ja era tratado para Company
// aninhada em Lead (PrismaLeadRepository.ts:serializeLead) via toPrismaCompanyStatus/
// fromPrismaCompanyStatus, mas nunca aqui, no CRUD direto de Company usado pela tela Empresas.
// Sem isto: POST/PUT com status "Em análise" falha (chave de enum invalida) e GET devolve
// "Em_analise" cru, que a UI (CompanyList/CompanyForm) nunca reconhece.
//
// O retorno de `prisma.company.*` tem `status` tipado pelo Prisma Client como a chave do enum —
// diferente do domínio `Company['status']` (label acentuado, ver domain/Company.ts). Esta função
// já resolve essa única divergência de tipo; o `as Company` nos call sites abaixo cobre só os
// campos extra de relação (`contacts`/`leads` do `include`) que o Prisma devolve e a interface
// `Company` não declara — não mais o enum (por isso `as Company` direto, não `as unknown as`).
function serializeCompanyStatus<T extends { status: string }>(
  company: T,
): Omit<T, 'status'> & { status: CompanyStatus } {
  return { ...company, status: fromPrismaCompanyStatus(company.status) };
}

function isCnpjUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; meta?: { target?: string[] | string } };
  return err.code === 'P2002' && !!err.meta?.target?.includes('cnpj');
}

/**
 * FIX-LEADS-50: a fronteira do adaptador Prisma seguia crua para chamador
 * direto (IA/interno/importação, sem passar pelo companySchema) — tenant/id,
 * nomes/segmento/canais/status e busca em largura total ou com zero-width
 * consultavam/gravavam fantasma, CNPJ fullwidth perdia os dígitos no \D e
 * só-invisível passava como presente. Variante casa a forma limpa;
 * tenant/id/nome/status só-invisível ou inválido é 400 sem consultar/gravar;
 * campo opcional só-invisível vira null.
 */
function cleanOrganizationId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('organizationId deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

function cleanCompanyId(value: unknown): string {
  if (typeof value !== 'string' || cleanCopyIdentifier(value) === '') {
    throw new AppError('id da empresa deve ser um identificador válido.', 400);
  }
  return cleanCopyIdentifier(value);
}

function cleanOptionalText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return value;
  const cleaned = typeof value === 'string' ? cleanCopyIdentifier(value) : '';
  return cleaned === '' ? null : cleaned;
}

function cleanStringList(value: unknown, lowerCase = false): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .map((item) => (typeof item === 'string' ? cleanCopyIdentifier(item) : ''))
    .map((item) => (lowerCase ? item.toLowerCase() : item))
    .filter((item) => item !== '');
  return [...new Set(items)];
}

function cleanCompanyWriteData<T extends Record<string, unknown>>(data: T): T {
  const cleaned: Record<string, unknown> = { ...data };
  for (const field of ['legalName', 'tradeName']) {
    if (field in cleaned && cleaned[field] !== undefined) {
      const name = typeof cleaned[field] === 'string' ? cleanCopyIdentifier(cleaned[field]) : '';
      if (name === '') {
        throw new AppError(
          field === 'legalName' ? 'Razão Social é obrigatória' : 'Nome Fantasia é obrigatório',
          400,
        );
      }
      cleaned[field] = name;
    }
  }
  for (const field of [
    'stateRegistration',
    'segment',
    'cnae',
    'size',
    'website',
    'linkedin',
    'instagram',
    'twitter',
    'facebook',
    'address',
    'city',
    'state',
    'zipCode',
    'situacaoCadastral',
    'naturezaJuridica',
    'enrichmentSource',
  ]) {
    if (field in cleaned) cleaned[field] = cleanOptionalText(cleaned[field]);
  }
  for (const field of ['phones', 'tags']) {
    if (field in cleaned && cleaned[field] !== undefined) {
      cleaned[field] = cleanStringList(cleaned[field]);
    }
  }
  if ('emails' in cleaned && cleaned.emails !== undefined) {
    cleaned.emails = cleanStringList(cleaned.emails, true);
  }
  if ('status' in cleaned && cleaned.status !== undefined) {
    const status = typeof cleaned.status === 'string' ? cleanCopyIdentifier(cleaned.status) : '';
    if (!(COMPANY_STATUS as readonly string[]).includes(status)) {
      throw new AppError('status deve ser um status de empresa válido.', 400);
    }
    cleaned.status = status;
  }
  if ('observations' in cleaned && typeof cleaned.observations === 'string') {
    // Texto livre: grafia preservada, só o invisível sai.
    const observations = cleaned.observations.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim();
    cleaned.observations = observations === '' ? null : observations;
  }
  if (
    'customFields' in cleaned &&
    cleaned.customFields &&
    typeof cleaned.customFields === 'object' &&
    !Array.isArray(cleaned.customFields)
  ) {
    cleaned.customFields = cleanCopyRecord(cleaned.customFields as Record<string, unknown>);
  }
  return cleaned as T;
}

function cleanCnpjInput(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = cleanCopyIdentifier(value);
  return cleaned === '' ? null : toDeterministicCnpj(cleaned);
}

export class PrismaCompanyRepository implements CompanyRepository {
  async findAllWithFilters(
    organizationId: string,
    query?: string,
    page: number = 1,
    limit: number = 50,
  ): Promise<{ data: Company[]; meta: unknown }> {
    organizationId = cleanOrganizationId(organizationId);
    const where: Prisma.CompanyWhereInput = { organizationId };
    const skip = (page - 1) * limit;

    // FIX-LEADS-21: busca com bordas ("  Acme  ") ia crua ao contains/hasSome
    // e não casava o dado gravado sem bordas; só-espaços filtrava por espaços
    // em vez de listar tudo. E-mails da empresa são gravados minúsculos
    // (FIX-LEADS-16), então a busca exata também normaliza a caixa.
    // FIX-LEADS-50: busca fullwidth/invisível também casa a forma limpa
    // (inclusive dígitos de CNPJ); só-invisível vale como busca vazia.
    const search = typeof query === 'string' ? cleanCopyIdentifier(query) : undefined;
    if (search) {
      // Com ENABLE_SEARCH=true, prioriza o Meilisearch (tolerante a erros de digitação e
      // ranqueado por relevância) sobre o ILIKE simples do Postgres. `null` significa que o
      // Meilisearch está indisponível/falhou — cai de volta para o filtro OR abaixo. Um array
      // vazio é uma resposta legítima do Meilisearch (busca funcionou, sem resultados) e deve
      // ser respeitado, não sobrescrito pelo fallback.
      const meiliPage = env.ENABLE_SEARCH
        ? await searchCompaniesPage(organizationId, search, limit, skip)
        : null;
      if (meiliPage !== null) {
        if (meiliPage.ids.length === 0) {
          return {
            data: [],
            meta: {
              total: meiliPage.total,
              page,
              limit,
              totalPages: Math.ceil(meiliPage.total / limit),
            },
          };
        }

        where.id = { in: meiliPage.ids };
        // MEL-16 (DEM-20261113-003): a listagem NÃO inclui contacts/leads — o include to-many
        // baixava TODAS as relations de cada empresa da página (over-fetch quadrático ao
        // volume de contatos/leads por conta) e nenhum consumidor da lista usa esses campos
        // (CompanyList/CommandPalette/ProspeccaoInteligenteHub leem só colunas da empresa;
        // contacts só é usado pelo detalhe, que passa por findById abaixo, que mantém o
        // include). Tipo `Company` declara contacts?/leads? como opcionais.
        const rows = await prisma.company.findMany({
          where,
          take: limit,
        });
        const orderIndex = new Map(meiliPage.ids.map((id, idx) => [id, idx]));
        const sortedRows = [...rows].sort(
          (a, b) => (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0),
        );

        return {
          data: sortedRows.map((c) => serializeCompanyStatus(c)) as Company[],
          meta: {
            total: meiliPage.total,
            page,
            limit,
            totalPages: Math.ceil(meiliPage.total / limit),
          },
        };
      }

      // Company.cnpj é gravado normalizado (só dígitos, ver src/lib/cnpj.ts) — comparar contra
      // `query` cru faria uma busca por "12.345.678/0001-99" nunca bater com o dado salvo.
      // Extrai os dígitos da busca e só adiciona a condição de cnpj quando sobrar algum (uma
      // busca sem nenhum dígito, ex. "Acme", não deve virar `contains: ''`, que bateria com
      // toda empresa independente de ter CNPJ).
      const cnpjDigits = search.replace(/\D/g, '');
      where.OR = [
        { tradeName: { contains: search, mode: 'insensitive' } },
        { legalName: { contains: search, mode: 'insensitive' } },
        ...(cnpjDigits ? [{ cnpj: { contains: cnpjDigits } }] : []),
        { emails: { hasSome: [...new Set([search, search.toLowerCase()])] } },
        { phones: { hasSome: [search] } },
        { website: { contains: search, mode: 'insensitive' } },
      ];
    }

    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    const [data, total] = await prisma.$transaction([
      // MEL-16 (DEM-20261113-003): sem `include: { contacts, leads }` — ver comentário no branch
      // Meilisearch acima. findById mantém o include para a tela de detalhe.
      prisma.company.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      prisma.company.count({ where }),
    ]);

    return {
      data: data.map((c) => serializeCompanyStatus(c)) as Company[],
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findById(organizationId: string, id: string): Promise<Company | null> {
    const company = await prisma.company.findFirst({
      where: { id: cleanCompanyId(id), organizationId: cleanOrganizationId(organizationId) },
      include: { contacts: true, leads: true },
    });
    return company ? (serializeCompanyStatus(company) as Company) : null;
  }

  async create(organizationId: string, data: Partial<Company>): Promise<Company> {
    organizationId = cleanOrganizationId(organizationId);
    data = cleanCompanyWriteData(data as Record<string, unknown>) as Partial<Company>;
    const normalizedCnpj = data.cnpj ? cleanCnpjInput(data.cnpj) : null;
    const finalData = { ...data, cnpj: normalizedCnpj };

    try {
      const created = await prisma.company.create({
        data: {
          ...finalData,
          // FIX-LEADS-TENANT-2: id/soft-delete nunca vêm do payload.
          id: undefined,
          deletedAt: undefined,
          deletedBy: undefined,
          deleteReason: undefined,
          organizationId,
          ...(finalData.status
            ? { status: toPrismaCompanyStatus(finalData.status as CompanyStatus) }
            : {}),
        } as Prisma.CompanyUncheckedCreateInput,
      });
      return serializeCompanyStatus(created) as Company;
    } catch (error: unknown) {
      const err = error as { code?: string; meta?: { target?: string[] | string } };
      if (err.code === 'P2002' && err.meta?.target?.includes('cnpj')) {
      // FIX-COMPANY-CNPJ: conflito de CNPJ é 409, não erro genérico (500).
      if (isCnpjUniqueViolation(error)) {
        throw new AppError('Já existe uma empresa com este CNPJ nesta organização.', 409);
      }
      throw error;
    }
  }

  async update(organizationId: string, id: string, data: Partial<Company>): Promise<Company> {
    organizationId = cleanOrganizationId(organizationId);
    id = cleanCompanyId(id);
    data = cleanCompanyWriteData(data as Record<string, unknown>) as Partial<Company>;
    const existing = await prisma.company.findFirst({ where: { id, organizationId } });
    if (!existing) throw new AppError('Company not found', 404);

    const normalizedCnpj =
      data.cnpj !== undefined ? (data.cnpj ? cleanCnpjInput(data.cnpj) : null) : undefined;
    const finalData = {
      ...data,
      ...(normalizedCnpj !== undefined ? { cnpj: normalizedCnpj } : {}),
    };

    // organizationId também no `where` do update em si (mesmo padrão de PrismaLeadRepository)
    // — não corrige uma falha explorável hoje (o pré-check acima + RLS real já bloqueiam um
    // tenant errado), mas deixa a query de escrita autocontida em vez de depender só do
    // pré-check + RLS como únicas camadas.
    try {
      const updated = await prisma.company.update({
        where: { id, organizationId },
        data: {
          ...finalData,
          // FIX-LEADS-TENANT-2: payload não transfere a empresa de tenant nem força
          // id/soft-delete (mass assignment no nível do repositório).
          id: undefined,
          organizationId: undefined,
          deletedAt: undefined,
          deletedBy: undefined,
          deleteReason: undefined,
          ...(finalData.status
            ? { status: toPrismaCompanyStatus(finalData.status as CompanyStatus) }
            : {}),
        } as Prisma.CompanyUpdateInput,
      });
      return serializeCompanyStatus(updated) as Company;
    } catch (error: unknown) {
      // FIX-COMPANY-CNPJ: update para CNPJ já usado vazava P2002 cru (500);
      // mesmo tratamento do create.
      if (isCnpjUniqueViolation(error)) {
        throw new AppError('Já existe uma empresa com este CNPJ nesta organização.', 409);
      }
      throw error;
    }
  }

  async delete(organizationId: string, id: string): Promise<Company> {
    organizationId = cleanOrganizationId(organizationId);
    id = cleanCompanyId(id);
    const existing = await prisma.company.findFirst({ where: { id, organizationId } });
    if (!existing) throw new AppError('Company not found', 404);
    // DEBT-0019 (auditoria 2026-11-18, CRM-05) — RESOLVIDO POR INFRAESTRUTURA, não por código
    // aqui: `prisma` é o client estendido de src/lib/prisma.ts, cujo `$allOperations` intercepta
    // `delete`/`deleteMany` de models auditáveis (Company está em AUDITABLE_MODELS) e converte
    // em SOFT DELETE real — grava `deletedAt`/`deletedBy`/`deleteReason`, registra AuditLog e faz
    // cascade soft delete de `contacts` e `leads` (este inclui deals: Lead.funnel='Negocio').
    // Leituras já filtram `deletedAt: null` automaticamente (applySoftDeleteReadFilter). Ou
    // seja: NÃO é hard delete — não alterar para `update({deletedAt})` manual (perderia a
    // semântica de auditoria de "delete") nem remover o pré-check de tenant acima.
    const deleted = await prisma.company.delete({ where: { id, organizationId } });
    return serializeCompanyStatus(deleted) as Company;
  }
}
