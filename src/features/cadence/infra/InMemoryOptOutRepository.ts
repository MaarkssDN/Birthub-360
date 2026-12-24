import { randomUUID } from 'node:crypto';
import {
  type NormalizedOptOutSubject,
  normalizeOptOutIdentifier,
  type OptOutRecord,
  type OptOutRepository,
  subjectsMatch,
} from '../domain/optOut.js';

/**
 * Implementação em memória de `OptOutRepository` — usada nos testes deste feature e como
 * referência de comportamento para o futuro adaptador Prisma (tabela `OptOutRecord`, ver
 * `.agents/handoffs/onda-7/17-para-01-schema-cadencia-optout-proposta.md`, ainda não aplicado).
 *
 * Nunca deve ser usada em produção — não persiste entre processos e não tem RLS/tenant real, só
 * o filtro de `organizationId` em memória.
 */
export class InMemoryOptOutRepository implements OptOutRepository {
  private records: OptOutRecord[] = [];

  async create(record: Omit<OptOutRecord, 'id' | 'createdAt'>): Promise<OptOutRecord> {
    const full: OptOutRecord = { ...record, id: randomUUID(), createdAt: new Date() };
    this.records.push(full);
    return full;
  }

  async findMatches(
    organizationId: string,
    subject: NormalizedOptOutSubject,
  ): Promise<OptOutRecord[]> {
    const normalizedOrganizationId = normalizeOptOutIdentifier(organizationId);
    return this.records.filter(
      (r) =>
        normalizedOrganizationId !== null &&
        normalizeOptOutIdentifier(r.organizationId) === normalizedOrganizationId &&
        subjectsMatch({ leadId: r.leadId, email: r.email, phoneE164: r.phoneE164 }, subject),
    );
  }

  async list(organizationId: string, limit?: number): Promise<OptOutRecord[]> {
    const normalizedOrganizationId = normalizeOptOutIdentifier(organizationId);
    const sorted = this.records
      .filter(
        (r) =>
          normalizedOrganizationId !== null &&
          normalizeOptOutIdentifier(r.organizationId) === normalizedOrganizationId,
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    if (limit === undefined) {
      return sorted;
    }
    const clampedLimit = Math.min(Math.max(limit, 1), 500);
    return sorted.slice(0, clampedLimit);
  }

  /** Só para teste: esvazia o estado entre casos. */
  clear(): void {
    this.records = [];
  }
}
