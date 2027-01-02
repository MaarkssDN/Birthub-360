/**
 * Serviço da importação CSV nativa — etapa 1 (Lead + Contato reutilizável).
 * Agente 28 (Milo). Regras, prévia e erros ficam no Birthub (decisão Marcelo
 * 2026-12-11); nenhuma biblioteca de importação é adotada.
 *
 * Permissões (decisão Marcelo 2026-12-12) aplicadas aqui, não só na rota:
 * - ADMIN: completo na organização (cria e atualiza duplicados).
 * - GESTOR: idem no escopo administrado — o modelo atual não tem vínculo
 *   gestor→equipe, então o escopo efetivo é a organização (ressalva
 *   registrada em handoff; não inventar hierarquia).
 * - SDR: limitado autorizado — só cria, dono = ele mesmo, duplicado nunca
 *   atualiza registro existente (política `update` é rebaixada p/ `ignore`).
 * - CLOSER: permissão específica de importação no mesmo escopo limitado do
 *   SDR (o RBAC canônico é por papel, sem permissões granulares — ver
 *   src/lib/auth/authorization.ts; não criar um terceiro sistema).
 * - VISUALIZADOR: sem importação; só relatórios/histórico (rota GET).
 *
 * Histórico/reversão sem migration nova (schema é do Agente 11/12): o lote é
 * registrado em AuditLog (entity `CsvImportBatch`, entityId = batchId) com
 * contagens e IDs criados (sem PII). Reprocessar o mesmo arquivo é seguro
 * pela deduplicação; reverter soft-deleta só o que o lote criou.
 */
import {
  type CsvDuplicatePolicy,
  type CsvImportRowError,
  type CsvImportRowInput,
  type CsvImportTarget,
  type NormalizedCsvImportRow,
  previewCsvImportRows,
} from './csvImport.contract.js';

export interface CsvImportActor {
  id: string;
  role: string;
  organizationId: string;
}

export type CsvImportRowStatus =
  | 'created'
  | 'updated'
  | 'ignored_duplicate'
  | 'manual_review'
  | 'error';

export interface CsvImportRowResult {
  rowNumber: number;
  status: CsvImportRowStatus;
  contactId?: string;
  leadId?: string;
  companyId?: string;
  message?: string;
}

export interface CsvImportBatchResult {
  batchId: string;
  target: CsvImportTarget;
  duplicatePolicy: CsvDuplicatePolicy;
  totalRows: number;
  created: number;
  updated: number;
  ignoredDuplicates: number;
  manualReview: number;
  errors: CsvImportRowError[];
  results: CsvImportRowResult[];
}

/** Porta de persistência — implementação Prisma em csvImport.prisma.ts. */
export interface CsvImportPort {
  findContactDuplicate(
    organizationId: string,
    row: NormalizedCsvImportRow,
  ): Promise<{ id: string; companyId: string } | null>;
  findOrCreateCompany(
    organizationId: string,
    row: NormalizedCsvImportRow,
  ): Promise<{ id: string; created: boolean }>;
  createContact(
    organizationId: string,
    companyId: string,
    row: NormalizedCsvImportRow,
  ): Promise<{ id: string }>;
  updateContact(
    organizationId: string,
    contactId: string,
    row: NormalizedCsvImportRow,
  ): Promise<void>;
  findLeadByContact(organizationId: string, contactId: string): Promise<{ id: string } | null>;
  createLead(
    organizationId: string,
    companyId: string,
    contactId: string,
    ownerId: string,
    row: NormalizedCsvImportRow,
  ): Promise<{ id: string }>;
  recordBatchAudit(input: {
    batchId: string;
    actor: CsvImportActor;
    target: CsvImportTarget;
    duplicatePolicy: CsvDuplicatePolicy;
    counts: Record<string, number>;
    createdContactIds: string[];
    createdLeadIds: string[];
    createdCompanyIds: string[];
  }): Promise<void>;
  findBatchAudit(
    organizationId: string,
    batchId: string,
  ): Promise<{
    actorId: string | null;
    createdContactIds: string[];
    createdLeadIds: string[];
    createdCompanyIds: string[];
    reverted: boolean;
  } | null>;
  listBatchAudits(
    organizationId: string,
    limit: number,
  ): Promise<
    Array<{
      batchId: string;
      actorId: string | null;
      timestamp: Date;
      counts: Record<string, number>;
      target: string;
      reverted: boolean;
    }>
  >;
  softDeleteCreated(input: {
    organizationId: string;
    actorId: string;
    contactIds: string[];
    leadIds: string[];
    companyIds: string[];
  }): Promise<{ contacts: number; leads: number; companies: number }>;
  recordRevertAudit(input: { batchId: string; actor: CsvImportActor }): Promise<void>;
}

export const CSV_IMPORT_WRITE_ROLES = ['ADMIN', 'GESTOR', 'CLOSER', 'SDR'] as const;
export const CSV_IMPORT_REPORT_ROLES = [
  'ADMIN',
  'GESTOR',
  'CLOSER',
  'SDR',
  'VISUALIZADOR',
] as const;

export function canImportCsv(role: string): boolean {
  return (CSV_IMPORT_WRITE_ROLES as readonly string[]).includes(role);
}

export function canViewCsvImportReports(role: string): boolean {
  return (CSV_IMPORT_REPORT_ROLES as readonly string[]).includes(role);
}

/** ADMIN/GESTOR atualizam duplicados; SDR/CLOSER são create-only. */
export function effectiveDuplicatePolicy(
  role: string,
  requested: CsvDuplicatePolicy,
): CsvDuplicatePolicy {
  if (requested === 'update' && role !== 'ADMIN' && role !== 'GESTOR') return 'ignore';
  return requested;
}

export async function importCsvBatch(
  port: CsvImportPort,
  actor: CsvImportActor,
  input: {
    batchId: string;
    target: CsvImportTarget;
    duplicatePolicy: CsvDuplicatePolicy;
    rows: CsvImportRowInput[];
  },
): Promise<CsvImportBatchResult> {
  const policy = effectiveDuplicatePolicy(actor.role, input.duplicatePolicy);
  const preview = previewCsvImportRows(input.rows);
  const results: CsvImportRowResult[] = [];
  const createdContactIds: string[] = [];
  const createdLeadIds: string[] = [];
  const createdCompanyIds: string[] = [];
  const seenInBatch = new Set<string>();
  let created = 0;
  let updated = 0;
  let ignoredDuplicates = 0;
  let manualReview = 0;

  for (const row of preview.validRows) {
    // Duplicado dentro do próprio lote: nunca cria duas vezes.
    if (seenInBatch.has(row.dedupKey)) {
      if (policy === 'manual_review') {
        manualReview++;
        results.push({
          rowNumber: row.rowNumber,
          status: 'manual_review',
          message: 'Duplicado dentro do lote — aguardando revisão manual.',
        });
      } else {
        ignoredDuplicates++;
        results.push({
          rowNumber: row.rowNumber,
          status: 'ignored_duplicate',
          message: 'Duplicado dentro do lote.',
        });
      }
      continue;
    }
    seenInBatch.add(row.dedupKey);

    try {
      const existing = await port.findContactDuplicate(actor.organizationId, row);

      if (existing && policy === 'ignore') {
        ignoredDuplicates++;
        results.push({
          rowNumber: row.rowNumber,
          status: 'ignored_duplicate',
          contactId: existing.id,
          message: 'Contato já existe nesta organização.',
        });
        continue;
      }
      if (existing && policy === 'manual_review') {
        manualReview++;
        results.push({
          rowNumber: row.rowNumber,
          status: 'manual_review',
          contactId: existing.id,
          message: 'Contato já existe — aguardando revisão manual.',
        });
        continue;
      }

      let contactId: string;
      let companyId: string;
      let wasCreated = false;

      if (existing && policy === 'update') {
        contactId = existing.id;
        companyId = existing.companyId;
        await port.updateContact(actor.organizationId, contactId, row);
        updated++;
        results.push({ rowNumber: row.rowNumber, status: 'updated', contactId, companyId });
      } else {
        const company = await port.findOrCreateCompany(actor.organizationId, row);
        companyId = company.id;
        if (company.created) createdCompanyIds.push(company.id);
        const contact = await port.createContact(actor.organizationId, companyId, row);
        contactId = contact.id;
        createdContactIds.push(contact.id);
        wasCreated = true;
        created++;
        results.push({ rowNumber: row.rowNumber, status: 'created', contactId, companyId });
      }

      if (input.target === 'lead') {
        const existingLead = await port.findLeadByContact(actor.organizationId, contactId);
        if (!existingLead) {
          const lead = await port.createLead(
            actor.organizationId,
            companyId,
            contactId,
            actor.id,
            row,
          );
          createdLeadIds.push(lead.id);
          const result = results[results.length - 1];
          result.leadId = lead.id;
          if (!wasCreated && policy === 'update') {
            // Contato atualizado + lead novo: o resultado da linha segue 'updated'
            // com leadId preenchido — contagens não inflam 'created'.
          }
        } else {
          results[results.length - 1].leadId = existingLead.id;
        }
      }
    } catch {
      // Erro por linha não derruba o lote; sem PII na mensagem/relatório.
      results.push({
        rowNumber: row.rowNumber,
        status: 'error',
        message: 'Falha ao gravar a linha. Reprocesse o lote após conferir os dados.',
      });
      preview.errors.push({
        rowNumber: row.rowNumber,
        message: 'Falha ao gravar a linha.',
      });
    }
  }

  const counts = {
    totalRows: preview.totalRows,
    created,
    updated,
    ignoredDuplicates,
    manualReview,
    errors: preview.errors.length,
  };

  await port.recordBatchAudit({
    batchId: input.batchId,
    actor,
    target: input.target,
    duplicatePolicy: policy,
    counts,
    createdContactIds,
    createdLeadIds,
    createdCompanyIds,
  });

  return {
    batchId: input.batchId,
    target: input.target,
    duplicatePolicy: policy,
    ...counts,
    errors: preview.errors,
    results,
  };
}

export async function revertCsvImportBatch(
  port: CsvImportPort,
  actor: CsvImportActor,
  batchId: string,
): Promise<
  | { ok: true; reverted: { contacts: number; leads: number; companies: number } }
  | { ok: false; reason: 'not_found' | 'already_reverted' | 'forbidden' }
> {
  const batch = await port.findBatchAudit(actor.organizationId, batchId);
  if (!batch) return { ok: false, reason: 'not_found' };
  if (batch.reverted) return { ok: false, reason: 'already_reverted' };
  // ADMIN/GESTOR revertem qualquer lote da org; SDR/CLOSER só o próprio.
  const isManager = actor.role === 'ADMIN' || actor.role === 'GESTOR';
  if (!isManager && batch.actorId !== actor.id) return { ok: false, reason: 'forbidden' };

  const reverted = await port.softDeleteCreated({
    organizationId: actor.organizationId,
    actorId: actor.id,
    contactIds: batch.createdContactIds,
    leadIds: batch.createdLeadIds,
    companyIds: batch.createdCompanyIds,
  });
  await port.recordRevertAudit({ batchId, actor });
  return { ok: true, reverted };
}
