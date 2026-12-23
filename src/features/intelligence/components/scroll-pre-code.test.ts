import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const files: Array<[string, number]> = [
  ['src/features/intelligence/components/AISuiteHub.tsx', 1],
  ['src/features/intelligence/components/AutomationGuide.tsx', 1],
  ['src/features/intelligence/components/RobustScriptGenerator.tsx', 1],
  ['src/features/intelligence/components/SuperagentCreator.tsx', 1],
  ['src/features/lgpd/components/DataSubjectRights.tsx', 1],
  ['src/features/predictability/components/ForecastHub.tsx', 1],
  ['src/features/voice-hub/pages/Dashboard/Developers.tsx', 2],
  ['src/features/voice-hub/components/ErrorBoundary.tsx', 1],
  ['src/features/voice-hub/components/design-system/ErrorBoundary.tsx', 1],
  ['src/features/voice-hub/pages/Dashboard/Observability.tsx', 1],
];

describe('scroll focável pre/code id4090', () => {
  it('os 11 contêineres overflow-x-auto são focáveis e nomeados', () => {
    let count = 0;
    for (const [f, expected] of files) {
      const src = readFileSync(f, 'utf8');
      const matches =
        src.match(/overflow-x-auto[^>]*tabIndex=\{0\} role="group" aria-label="[^"]+"/g) ?? [];
      count += matches.length;
      expect(matches.length, f).toBe(expected);
    }
    expect(count).toBe(11);
  });
});
