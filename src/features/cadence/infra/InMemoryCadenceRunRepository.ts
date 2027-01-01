import type { CadenceRunListFilter, CadenceRunRepository } from '../application/cadenceService.js';
import type { CadenceRunState } from '../domain/cadence.js';
import { cleanRateLimitCopyText } from '../domain/rateLimit.js';

/**
 * Implementação em memória usada em testes — o adaptador Prisma real
 * (`../infra/PrismaCadenceRunRepository.ts`) implementa a mesma porta contra a tabela `CadenceRun`
 * aplicada na Onda 9 (PR #132).
 */
export class InMemoryCadenceRunRepository implements CadenceRunRepository {
  private runs = new Map<string, CadenceRunState>();

  async save(run: CadenceRunState): Promise<void> {
    this.runs.set(run.id, { ...run });
  }

  async findById(organizationId: string, id: string): Promise<CadenceRunState | null> {
    const cleanId = cleanRateLimitCopyText(id);
    const run =
      [...this.runs.values()].find((r) => cleanRateLimitCopyText(r.id) === cleanId) ?? null;
    if (
      !run ||
      cleanRateLimitCopyText(run.organizationId) !== cleanRateLimitCopyText(organizationId)
    )
      return null;
    return { ...run };
  }

  async listByOrganization(
    organizationId: string,
    filter?: CadenceRunListFilter,
  ): Promise<CadenceRunState[]> {
    const statusFilter = filter?.status;
    return (
      [...this.runs.values()]
        // FIX-CADENCIAS-47: run legado gravado em variante casa tenant/status limpos.
        .filter(
          (run) =>
            cleanRateLimitCopyText(run.organizationId) === cleanRateLimitCopyText(organizationId),
        )
        .filter(
          (run) =>
            !statusFilter ||
            statusFilter.some(
              (status) =>
                cleanRateLimitCopyText(status)?.toLowerCase() ===
                cleanRateLimitCopyText(run.status)?.toLowerCase(),
            ),
        )
        .map((run) => ({ ...run }))
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
    );
  }

  /** Só para teste. */
  seed(run: CadenceRunState): void {
    this.runs.set(run.id, { ...run });
  }
}
