import { prisma } from '../../../lib/prisma.js';
import { normalizeOptOutIdentifier } from '../../../shared/domain/optOut.js';
import type {
  CadenceSequenceRepository,
  CadenceSequenceRow,
} from '../application/sequenceService.js';

/**
 * Adaptador Prisma real de `CadenceSequenceRepository` (tabela `CadenceSequence`, ver
 * `prisma/schema.prisma`). `CadenceSequence` já vem 1:1 no domínio (sem enum Postgres a mapear,
 * diferente de `PrismaCadenceRunRepository`/`PrismaOptOutRepository`), então este adaptador é só
 * leitura/escrita direta — a regra de negócio (idempotência, "não existe" vs "já encerrada") vive
 * em `application/sequenceService.ts`, não aqui.
 *
 * FIX-CADENCIAS-57: a fronteira do repositório casa organização/id na forma limpa
 * (`normalizeOptOutIdentifier` — NFKC dobra fullwidth/NBSP, zero-width/BOM/hífen suave saem),
 * igual ao serviço e ao adaptador de runs. Chamador direto (importação/IA/job) com id colado em
 * variante não consulta tenant fantasma, e só-invisível vale ausente: `findById` devolve `null`
 * sem consultar e `setActive` falha explícito sem atualizar nada. `setActive` também confere a
 * posse pela organização antes do update — antes o `organizationId` era ignorado e um chamador
 * direto podia encerrar sequência de outro tenant só pelo id.
 */
export class PrismaCadenceSequenceRepository implements CadenceSequenceRepository {
  async findById(rawOrganizationId: string, rawId: string): Promise<CadenceSequenceRow | null> {
    const organizationId = normalizeOptOutIdentifier(rawOrganizationId);
    const id = normalizeOptOutIdentifier(rawId);
    if (!organizationId || !id) return null;
    const row = await prisma.cadenceSequence.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
    return row ? cleanRow(row) : null;
  }

  /**
   * Escrita amarrada ao tenant (extendedWhereUnique do Prisma: campo não-único
   * ao lado do `id` único), sem janela check-then-write só por `id`.
   */
  async setActive(
    organizationId: string,
    id: string,
    active: boolean,
  ): Promise<CadenceSequenceRow> {
    return prisma.cadenceSequence.update({
      where: { id, organizationId, deletedAt: null },
   * `where` do update só por `id` — `id` (cuid) já é globalmente único no Prisma e não existe
   * índice único composto `id + organizationId` para compor o `where` de um `update`. A posse
   * pela organização é conferida aqui mesmo via `findById` (que filtra por `organizationId` e
   * exclui excluídas) antes de atualizar: sequência de outra organização, excluída ou
   * inexistente falha explícito nomeando o id, sem atualizar nada.
    rawOrganizationId: string,
    rawId: string,
    const organizationId = normalizeOptOutIdentifier(rawOrganizationId);
    const id = normalizeOptOutIdentifier(rawId);
    if (!organizationId || !id) {
      throw new Error('CadenceSequence: organizationId/id ausente ou só-invisível.');
    }
    const existing = await this.findById(organizationId, id);
    if (!existing) {
      throw new Error(`CadenceSequence ${id} não existe nesta organização.`);
    }
    const row = await prisma.cadenceSequence.update({
      where: { id },
      data: { active },
    });
    return cleanRow(row);
  }
}

/** Linha legada gravada em variante volta com ids na forma limpa; só-invisível cai no valor cru. */
function cleanRow(row: CadenceSequenceRow): CadenceSequenceRow {
  return {
    ...row,
    id: normalizeOptOutIdentifier(row.id) ?? row.id,
    organizationId: normalizeOptOutIdentifier(row.organizationId) ?? row.organizationId,
    createdBy:
      row.createdBy === undefined ? row.createdBy : normalizeOptOutIdentifier(row.createdBy),
  };
}

/** Instância única, sem estado próprio além da conexão Prisma já compartilhada pelo app. */
export const prismaCadenceSequenceRepository = new PrismaCadenceSequenceRepository();
