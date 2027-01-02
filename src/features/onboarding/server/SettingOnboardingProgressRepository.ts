import {
  findSetting,
  upsertSetting,
} from '../../../lib/voice-hub/repositories/settingRepository.js';
import {
  ONBOARDING_PROGRESS_SETTING_KEY,
  type OnboardingProgressRepository,
  type OnboardingProgressState,
  parseStoredOnboardingProgress,
} from './onboardingProgress.js';

/**
 * Adaptador real: linha de `Setting` por (organização, usuário) — a chave
 * única (organizationId, userId, key) do schema já garante o isolamento;
 * nenhuma migração nova (ver desenho em docs/onboarding-progresso-servidor-b2-17.md).
 */
export class SettingOnboardingProgressRepository implements OnboardingProgressRepository {
  async load(organizationId: string, userId: string): Promise<OnboardingProgressState | null> {
    const row = await findSetting(organizationId, userId, ONBOARDING_PROGRESS_SETTING_KEY);
    return row ? parseStoredOnboardingProgress(row.value) : null;
  }

  async save(
    organizationId: string,
    userId: string,
    state: OnboardingProgressState,
  ): Promise<void> {
    await upsertSetting(organizationId, userId, ONBOARDING_PROGRESS_SETTING_KEY, state);
  }
}

export const settingOnboardingProgressRepository = new SettingOnboardingProgressRepository();
