import { getFirstStepsForRole } from '../../../components/onboarding/firstSteps.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import {
  emptyProgressState,
  type MigrateProgressInput,
  type OnboardingProgressState,
  type ProgressFlows,
  type PutProgressInput,
} from './onboardingProgress.schema.js';

/**
 * Serviço do progresso de onboarding no servidor (B2-17, fase 1).
 *
 * Isolamento: organizationId+userId vêm SEMPRE da sessão (rota), nunca do corpo.
 * O repositório só enxerga o registro desse par — não existe rota com id de terceiro.
 * Concorrência: versão otimista dentro do Json + transação read-modify-write no
 * repositório; retry idêntico responde 200 sem incrementar (desenho §4).
 */

export interface ProgressUpdate<T> {
  /** Estado a gravar; null = não gravar (leitura/idempotente sem mudança). */
  next: OnboardingProgressState | null;
  result: T;
}

export interface OnboardingProgressRepository {
  get(organizationId: string, userId: string): Promise<OnboardingProgressState | null>;
  /** Executa read-modify-write atômico sobre o registro (org,user). */
  transact<T>(
    organizationId: string,
    userId: string,
    updater: (current: OnboardingProgressState | null) => ProgressUpdate<T>,
  ): Promise<T>;
  delete(organizationId: string, userId: string): Promise<void>;
}

export class ProgressVersionConflictError extends Error {
  readonly current: OnboardingProgressState;
  constructor(current: OnboardingProgressState) {
    super('progress_version_conflict');
    this.name = 'ProgressVersionConflictError';
    this.current = current;
  }
}

function flowsEqual(a: ProgressFlows, b: ProgressFlows): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function unionIds(a: string[], b: string[]): string[] {
  return [...new Set([...a, ...b])];
}

/** Merge monotônico da migração local (desenho §6): progresso só avança. */
export function mergeProgressFlows(current: ProgressFlows, incoming: ProgressFlows): ProgressFlows {
  return {
    firstSteps: {
      completedIds: unionIds(current.firstSteps.completedIds, incoming.firstSteps.completedIds),
      dismissed: current.firstSteps.dismissed || incoming.firstSteps.dismissed,
    },
    checklist: {
      completedIds: unionIds(current.checklist.completedIds, incoming.checklist.completedIds),
    },
    tour: {
      seen: current.tour.seen || incoming.tour.seen,
      currentStep: current.tour.currentStep ?? incoming.tour.currentStep,
    },
  };
}

export class OnboardingProgressService {
  constructor(
    private readonly repository: OnboardingProgressRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * firstSteps valida contra o catálogo filtrado pela audiência do role da sessão:
   * passo fora da audiência é 422, não grava lixo de outro papel (desenho §5).
   * checklist aceita ids bem-formados até o H30 publicar o catálogo server-side.
   */
  private assertCatalog(role: string, flows: ProgressFlows): void {
    const allowed = new Set(getFirstStepsForRole(role).map((step) => step.id));
    const invalid = flows.firstSteps.completedIds.filter((id) => !allowed.has(id));
    if (invalid.length > 0) {
      throw new AppError('Passo de firstSteps fora do catálogo/audiência.', 422, {
        invalidFirstStepIds: invalid,
      });
    }
  }

  async getProgress(organizationId: string, userId: string): Promise<OnboardingProgressState> {
    return (await this.repository.get(organizationId, userId)) ?? emptyProgressState();
  }

  async putProgress(
    organizationId: string,
    userId: string,
    role: string,
    input: PutProgressInput,
  ): Promise<OnboardingProgressState> {
    this.assertCatalog(role, input.flows);
    return this.repository.transact(organizationId, userId, (stored) => {
      const current = stored ?? emptyProgressState();
      // Retry idempotente: corpo idêntico ao vigente responde 200 sem incrementar,
      // mesmo com baseVersion antiga (a primeira escrita já aplicou).
      if (flowsEqual(current.flows, input.flows)) {
        return { next: null, result: current };
      }
      if (input.baseVersion !== current.version) {
        throw new ProgressVersionConflictError(current);
      }
      const next: OnboardingProgressState = {
        ...current,
        version: current.version + 1,
        updatedAt: this.now().toISOString(),
        flows: input.flows,
      };
      return { next, result: next };
    });
  }

  async migrateProgress(
    organizationId: string,
    userId: string,
    role: string,
    input: MigrateProgressInput,
  ): Promise<OnboardingProgressState> {
    this.assertCatalog(role, input.flows);
    return this.repository.transact(organizationId, userId, (stored) => {
      const current = stored ?? emptyProgressState();
      const merged = mergeProgressFlows(current.flows, input.flows);
      const flowsChanged = !flowsEqual(current.flows, merged);
      if (!flowsChanged && current.migratedAt) {
        return { next: null, result: current };
      }
      const nowIso = this.now().toISOString();
      const next: OnboardingProgressState = {
        ...current,
        version: current.version + 1,
        updatedAt: nowIso,
        migratedAt: current.migratedAt ?? nowIso,
        flows: merged,
      };
      return { next, result: next };
    });
  }

  async deleteProgress(organizationId: string, userId: string): Promise<OnboardingProgressState> {
    await this.repository.delete(organizationId, userId);
    return emptyProgressState();
  }
}
