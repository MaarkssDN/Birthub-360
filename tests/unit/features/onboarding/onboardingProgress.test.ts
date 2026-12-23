/**
 * B2-17 fase 1 — progresso de onboarding no servidor.
 * Serviço + rotas com repositório fake em memória chaveado por org+user
 * (mesma unicidade do Setting real). 401/403 são dos middlewares de montagem
 * (authenticateToken/requireTenant), fora deste arquivo.
 */
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import type { OnboardingProgressState } from '@/features/onboarding/progress/onboardingProgress.schema';
import { createOnboardingProgressRoutes } from '@/features/onboarding/progress/onboardingProgress.routes';
import {
  type OnboardingProgressRepository,
  OnboardingProgressService,
  type ProgressUpdate,
} from '@/features/onboarding/progress/onboardingProgress.service';
import { errorHandler } from '@/shared/middlewares/errorHandler';

class FakeProgressRepository implements OnboardingProgressRepository {
  readonly store = new Map<string, OnboardingProgressState>();
  private key(org: string, user: string) {
    return `${org}:${user}`;
  }
  async get(org: string, user: string) {
    return this.store.get(this.key(org, user)) ?? null;
  }
  async transact<T>(
    org: string,
    user: string,
    updater: (current: OnboardingProgressState | null) => ProgressUpdate<T>,
  ): Promise<T> {
    const { next, result } = updater(await this.get(org, user));
    if (next) this.store.set(this.key(org, user), next);
    return result;
  }
  async delete(org: string, user: string) {
    this.store.delete(this.key(org, user));
  }
}

function buildApp() {
  const repo = new FakeProgressRepository();
  const service = new OnboardingProgressService(repo, () => new Date('2026-12-17T15:00:00.000Z'));
  const app = express();
  app.use(express.json());
  // Sessão fake por header: org/user/role SEMPRE da "sessão", como em produção.
  app.use((req, _res, next) => {
    (req as never as { user: object }).user = {
      id: req.header('x-user') ?? 'user-a',
      organizationId: req.header('x-org') ?? 'org-1',
      role: req.header('x-role') ?? 'ADMIN',
      email: 'a@example.com',
    };
    next();
  });
  app.use('/api/onboarding/progress', createOnboardingProgressRoutes(service));
  app.use(errorHandler);
  return { app, repo, service };
}

const flows = (completed: string[] = ['workspace']) => ({
  firstSteps: { completedIds: completed, dismissed: false },
  checklist: { completedIds: [] as string[] },
  tour: { seen: false, currentStep: null as number | null },
});

describe('GET/PUT/DELETE /api/onboarding/progress', () => {
  it('GET sem registro retorna estado vazio 200 (nunca 404)', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/onboarding/progress');
    expect(res.status).toBe(200);
    expect(res.body.progress).toMatchObject({ schemaVersion: 1, version: 0, migratedAt: null });
    expect(res.body.progress.flows.firstSteps.completedIds).toEqual([]);
  });

  it('PUT grava com versão+1 e GET relê; retry idêntico é 200 sem incrementar', async () => {
    const { app } = buildApp();
    const put = await request(app)
      .put('/api/onboarding/progress')
      .send({ baseVersion: 0, flows: flows() });
    expect(put.status).toBe(200);
    expect(put.body.progress.version).toBe(1);

    // Retry de rede: mesma base antiga, mesmo corpo → 200, mesma versão.
    const retry = await request(app)
      .put('/api/onboarding/progress')
      .send({ baseVersion: 0, flows: flows() });
    expect(retry.status).toBe(200);
    expect(retry.body.progress.version).toBe(1);

    const get = await request(app).get('/api/onboarding/progress');
    expect(get.body.progress.flows.firstSteps.completedIds).toEqual(['workspace']);
  });

  it('PUT com baseVersion defasada e corpo diferente é 409 com current', async () => {
    const { app } = buildApp();
    await request(app).put('/api/onboarding/progress').send({ baseVersion: 0, flows: flows() });
    const conflict = await request(app)
      .put('/api/onboarding/progress')
      .send({ baseVersion: 0, flows: flows(['workspace', 'crm']) });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({ success: false, error: 'progress_version_conflict' });
    expect(conflict.body.current.version).toBe(1);
    expect(conflict.body.current.flows.firstSteps.completedIds).toEqual(['workspace']);
  });

  it('DELETE reseta só o próprio progresso e repetir continua 200 vazio', async () => {
    const { app } = buildApp();
    await request(app).put('/api/onboarding/progress').send({ baseVersion: 0, flows: flows() });
    const del = await request(app).delete('/api/onboarding/progress');
    expect(del.status).toBe(200);
    expect(del.body.progress.version).toBe(0);
    const again = await request(app).delete('/api/onboarding/progress');
    expect(again.status).toBe(200);
    expect(again.body.progress.flows.firstSteps.completedIds).toEqual([]);
  });
});

describe('isolamento org+user (acesso cruzado)', () => {
  it('usuário B na mesma org e mesmo usuário em outra org não veem o progresso de A', async () => {
    const { app } = buildApp();
    await request(app).put('/api/onboarding/progress').send({ baseVersion: 0, flows: flows() });

    const otherUser = await request(app)
      .get('/api/onboarding/progress')
      .set('x-user', 'user-b');
    expect(otherUser.body.progress.version).toBe(0);
    expect(otherUser.body.progress.flows.firstSteps.completedIds).toEqual([]);

    const otherOrg = await request(app).get('/api/onboarding/progress').set('x-org', 'org-2');
    expect(otherOrg.body.progress.version).toBe(0);

    // Escrita de B não toca o registro de A.
    await request(app)
      .put('/api/onboarding/progress')
      .set('x-user', 'user-b')
      .send({ baseVersion: 0, flows: flows(['crm']) });
    const a = await request(app).get('/api/onboarding/progress');
    expect(a.body.progress.flows.firstSteps.completedIds).toEqual(['workspace']);
  });

  it('corpo com organizationId/userId alheios é rejeitado 422 (schema strict)', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .put('/api/onboarding/progress')
      .send({ baseVersion: 0, organizationId: 'org-alheia', userId: 'user-b', flows: flows() });
    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
  });
});

describe('validação 422', () => {
  it('id fora do catálogo, fora da audiência e currentStep inválido não gravam', async () => {
    const { app, repo } = buildApp();
    const foraCatalogo = await request(app)
      .put('/api/onboarding/progress')
      .send({ baseVersion: 0, flows: flows(['passo-inexistente']) });
    expect(foraCatalogo.status).toBe(422);

    // 'team' é audiência admin; VISUALIZADOR não pode gravar esse passo.
    const foraAudiencia = await request(app)
      .put('/api/onboarding/progress')
      .set('x-role', 'VISUALIZADOR')
      .send({ baseVersion: 0, flows: flows(['team']) });
    expect(foraAudiencia.status).toBe(422);

    const stepInvalido = flows();
    stepInvalido.tour.currentStep = -1;
    const res = await request(app)
      .put('/api/onboarding/progress')
      .send({ baseVersion: 0, flows: stepInvalido });
    expect(res.status).toBe(422);
    expect(repo.store.size).toBe(0);
  });

  it('duplicados em completedIds são deduplicados pelo servidor', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .put('/api/onboarding/progress')
      .send({ baseVersion: 0, flows: flows(['workspace', 'workspace', 'crm']) });
    expect(res.status).toBe(200);
    expect(res.body.progress.flows.firstSteps.completedIds).toEqual(['workspace', 'crm']);
  });
});

describe('POST /migrate — merge monotônico', () => {
  it('migra união/OR, grava migratedAt e repetir não regride nem incrementa', async () => {
    const { app } = buildApp();
    await request(app).put('/api/onboarding/progress').send({ baseVersion: 0, flows: flows() });

    const migrateBody = {
      source: 'localStorage-v1',
      flows: {
        firstSteps: { completedIds: ['crm'], dismissed: true },
        checklist: { completedIds: ['item-1'] },
        tour: { seen: true, currentStep: 2 },
      },
    };
    const migrated = await request(app).post('/api/onboarding/progress/migrate').send(migrateBody);
    expect(migrated.status).toBe(200);
    expect(migrated.body.progress.version).toBe(2);
    expect(migrated.body.progress.migratedAt).toBe('2026-12-17T15:00:00.000Z');
    expect(migrated.body.progress.flows.firstSteps).toEqual({
      completedIds: ['workspace', 'crm'],
      dismissed: true,
    });
    expect(migrated.body.progress.flows.tour).toEqual({ seen: true, currentStep: 2 });

    const again = await request(app).post('/api/onboarding/progress/migrate').send(migrateBody);
    expect(again.status).toBe(200);
    expect(again.body.progress.version).toBe(2);
  });

  it('migração em registro inexistente cria estado; source inválida é 422', async () => {
    const { app } = buildApp();
    const bad = await request(app)
      .post('/api/onboarding/progress/migrate')
      .send({ source: 'outra', flows: flows() });
    expect(bad.status).toBe(422);

    const ok = await request(app)
      .post('/api/onboarding/progress/migrate')
      .send({ source: 'localStorage-v1', flows: flows(['crm']) });
    expect(ok.status).toBe(200);
    expect(ok.body.progress.version).toBe(1);
    expect(ok.body.progress.migratedAt).not.toBeNull();
  });
});
