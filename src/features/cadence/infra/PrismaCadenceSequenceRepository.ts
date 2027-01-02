import { prisma } from '../../../lib/prisma.js';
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
 */
export class PrismaCadenceSequenceRepository implements CadenceSequenceRepository {
  async findById(organizationId: string, id: string): Promise<CadenceSequenceRow | null> {
    return prisma.cadenceSequence.findFirst({
      where: { id, organizationId, deletedAt: null },
    });
  }

  /**
   * Escrita amarrada ao tenant (extendedWhereUnique do Prisma: campo não-único
   * ao lado do `id` único — mesmo padrão de `PrismaContactRepository.update`),
   * sem janela check-then-write só por `id` entre o `findById` e esta escrita.
   */
  async setActive(
    organizationId: string,
    id: string,
    active: boolean,
  ): Promise<CadenceSequenceRow> {
    return prisma.cadenceSequence.update({
      where: { id, organizationId, deletedAt: null },
      data: { active },
    });
  }
}

/** Instância única, sem estado próprio além da conexão Prisma já compartilhada pelo app. */
export const prismaCadenceSequenceRepository = new PrismaCadenceSequenceRepository();
