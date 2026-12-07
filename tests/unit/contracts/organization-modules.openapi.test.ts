// @vitest-environment node
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import express from 'express';
import rateLimit from 'express-rate-limit';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

const { getSession, load } = vi.hoisted(() => ({ getSession: vi.fn(), load: vi.fn() }));
vi.mock('../../../src/lib/auth.js', () => ({ auth: { api: { getSession } } }));
vi.mock('../../../src/lib/logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock('../../../src/lib/tenant-prisma.js', () => ({ getTenantPrisma: vi.fn(() => ({})) }));
vi.mock(
  '../../../src/features/organization-modules/infra/SettingOrganizationModulesRepository.js',
  () => ({ settingOrganizationModulesRepository: { load } }),
);

import { organizationModulesRoutes } from '../../../src/features/organization-modules/routes/organizationModules.routes.js';
import { authenticateToken } from '../../../src/shared/middlewares/authenticateToken.js';
import { requireTenant } from '../../../src/shared/middlewares/authorization.js';

type ResponseSchema = {
  type: 'object' | 'array' | 'boolean' | 'string' | 'number';
  nullable?: boolean;
  enum?: boolean[];
  required?: string[];
  properties?: Record<string, ResponseSchema>;
  items?: ResponseSchema;
};

const path = '/organization-modules';
const apiRateLimit = 600;
const { paths } = parse(readFileSync(new URL('../../../docs/openapi.yaml', import.meta.url), 'utf8'));
const responses = paths[path].get.responses;

function expectResponseFields(value: unknown, schema: ResponseSchema) {
  if (value === null) {
    expect(schema.nullable).toBe(true);
    return;
  }
  if (schema.enum) expect(schema.enum).toContain(value);
  switch (schema.type) {
    case 'object': {
      expect(typeof value).toBe('object');
      expect(Array.isArray(value)).toBe(false);
      const object = value as Record<string, unknown>;
      for (const key of schema.required ?? []) expect(Object.hasOwn(object, key)).toBe(true);
      for (const [key, property] of Object.entries(schema.properties ?? {})) {
        if (Object.hasOwn(object, key)) expectResponseFields(object[key], property);
      }
      return;
    }
    case 'array':
      expect(Array.isArray(value)).toBe(true);
      expect(schema.items).toBeDefined();
      for (const item of value as unknown[]) expectResponseFields(item, schema.items!);
      return;
    default:
      expect(typeof value).toBe(schema.type);
  }
}

async function getModules() {
  const app = express();
  // Match the API's default in-memory limit and run it before authentication, as in production.
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: apiRateLimit,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: 'Too many requests from this IP, please try again after 15 minutes',
    },
  });
  app.use(`/api${path}`, apiLimiter, authenticateToken, requireTenant, organizationModulesRoutes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await request(server).get(`/api${path}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function expectDocumentedResponse(
  response: { status: number; type: string; body: unknown; headers: Record<string, unknown> },
  status: 200 | 401,
) {
  expect(response.status).toBe(status);
  expect(response.type).toBe('application/json');
  expect(response.headers['ratelimit-limit']).toBe(String(apiRateLimit));
  const schema = responses[String(status)].content['application/json'].schema as ResponseSchema;
  expectResponseFields(response.body, schema);
}

describe('GET /organization-modules: respostas normais no OpenAPI', () => {
  beforeEach(() => {
    getSession.mockReset();
    load.mockReset();
  });

  it.each([null, '2026-01-01T00:00:00.000Z'])('documenta 200 com onboardingCompletedAt=%s', async (onboardingCompletedAt) => {
    getSession.mockResolvedValueOnce({
      user: { id: 'fixture', email: 'fixture@example.test', organizationId: 'fixture-org', role: 'ADMIN' },
    });
    load.mockResolvedValueOnce({ version: 2, enabledModules: ['hub'], onboardingCompletedAt, updatedByUserId: null });

    const response = await getModules();
    expectDocumentedResponse(response, 200);
    expect(response.body.data.onboardingCompletedAt).toBe(onboardingCompletedAt);
    expect(load).toHaveBeenCalledExactlyOnceWith('fixture-org');
  });

  it('documenta 401 JSON para uma consulta sem sessão', async () => {
    getSession.mockResolvedValueOnce(null);
    const response = await getModules();

    expectDocumentedResponse(response, 401);
    expect(response.body.success).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });
});
