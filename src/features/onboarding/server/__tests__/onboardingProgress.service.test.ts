import { describe, expect, it } from 'vitest';
import {
  type OnboardingProgressRepository,
  type OnboardingProgressState,
  parseStoredOnboardingProgress,
} from '../onboardingProgress.js';
import { OnboardingProgressService } from '../onboardingProgress.service.js';

/** Repositório em memória com a mesma chave de isolamento do Setting real. */
class InMemoryRepository implements OnboardingProgressRepository {
  private rows = new Map<string, OnboardingProgressState>();

  private key(organizationId: string, userId: string): string {
    return `${organizationId}::${userId}`;
  }

  async load(organizationId: string, userId: string): Promise<OnboardingProgressState | null> {
    return this.rows.get(this.key(organizationId, userId)) ?? null;
  }

  async save(
    organizationId: string,
    userId: string,
    state: OnboardingProgressState,
  ): Promise<void> {
    this.rows.set(this.key(organizationId, userId), state);
  }
}

function makeService(enabled: boolean, repository = new InMemoryRepository()) {
  return {
    repository,
    service: new OnboardingProgressService(
      repository,
      async () => enabled,
      () => new Date('2026-12-13T22:47:00.000Z'),
    ),
  };
}

describe('OnboardingProgressService (B2-17)', () => {
  it('com a flag desligada, leitura e escrita respondem 404 e nada é gravado', async () => {
    const { service, repository } = makeService(false);

    await expect(service.get('org-1', 'user-1')).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      service.save('org-1', 'user-1', { tourSeen: true, completedStepIds: ['a'] }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(repository.load('org-1', 'user-1')).resolves.toBeNull();
  });

  it('sem linha gravada, devolve o estado vazio', async () => {
    const { service } = makeService(true);

    await expect(service.get('org-1', 'user-1')).resolves.toEqual({
      version: 1,
      tourSeen: false,
      completedStepIds: [],
      checklistDismissed: false,
      updatedAt: null,
    });
  });

  it('grava e relê o progresso sintético do próprio usuário', async () => {
    const { service } = makeService(true);

    const saved = await service.save('org-1', 'user-1', {
      tourSeen: true,
      completedStepIds: ['connect', 'invite', 'connect'],
      checklistDismissed: false,
    });
    expect(saved).toEqual({
      version: 1,
      tourSeen: true,
      completedStepIds: ['connect', 'invite'],
      checklistDismissed: false,
      updatedAt: '2026-12-13T22:47:00.000Z',
    });
    await expect(service.get('org-1', 'user-1')).resolves.toEqual(saved);
  });

  it('isola por usuário e por organização: ninguém lê o progresso de outro', async () => {
    const { service } = makeService(true);
    await service.save('org-1', 'user-1', { tourSeen: true, completedStepIds: ['connect'] });

    await expect(service.get('org-1', 'user-2')).resolves.toMatchObject({
      tourSeen: false,
      completedStepIds: [],
    });
    await expect(service.get('org-2', 'user-1')).resolves.toMatchObject({
      tourSeen: false,
      completedStepIds: [],
    });
  });

  it('ignora organizationId/userId vindos do corpo (valem os da sessão)', async () => {
    const { service, repository } = makeService(true);

    await service.save('org-1', 'user-1', {
      organizationId: 'org-alheia',
      userId: 'user-alheio',
      tourSeen: true,
    });

    await expect(repository.load('org-alheia', 'user-alheio')).resolves.toBeNull();
    await expect(service.get('org-1', 'user-1')).resolves.toMatchObject({ tourSeen: true });
  });

  it('rejeita corpo inválido sem gravar', async () => {
    const { service, repository } = makeService(true);

    await expect(service.save('org-1', 'user-1', null)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(service.save('org-1', 'user-1', { tourSeen: 'sim' })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(service.save('org-1', 'user-1', { completedStepIds: [42] })).rejects.toMatchObject(
      { statusCode: 400 },
    );
    await expect(
      service.save('org-1', 'user-1', {
        completedStepIds: Array.from({ length: 101 }, (_, i) => `step-${i}`),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(repository.load('org-1', 'user-1')).resolves.toBeNull();
  });
});

describe('parseStoredOnboardingProgress', () => {
  it('normaliza linha válida e descarta linha corrompida', () => {
    expect(
      parseStoredOnboardingProgress({
        tourSeen: true,
        completedStepIds: ['a', 'a', 'b'],
        checklistDismissed: true,
        updatedAt: '2026-12-13T22:47:00.000Z',
      }),
    ).toEqual({
      version: 1,
      tourSeen: true,
      completedStepIds: ['a', 'b'],
      checklistDismissed: true,
      updatedAt: '2026-12-13T22:47:00.000Z',
    });
    expect(parseStoredOnboardingProgress('lixo')).toBeNull();
    expect(parseStoredOnboardingProgress({ tourSeen: 'sim' })).toBeNull();
  });
});
