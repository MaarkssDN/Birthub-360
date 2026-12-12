import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ NODE_ENV: 'test', EXPOSE_API_DOCS: false }));
const warnMock = vi.hoisted(() => vi.fn());

vi.mock('../../config/env.js', () => ({ env: mockEnv }));
vi.mock('../../lib/logger.js', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: warnMock },
}));

import { mountApiDocs } from '../apiDocs.js';

function buildApp() {
  const app = express();
  mountApiDocs(app);
  return app;
}

describe('mountApiDocs (Scalar local, sem inline)', () => {
  const originalCwd = process.cwd();

  beforeEach(() => {
    mockEnv.NODE_ENV = 'test';
    mockEnv.EXPOSE_API_DOCS = false;
    warnMock.mockClear();
  });

  it('produção sem EXPOSE_API_DOCS: nada monta, nem spec nem assets', async () => {
    mockEnv.NODE_ENV = 'production';
    mockEnv.EXPOSE_API_DOCS = false;
    const app = buildApp();

    await request(app).get('/api-docs').expect(404);
    await request(app).get('/api-docs/openapi.yaml').expect(404);
    await request(app).get('/api-docs/assets/standalone.js').expect(404);
    await request(app).get('/api-docs/assets/init.js').expect(404);
  });

  it('produção com EXPOSE_API_DOCS=true: spec bruta byte a byte, HTML local sem inline nem externo', async () => {
    mockEnv.NODE_ENV = 'production';
    mockEnv.EXPOSE_API_DOCS = true;
    const app = buildApp();

    const expectedYaml = readFileSync(path.join(originalCwd, 'docs', 'openapi.yaml'), 'utf-8');
    const yamlRes = await request(app).get('/api-docs/openapi.yaml').expect(200);
    expect(yamlRes.headers['content-type']).toContain('application/yaml');
    expect(yamlRes.text).toBe(expectedYaml);

    const htmlRes = await request(app).get('/api-docs').expect(200);
    expect(htmlRes.headers['content-type']).toContain('text/html');
    expect(htmlRes.text).toContain('/api-docs/assets/standalone.js');
    expect(htmlRes.text).toContain('/api-docs/assets/init.js');
    // Zero requisição externa e zero script inline (CSP de produção: scriptSrc 'self').
    expect(htmlRes.text).not.toMatch(/https?:\/\//);
    expect(htmlRes.text).not.toMatch(/<script(?![^>]*\bsrc=)/);
    expect(htmlRes.text).not.toContain('jsdelivr');
    expect(htmlRes.text).not.toContain('proxy.scalar.com');

    const initRes = await request(app).get('/api-docs/assets/init.js').expect(200);
    expect(initRes.headers['content-type']).toContain('javascript');
    expect(initRes.text).toContain("url: '/api-docs/openapi.yaml'");
    expect(initRes.text).toContain("showDeveloperTools: 'never'");
    expect(initRes.text).toContain('agent: { disabled: true }');
    expect(initRes.text).toContain('withDefaultFonts: false');
    expect(initRes.text).toContain('telemetry: false');
    expect(initRes.text).not.toContain('proxyUrl');

    const assetRes = await request(app).get('/api-docs/assets/standalone.js').expect(200);
    expect(assetRes.headers['content-type']).toContain('javascript');
    expect(Number(assetRes.headers['content-length'])).toBeGreaterThan(1_000_000);
  });

  it('fora de produção monta sem a flag (semântica atual preservada)', async () => {
    mockEnv.NODE_ENV = 'development';
    mockEnv.EXPOSE_API_DOCS = false;
    const app = buildApp();

    await request(app).get('/api-docs').expect(200);
    await request(app).get('/api-docs/openapi.yaml').expect(200);
  });

  it('YAML ausente: fail-soft, loga warn e nenhuma rota responde 200', async () => {
    const emptyDir = mkdtempSync(path.join(tmpdir(), 'api-docs-sem-yaml-'));
    vi.spyOn(process, 'cwd').mockReturnValue(emptyDir);
    const app = buildApp();

    expect(warnMock).toHaveBeenCalled();
    vi.restoreAllMocks();
    await request(app).get('/api-docs').expect(404);
    await request(app).get('/api-docs/openapi.yaml').expect(404);
  });
});
