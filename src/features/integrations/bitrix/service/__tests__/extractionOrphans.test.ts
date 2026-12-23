import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type OrphanRunRow,
  type OrphanSweepDeps,
  runExtractionOrphanSweep,
} from '../extractionOrphans.js';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const NOW = new Date('2026-12-18T12:00:00.000Z');
const OLD = new Date(NOW.getTime() - 60 * 24 * 60 * 60 * 1000);
const ORG = 'clorgconhecida00000001';
const ORG_GONE = 'clorgremovida000000001';

let root: string;
let outside: string;

async function writeOld(filePath: string, content = 'pii'): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
  await fs.utimes(filePath, OLD, OLD);
  // Idade do conjunto inclui mtime dos dirs: envelhece os ancestrais até a raiz da fixture.
  let dir = path.dirname(filePath);
  while (dir.startsWith(root) && dir !== root) {
    await fs.utimes(dir, OLD, OLD);
    dir = path.dirname(dir);
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.lstat(target);
    return true;
  } catch {
    return false;
  }
}

function deps(overrides: Partial<OrphanSweepDeps> = {}): OrphanSweepDeps {
  return {
    enabled: true,
    dryRun: true,
    storageRoot: root,
    retentionDays: 45,
    now: NOW,
    listOrganizationIds: async () => [ORG],
    listRuns: async () => [],
    ...overrides,
  };
}

function row(id: string, status: string, purgedAt: Date | null = null): OrphanRunRow {
  return { id, status, purgedAt };
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'orphans-'));
  outside = await fs.mkdtemp(path.join(os.tmpdir(), 'orphans-outside-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});

describe('runExtractionOrphanSweep — DSP-H50-SPOOL-ORFAOS-EXEC-20261218', () => {
  it('flag desligada: zero leitura de disco/banco', async () => {
    const listOrganizationIds = vi.fn(async () => [ORG]);
    const result = await runExtractionOrphanSweep(
      deps({ enabled: false, storageRoot: path.join(root, 'nao-existe'), listOrganizationIds }),
    );
    expect(result).toMatchObject({ enabled: false, removed: 0, wouldRemove: 0 });
    expect(listOrganizationIds).not.toHaveBeenCalled();
  });

  it('dry-run (default): reporta A/B/C sem apagar nada nem auditar', async () => {
    await writeOld(path.join(root, ORG_GONE, 'clrunorfao00000000001', 'spool', 'leads.jsonl'));
    await writeOld(path.join(root, ORG, 'clrunexpurgada0000001', 'leads.csv'));
    await writeOld(path.join(root, ORG, 'clrunterminal00000001', 'spool', 'leads.jsonl'));
    await writeOld(
      path.join(root, ORG, 'clrunterminal00000001', 'spool', 'leads.jsonl.truncate-tmp'),
    );
    const auditRemoval = vi.fn(async () => {});

    const result = await runExtractionOrphanSweep(
      deps({
        dryRun: undefined,
        auditRemoval,
        listRuns: async () => [
          row('clrunexpurgada0000001', 'completed', OLD),
          row('clrunterminal00000001', 'completed'),
        ],
      }),
    );

    expect(result.dryRun).toBe(true);
    expect(result.wouldRemove).toBe(3);
    expect(result.removed).toBe(0);
    expect(result.findings.map((f) => f.orphanClass).sort()).toEqual(['A', 'B', 'C']);
    expect(await exists(path.join(root, ORG_GONE))).toBe(true);
    expect(
      await exists(path.join(root, ORG, 'clrunterminal00000001', 'spool', 'leads.jsonl')),
    ).toBe(true);
    expect(auditRemoval).not.toHaveBeenCalled();
  });

  it('remoção real: A/B somem, C some sem tocar spool válido, D e E intactos, symlink não seguido', async () => {
    await writeOld(path.join(root, ORG, 'clrunsemlinha00000001', 'leads.csv'));
    await writeOld(path.join(root, ORG, 'clrunexpurgada0000001', 'leads.csv'));
    const terminalSpool = path.join(root, ORG, 'clrunterminal00000001', 'spool', 'leads.jsonl');
    await writeOld(terminalSpool);
    await writeOld(`${terminalSpool}.truncate-tmp`);
    await writeOld(path.join(root, ORG, 'clrunrodando000000001', 'spool', 'leads.jsonl'));
    await writeOld(path.join(root, 'arquivo-solto.txt'));
    const outsideFile = path.join(outside, 'segredo.txt');
    await fs.writeFile(outsideFile, 'fora');
    await fs.symlink(outside, path.join(root, ORG, 'cllinkplantado0000001'));
    const auditRemoval = vi.fn(async () => {});

    const result = await runExtractionOrphanSweep(
      deps({
        dryRun: false,
        auditRemoval,
        listRuns: async () => [
          row('clrunexpurgada0000001', 'completed', OLD),
          row('clrunterminal00000001', 'completed'),
          row('clrunrodando000000001', 'running'),
        ],
      }),
    );

    expect(result.removed).toBe(3);
    expect(result.stuckRuns).toBe(1);
    expect(result.nonConforming).toBe(2);
    expect(await exists(path.join(root, ORG, 'clrunsemlinha00000001'))).toBe(false);
    expect(await exists(path.join(root, ORG, 'clrunexpurgada0000001'))).toBe(false);
    expect(await exists(`${terminalSpool}.truncate-tmp`)).toBe(false);
    expect(await exists(terminalSpool)).toBe(true);
    expect(await exists(path.join(root, ORG, 'clrunrodando000000001'))).toBe(true);
    expect(await exists(path.join(root, 'arquivo-solto.txt'))).toBe(true);
    expect(await exists(outsideFile)).toBe(true);
    expect(auditRemoval).toHaveBeenCalledTimes(3);
  });

  it('classe C reconhece temp com sufixo único pid-uuid e ignora sufixo fora do formato', async () => {
    const spool = path.join(root, ORG, 'clrunterminal00000001', 'spool', 'leads.jsonl');
    await writeOld(spool);
    const uniqueTmp = `${spool}.truncate-tmp-12345-123e4567-e89b-12d3-a456-426614174000`;
    const decoy = `${spool}.truncate-tmp-malicioso`;
    await writeOld(uniqueTmp);
    await writeOld(decoy);

    const result = await runExtractionOrphanSweep(
      deps({
        dryRun: false,
        listRuns: async () => [row('clrunterminal00000001', 'completed')],
      }),
    );

    expect(result.removed).toBe(1);
    expect(result.findings).toMatchObject([{ orphanClass: 'C', action: 'removed' }]);
    expect(await exists(uniqueTmp)).toBe(false);
    expect(await exists(decoy)).toBe(true);
    expect(await exists(spool)).toBe(true);
  });

  it('órfão jovem (mtime recente dentro do dir) é preservado', async () => {
    const runDir = path.join(root, ORG_GONE, 'clrunjovem00000000001');
    await writeOld(path.join(runDir, 'leads.csv'));
    // Escrita recente num arquivo renova a idade do conjunto, mesmo com dir antigo.
    await fs.writeFile(path.join(runDir, 'novo.csv'), 'recente');

    const result = await runExtractionOrphanSweep(deps({ dryRun: false }));

    expect(result).toMatchObject({ removed: 0, preservedYoung: 1 });
    expect(await exists(runDir)).toBe(true);
  });

  it('teto por varredura: excedente fica deferred para a próxima', async () => {
    await writeOld(path.join(root, ORG_GONE, 'clrunorfao10000000001', 'a.csv'));
    await writeOld(path.join(root, ORG_GONE, 'clrunorfao20000000001', 'b.csv'));

    const result = await runExtractionOrphanSweep(deps({ dryRun: false, batchSize: 1 }));

    expect(result).toMatchObject({ removed: 1, deferred: 1 });
  });

  it('nome fora do padrão é classe E e nunca removido', async () => {
    await writeOld(path.join(root, ORG, '..dots', 'leads.csv'));
    await writeOld(path.join(root, ORG, 'curto', 'leads.csv'));

    const result = await runExtractionOrphanSweep(deps({ dryRun: false }));

    expect(result).toMatchObject({ removed: 0, nonConforming: 2 });
    expect(await exists(path.join(root, ORG, 'curto'))).toBe(true);
  });

  it('raiz inexistente é no-op', async () => {
    const result = await runExtractionOrphanSweep(
      deps({ storageRoot: path.join(root, 'nao-existe') }),
    );
    expect(result).toMatchObject({ enabled: true, scannedRuns: 0, errors: 0 });
  });
});
