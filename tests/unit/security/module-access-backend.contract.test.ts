import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// DEM-20261211-009 (a) — enforcement de BACKEND do ModuleAccessGrant em /api/social-selling.
//
// O app é montado como em `server.ts` (`applyRateLimiters` → `express.json` → `mountFeatureRoutes`),
// então a guarda testada é a do mount real em `src/bootstrap/routes.ts`. Só a sessão do Better Auth,
// o repositório Prisma de concessões e o controller do módulo são simulados — o service real de
// module-access (`listGrantedModulesForUser`, com o atalho de ADMIN) roda de verdade. Sem Postgres.

const { authGetSessionMock, listUserGrantedModuleKeysMock, controllerHit } = vi.hoisted(() => ({
  authGetSessionMock: vi.fn(),
  listUserGrantedModuleKeysMock: vi.fn(),
  controllerHit: vi.fn(),
}));

vi.mock('@/lib/auth.js', () => ({
  auth: { api: { getSession: (...args: unknown[]) => authGetSessionMock(...args) } },
}));
vi.mock('@/config/access-policy.js', () => ({ isAuthorizedLoginEmail: () => true }));
vi.mock('@/features/module-access/infra/PrismaModuleAccessRepository.js', () => ({
  prismaModuleAccessRepository: {
    listUserGrantedModuleKeys: (...args: unknown[]) => listUserGrantedModuleKeysMock(...args),
  },
}));
vi.mock('@/features/social-selling/server/SocialSellingController.js', () => {
  const ok = (name: string) => (_req: unknown, res: express.Response) => {
    controllerHit(name);
    res.status(200).json({ success: true, data: { handler: name } });
  };
  return {
    SocialSellingController: {
      generateApproach: ok('generateApproach'),
      logInteraction: ok('logInteraction'),
    },
  };
});

import { applyRateLimiters } from '@/bootstrap/rateLimiters.js';
import { mountFeatureRoutes } from '@/bootstrap/routes.js';
import { errorHandler } from '@/shared/middlewares/errorHandler.js';

type Role = 'ADMIN' | 'GESTOR' | 'CLOSER' | 'SDR' | 'VISUALIZADOR';

const session = (role: Role) => ({
  user: {
    id: `user-${role}`,
    email: `${role.toLowerCase()}@birthhub360.test`,
    organizationId: 'org-a',
    role,
  },
});

function buildApp() {
  const app = express();
  applyRateLimiters(app);
  app.use(express.json());
  mountFeatureRoutes(app);
  app.use(errorHandler);
  return app;
}

const PROBES = ['/api/social-selling/approach/generate', '/api/social-selling/interactions'];
const NON_ADMIN: Role[] = ['GESTOR', 'CLOSER', 'SDR', 'VISUALIZADOR'];

describe('DEM-20261211-009 (a) — /api/social-selling exige ModuleAccessGrant no backend', () => {
  beforeEach(() => {
    authGetSessionMock.mockReset();
    listUserGrantedModuleKeysMock.mockReset();
    controllerHit.mockReset();
  });

  for (const path of PROBES) {
    for (const role of NON_ADMIN) {
      it(`POST ${path}: ${role} SEM concessão recebe 403 e o handler não roda`, async () => {
        authGetSessionMock.mockResolvedValue(session(role));
        listUserGrantedModuleKeysMock.mockResolvedValue([]);

        const res = await request(buildApp()).post(path).send({});

        expect(res.status).toBe(403);
        expect(res.body).toMatchObject({
          success: false,
          code: 'FORBIDDEN',
          moduleKey: 'social-selling',
        });
        expect(controllerHit).not.toHaveBeenCalled();
        expect(listUserGrantedModuleKeysMock).toHaveBeenCalledWith('org-a', `user-${role}`);
      });

      it(`POST ${path}: ${role} COM concessão chega ao handler (200)`, async () => {
        authGetSessionMock.mockResolvedValue(session(role));
        listUserGrantedModuleKeysMock.mockResolvedValue(['social-selling']);

        const res = await request(buildApp()).post(path).send({});

        expect(res.status).toBe(200);
        expect(controllerHit).toHaveBeenCalledTimes(1);
      });
    }

    it(`POST ${path}: ADMIN chega ao handler sem precisar de concessão`, async () => {
      authGetSessionMock.mockResolvedValue(session('ADMIN'));

      const res = await request(buildApp()).post(path).send({});

      expect(res.status).toBe(200);
      expect(listUserGrantedModuleKeysMock).not.toHaveBeenCalled();
    });

    it(`POST ${path}: concessão de OUTRO módulo não libera`, async () => {
      authGetSessionMock.mockResolvedValue(session('SDR'));
      listUserGrantedModuleKeysMock.mockResolvedValue(['proposta-comercial']);

      const res = await request(buildApp()).post(path).send({});

      expect(res.status).toBe(403);
      expect(controllerHit).not.toHaveBeenCalled();
    });

    it(`POST ${path}: sem sessão recebe 401`, async () => {
      authGetSessionMock.mockResolvedValue(null);

      const res = await request(buildApp()).post(path).send({});

      expect(res.status).toBe(401);
      expect(controllerHit).not.toHaveBeenCalled();
    });
  }
});
