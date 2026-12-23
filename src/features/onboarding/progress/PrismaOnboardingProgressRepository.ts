import type { Prisma } from '@prisma/client';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import { type OnboardingProgressState, parseStoredProgress } from './onboardingProgress.schema.js';
import type { OnboardingProgressRepository, ProgressUpdate } from './onboardingProgress.service.js';

/**
 * Persistência fase 1 (B2-17): um registro Setting por (organizationId, userId)
 * com key fixa — unicidade org+user+key já existe no schema, sem migração nova.
 * Isolamento é o where explícito org+user em toda operação; RLS/registry de
 * Setting é verificação pendente do H10 (desenho §7), não premissa daqui.
 */
export const ONBOARDING_PROGRESS_KEY = 'onboarding_progress_v1';

export class PrismaOnboardingProgressRepository implements OnboardingProgressRepository {
  async get(organizationId: string, userId: string): Promise<OnboardingProgressState | null> {
    const record = await prisma.setting.findFirst({
      where: { organizationId, userId, key: ONBOARDING_PROGRESS_KEY },
    });
    return record ? parseStoredProgress(record.value) : null;
  }

  async transact<T>(
    organizationId: string,
    userId: string,
    updater: (current: OnboardingProgressState | null) => ProgressUpdate<T>,
  ): Promise<T> {
    // Read-modify-write dentro de transação com tenant injetado (RLS fail-closed):
    // dois PUTs concorrentes com a mesma base não se sobrescrevem em silêncio —
    // o segundo relê a versão nova e o serviço responde 409/retry idempotente.
    return runInTransaction(
      async (tx) => {
        const record = await tx.setting.findFirst({
          where: { organizationId, userId, key: ONBOARDING_PROGRESS_KEY },
        });
        const { next, result } = updater(record ? parseStoredProgress(record.value) : null);
        if (next) {
          const value = next as unknown as Prisma.InputJsonValue;
          if (record) {
            await tx.setting.update({ where: { id: record.id }, data: { value } });
          } else {
            await tx.setting.create({
              data: {
                organizationId,
                userId,
                key: ONBOARDING_PROGRESS_KEY,
                value,
                isGlobal: false,
              },
            });
          }
        }
        return result;
      },
      { organizationId },
    );
  }

  async delete(organizationId: string, userId: string): Promise<void> {
    await prisma.setting.deleteMany({
      where: { organizationId, userId, key: ONBOARDING_PROGRESS_KEY },
    });
  }
}

export const prismaOnboardingProgressRepository = new PrismaOnboardingProgressRepository();
