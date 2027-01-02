import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Inventário C52 (#201): baseline só entra/sai com evidência. Este guard
// reprova snapshot órfão (sem cenário), ausente (cenário sem baseline —
// updateSnapshots:'none' já reprova no Playwright, aqui reprova antes, no
// unitário) e PNG inválido/largura fora do viewport. Não aprova pixel:
// divergência visual continua exigindo inspeção expected/actual/diff.
const SCREENS = [
  'login',
  'dashboard',
  'workspace',
  'crm',
  'prospect',
  'intelligence',
  'analytics',
  'integrations',
  'calendar',
  'automations',
  'admin-module-access',
] as const;
const THEMES = ['light', 'dark'] as const;
const VIEWPORTS = { desktop: 1440, laptop: 1366, tablet: 768, mobile: 390 } as const;

function pngWidth(path: string): number {
  const header = readFileSync(path).subarray(0, 24);
  expect(header.subarray(0, 8)).toEqual(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  return header.readUInt32BE(16);
}

describe('inventário de baselines visuais (C52/#201)', () => {
  it('visual-regression: exatamente 11 telas × 2 temas × 4 viewports, sem órfão/ausente', () => {
    const dir = join(process.cwd(), 'visual-regression/baselines/visual.spec.ts');
    const expected = SCREENS.flatMap((screen) =>
      THEMES.flatMap((theme) =>
        Object.keys(VIEWPORTS).map((viewport) => `${screen}-${theme}-${viewport}-linux.png`),
      ),
    ).sort();
    expect(readdirSync(dir).sort()).toEqual(expected);
    for (const file of expected) {
      const viewport = Object.keys(VIEWPORTS).find((v) => file.includes(`-${v}-linux`)) as
        keyof typeof VIEWPORTS;
      expect(pngWidth(join(dir, file)), file).toBe(VIEWPORTS[viewport]);
    }
  });

  it('tests/e2e/visual.spec: exatamente 5 cenários × linux/win32, sem órfão/ausente', () => {
    const dir = join(process.cwd(), 'tests/e2e/visual.spec.ts-snapshots');
    const scenarios = [
      'dashboard-light',
      'dashboard-dark',
      'crm-board-light',
      'crm-board-dark',
      'contact-form-light',
    ];
    const expected = scenarios
      .flatMap((s) => ['linux', 'win32'].map((p) => `${s}-chromium-${p}.png`))
      .sort();
    expect(readdirSync(dir).sort()).toEqual(expected);
    for (const file of expected) expect(pngWidth(join(dir, file)), file).toBe(1280);
  });
});
