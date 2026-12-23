import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error módulo .mjs sem tipos
import { scanContent, scanTree } from '../../../scripts/ci/check-tenant-fallback-gate.mjs';

const REPO_ROOT = path.resolve(__dirname, '../../..');

describe('check-tenant-fallback-gate (H70 org_default)', () => {
  const tempRoots: string[] = [];

  afterEach(() => {
    for (const root of tempRoots.splice(0)) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  function fixtureTree(files: Record<string, string>): string {
    const root = mkdtempSync(path.join(tmpdir(), 'tenant-gate-'));
    tempRoots.push(root);
    for (const dir of ['src/features/intelligence', 'src/lib/voice-runtime']) {
      mkdirSync(path.join(root, dir), { recursive: true });
    }
    for (const [rel, content] of Object.entries(files)) {
      const abs = path.join(root, rel);
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, content);
    }
    return root;
  }

  it('árvore real limpa: nenhum org_default/getTenantId() || em produção', () => {
    expect(scanTree(REPO_ROOT)).toEqual([]);
  });

  it('fixture com org_default em produção falha com arquivo:linha', () => {
    const root = fixtureTree({
      'src/features/intelligence/agents/supervisor.agent.ts':
        "const orgId = options?.organizationId || 'org_default';\n",
    });
    const violations = scanTree(root);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      file: 'src/features/intelligence/agents/supervisor.agent.ts',
      line: 1,
      pattern: 'org_default',
    });
  });

  it('fixture com getTenantId() || fallback em produção falha', () => {
    const root = fixtureTree({
      'src/lib/voice-runtime/tool.ts':
        'const organizationId = getTenantId() || explicitOrgId;\n',
    });
    const violations = scanTree(root);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      file: 'src/lib/voice-runtime/tool.ts',
      line: 1,
      pattern: 'getTenantId() || fallback',
    });
  });

  it('teste legítimo citando o padrão não gera falso positivo', () => {
    const root = fixtureTree({
      'src/features/intelligence/agents/__tests__/supervisor.test.ts':
        "expect(result.organizationId).not.toBe('org_default');\n",
      'src/lib/voice-runtime/session.test.ts':
        "const org = getTenantId() || 'org_default';\n",
      'src/features/intelligence/tools/ok.ts':
        'const organizationId = getTenantId();\nif (!organizationId) throw new Error("sem tenant");\n',
    });
    expect(scanTree(root)).toEqual([]);
  });

  it('scanContent aponta linha e padrão de cada violação', () => {
    const violations = scanContent(
      "const a = getTenantId();\nconst b = getTenantId() || outro;\nconst c = 'org_default';\n",
    );
    expect(violations.map((v: { line: number }) => v.line)).toEqual([2, 3]);
  });
});
