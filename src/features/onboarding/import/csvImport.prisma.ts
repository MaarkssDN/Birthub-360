/**
 * Implementação Prisma da porta de importação CSV (Agente 28 — Milo).
 * Tenant sempre do ator autenticado; toda leitura/escrita filtra
 * organizationId. PII de contato é cifrada e indexada (índice cego) pela
 * extensão do Prisma — busca de duplicado usa emailIndex/phoneLast9Index,
 * nunca o campo cifrado.
 */
import { AuditService } from '../../../lib/audit/audit.service.js';
import { toDeterministicCnpj } from '../../../lib/cnpj.js';
import {
  contactEmailIndex,
  contactPhoneLast9Index,
  contactWhatsappLast9Index,
} from '../../../lib/crypto/piiIndex.js';
import { prisma } from '../../../lib/prisma.js';
import type { NormalizedCsvImportRow } from './csvImport.contract.js';
import type { CsvImportPort } from './csvImport.service.js';

export const CSV_IMPORT_AUDIT_ENTITY = 'CsvImportBatch';

interface BatchAuditState {
  target?: string;
  duplicatePolicy?: string;
  counts?: Record<string, number>;
  createdContactIds?: string[];
  createdLeadIds?: string[];
  createdCompanyIds?: string[];
}

function parseBatchState(details: string | null): BatchAuditState {
  if (!details) return {};
  try {
    const parsed = JSON.parse(details) as { afterState?: BatchAuditState };
    return parsed.afterState ?? {};
  } catch {
    return {};
  }
}

export const prismaCsvImportPort: CsvImportPort = {
  async findContactDuplicate(organizationId, row: NormalizedCsvImportRow) {
    const or: Array<Record<string, string>> = [];
    const emailIndex = contactEmailIndex(row.email);
    if (emailIndex) or.push({ emailIndex });
    const phoneLast9 = contactPhoneLast9Index(row.phone);
    if (phoneLast9) or.push({ phoneLast9Index: phoneLast9 });
    const whatsappLast9 = contactWhatsappLast9Index(row.whatsapp);
    if (whatsappLast9) or.push({ whatsappLast9Index: whatsappLast9 });
    if (or.length === 0) return null;

    return prisma.contact.findFirst({
      where: { organizationId, deletedAt: null, OR: or },
      select: { id: true, companyId: true },
      orderBy: { createdAt: 'asc' },
    });
  },

  async findOrCreateCompany(organizationId, row) {
    const cnpj = row.companyCnpj ? toDeterministicCnpj(row.companyCnpj) : null;
    if (cnpj) {
      const byCnpj = await prisma.company.findFirst({
        where: { organizationId, cnpj, deletedAt: null },
        select: { id: true },
      });
      if (byCnpj) return { id: byCnpj.id, created: false };
    }
    const byName = await prisma.company.findFirst({
      where: {
        organizationId,
        deletedAt: null,
        tradeName: { equals: row.companyName, mode: 'insensitive' },
      },
      select: { id: true, cnpj: true },
    });
    // Nome igual com CNPJ divergente é outra empresa — não vincular errado.
    if (byName && (!cnpj || !byName.cnpj || byName.cnpj === cnpj)) {
      return { id: byName.id, created: false };
    }

    const created = await prisma.company.create({
      data: {
        legalName: row.companyName,
        tradeName: row.companyName,
        cnpj,
        city: row.city,
        state: row.state,
        phones: [],
        emails: [],
        tags: [],
        organizationId,
      },
      select: { id: true },
    });
    return { id: created.id, created: true };
  },

  async createContact(organizationId, companyId, row) {
    return prisma.contact.create({
      data: {
        name: row.name,
        email: row.email,
        phone: row.phone,
        whatsapp: row.whatsapp,
        role: row.role,
        observations: row.observations,
        source: row.source ?? 'Importação CSV',
        companyId,
        organizationId,
      },
      select: { id: true },
    });
  },

  async updateContact(organizationId, contactId, row) {
    // Atualização conservadora: só preenche campos vindos na planilha,
    // nunca apaga dado existente com vazio.
    const data: Record<string, string> = { name: row.name };
    if (row.email) data.email = row.email;
    if (row.phone) data.phone = row.phone;
    if (row.whatsapp) data.whatsapp = row.whatsapp;
    if (row.role) data.role = row.role;
    if (row.observations) data.observations = row.observations;
    await prisma.contact.updateMany({
      where: { id: contactId, organizationId, deletedAt: null },
      data,
    });
  },

  async findLeadByContact(organizationId, contactId) {
    return prisma.lead.findFirst({
      where: { organizationId, contactId, deletedAt: null },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
  },

  async createLead(organizationId, companyId, contactId, ownerId, row) {
    return prisma.lead.create({
      data: {
        organizationId,
        companyId,
        contactId,
        owner: ownerId,
        source: row.source ?? 'Importação CSV',
        channel: 'csv-import',
        timeline: {
          create: { type: 'creation', description: 'Lead criado por importação CSV' },
        },
      },
      select: { id: true },
    });
  },

  async recordBatchAudit(input) {
    await AuditService.log({
      action: 'IMPORT',
      entity: CSV_IMPORT_AUDIT_ENTITY,
      entityId: input.batchId,
      actorId: input.actor.id,
      tenantId: input.actor.organizationId,
      afterState: {
        target: input.target,
        duplicatePolicy: input.duplicatePolicy,
        counts: input.counts,
        createdContactIds: input.createdContactIds,
        createdLeadIds: input.createdLeadIds,
        createdCompanyIds: input.createdCompanyIds,
      },
    });
  },

  async findBatchAudit(organizationId, batchId) {
    const log = await prisma.auditLog.findFirst({
      where: {
        tenantId: organizationId,
        entity: CSV_IMPORT_AUDIT_ENTITY,
        entityId: batchId,
        action: 'IMPORT',
      },
      orderBy: { timestamp: 'desc' },
    });
    if (!log) return null;
    const state = parseBatchState(log.details);
    const revert = await prisma.auditLog.findFirst({
      where: {
        tenantId: organizationId,
        entity: CSV_IMPORT_AUDIT_ENTITY,
        entityId: batchId,
        action: 'DELETE',
      },
      select: { id: true },
    });
    return {
      actorId: log.actorId,
      createdContactIds: state.createdContactIds ?? [],
      createdLeadIds: state.createdLeadIds ?? [],
      createdCompanyIds: state.createdCompanyIds ?? [],
      reverted: revert !== null,
    };
  },

  async listBatchAudits(organizationId, limit) {
    const logs = await prisma.auditLog.findMany({
      where: {
        tenantId: organizationId,
        entity: CSV_IMPORT_AUDIT_ENTITY,
        action: 'IMPORT',
        entityId: { not: null },
      },
      orderBy: { timestamp: 'desc' },
      take: Math.min(Math.max(limit, 1), 100),
    });
    const reverts = await prisma.auditLog.findMany({
      where: {
        tenantId: organizationId,
        entity: CSV_IMPORT_AUDIT_ENTITY,
        action: 'DELETE',
        entityId: { in: logs.map((l) => l.entityId ?? '') },
      },
      select: { entityId: true },
    });
    const revertedIds = new Set(reverts.map((r) => r.entityId));
    return logs.map((log) => {
      const state = parseBatchState(log.details);
      return {
        batchId: log.entityId ?? '',
        actorId: log.actorId,
        timestamp: log.timestamp,
        counts: state.counts ?? {},
        target: state.target ?? '',
        reverted: revertedIds.has(log.entityId),
      };
    });
  },

  async softDeleteCreated(input) {
    const now = new Date();
    // Sequencial de propósito: a checagem de empresa viva precisa enxergar
    // leads/contatos já soft-deletados.
    const leads = await (input.leadIds.length
      ? prisma.lead.updateMany({
          where: {
            id: { in: input.leadIds },
            organizationId: input.organizationId,
            deletedAt: null,
          },
          data: {
            deletedAt: now,
            deletedBy: input.actorId,
            deleteReason: 'Reversão de importação CSV',
          },
        })
      : Promise.resolve({ count: 0 }));
    const contacts = await (input.contactIds.length
      ? prisma.contact.updateMany({
          where: {
            id: { in: input.contactIds },
            organizationId: input.organizationId,
            deletedAt: null,
          },
          data: {
            deletedAt: now,
            deletedBy: input.actorId,
            deleteReason: 'Reversão de importação CSV',
          },
        })
      : Promise.resolve({ count: 0 }));
    const companies = await // Empresa só é revertida se nenhum contato/lead vivo restar nela —
    // reversão controlada: nunca apaga empresa que já tinha vida própria.
    (async () => {
      let count = 0;
      for (const companyId of input.companyIds) {
        const [liveContacts, liveLeads] = await Promise.all([
          prisma.contact.count({
            where: { companyId, organizationId: input.organizationId, deletedAt: null },
          }),
          prisma.lead.count({
            where: { companyId, organizationId: input.organizationId, deletedAt: null },
          }),
        ]);
        if (liveContacts === 0 && liveLeads === 0) {
          const result = await prisma.company.updateMany({
            where: { id: companyId, organizationId: input.organizationId, deletedAt: null },
            data: { deletedAt: now, deletedBy: input.actorId },
          });
          count += result.count;
        }
      }
      return { count };
    })();
    return { contacts: contacts.count, leads: leads.count, companies: companies.count };
  },

  async recordRevertAudit(input) {
    await AuditService.log({
      action: 'DELETE',
      entity: CSV_IMPORT_AUDIT_ENTITY,
      entityId: input.batchId,
      actorId: input.actor.id,
      tenantId: input.actor.organizationId,
      afterState: { reverted: true },
    });
  },
};
