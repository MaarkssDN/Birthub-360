import {
  EMPTY_ONBOARDING_PROGRESS,
  ONBOARDING_SERVER_PROGRESS_FLAG,
  OnboardingProgressError,
  type OnboardingProgressRepository,
  type OnboardingProgressState,
  parseOnboardingProgressInput,
} from './onboardingProgress.js';

/** Checagem da flag por organização (injetável p/ teste sem banco). */
export type OnboardingProgressFlagChecker = (
  flagKey: string,
  organizationId: string,
) => Promise<boolean>;

/**
 * Progresso de onboarding por usuário no servidor (B2-17).
 *
 * Isolamento: `organizationId` e `userId` vêm sempre da sessão autenticada
 * (rota), nunca do corpo — o repositório só enxerga a linha daquele par.
 * Com a flag desligada (default), leitura e escrita respondem 404: a fatia
 * existe no código, mas não está ativada para cliente nenhum.
 */
export class OnboardingProgressService {
  constructor(
    private readonly repository: OnboardingProgressRepository,
    private readonly isFlagEnabled: OnboardingProgressFlagChecker,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async assertEnabled(organizationId: string): Promise<void> {
    const enabled = await this.isFlagEnabled(ONBOARDING_SERVER_PROGRESS_FLAG, organizationId);
    if (!enabled) {
      throw new OnboardingProgressError('Progresso de onboarding no servidor não está ativo.', 404);
    }
  }

  async get(organizationId: string, userId: string): Promise<OnboardingProgressState> {
    await this.assertEnabled(organizationId);
    const stored = await this.repository.load(organizationId, userId);
    return stored ?? { ...EMPTY_ONBOARDING_PROGRESS, completedStepIds: [] };
  }

  async save(
    organizationId: string,
    userId: string,
    body: unknown,
  ): Promise<OnboardingProgressState> {
    await this.assertEnabled(organizationId);
    const input = parseOnboardingProgressInput(body);
    const state: OnboardingProgressState = {
      version: 1,
      ...input,
      updatedAt: this.now().toISOString(),
    };
    await this.repository.save(organizationId, userId, state);
    return state;
  }
}
