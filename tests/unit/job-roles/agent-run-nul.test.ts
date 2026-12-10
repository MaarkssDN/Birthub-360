/**
 * Schemathesis ST101 (PR #567): `POST /api/agents/{agentCode}/run` devolvia 500 quando o corpo
 * tinha `\u0000` (Postgres 22P05 em `agentExecution.create`). O NUL agora é descartado de chaves e
 * valores antes de chegar ao serviço; entrada válida segue intacta.
 */
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const runAgentExecutionMock = vi.fn();
vi.mock('../../../src/features/job-roles/services/agentRuntime.service.js', () => ({
  runAgentExecution: (...args: unknown[]) => runAgentExecutionMock(...args),
}));
vi.mock('../../../src/features/job-roles/services/agentCatalog.service.js', () => ({
  getAgentDefinitionById: vi.fn(),
  listAgentDefinitions: vi.fn(),
}));
vi.mock('../../../src/features/job-roles/services/capability.service.js', () => ({
  listCapabilitiesForAgent: vi.fn(),
}));

import { agentCatalogRoutes } from '../../../src/features/job-roles/routes/agentCatalog.routes.js';
import { errorHandler } from '../../../src/shared/middlewares/errorHandler.js';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: object }).user = {
      id: 'user-1',
      organizationId: 'org-1',
      role: 'GESTOR',
    };
    next();
  });
  app.use('/api/agents', agentCatalogRoutes);
  app.use(errorHandler);
  return app;
}

beforeEach(() => {
  runAgentExecutionMock.mockReset();
  runAgentExecutionMock.mockResolvedValue({ status: 'SUCCEEDED' });
});

describe('POST /api/agents/:agentCode/run — NUL na entrada', () => {
  it('caminho feliz: entrada limpa chega intacta ao serviço', async () => {
    const res = await request(buildApp())
      .post('/api/agents/sdr/run')
      .send({ requestedCapability: 'lead.qualify', mission: 'm', context: { a: { b: 'c' } } });

    expect(res.status).toBe(200);
    expect(runAgentExecutionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        agentCode: 'sdr',
        requestedCapability: 'lead.qualify',
        mission: 'm',
        context: { a: { b: 'c' } },
      }),
    );
  });

  it('NUL em chaves e valores (qualquer profundidade) é descartado, nunca vira 500', async () => {
    const res = await request(buildApp())
      .post('/api/agents/sdr/run')
      .send({
        requestedCapability: 'lead.qualify\u0000',
        mission: 'mi\u0000ssão',
        correlationId: 'c\u0000id',
        resource: { 'k\u0000ey': ['v\u0000al', { 'n\u0000': 'x\u0000' }] },
        context: { '\u0000': 1 },
      });

    expect(res.status).toBe(200);
    expect(JSON.stringify(runAgentExecutionMock.mock.calls[0])).not.toContain('\\u0000');
    expect(runAgentExecutionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedCapability: 'lead.qualify',
        mission: 'missão',
        correlationId: 'cid',
        resource: { key: ['val', { n: 'x' }] },
        context: { '': 1 },
      }),
    );
  });

  it('requestedCapability só com NUL/espaços continua 400 (entrada inválida)', async () => {
    const res = await request(buildApp())
      .post('/api/agents/sdr/run')
      .send({ requestedCapability: ' \u0000 ' });

    expect(res.status).toBe(400);
    expect(runAgentExecutionMock).not.toHaveBeenCalled();
  });
});
