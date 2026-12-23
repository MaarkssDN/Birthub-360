import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Gaps id3734 (subconjunto 4, restantes): erro inline condicional sem
// anúncio para tecnologia assistiva. Erro usa role="alert" (aria-live
// assertivo implícito).
const cases: Array<[string, string]> = [
  [
    'src/features/settings/components/LearningProfilePanel.tsx',
    '<div role="alert" className="p-3 bg-danger/10 border border-danger/30 text-danger-active',
  ],
  [
    'src/features/social-selling/components/ApproachGeneratorCard.tsx',
    '<div role="alert" className="p-3 bg-danger/10 border border-danger/30 rounded-xl text-xs text-danger',
  ],
  [
    'src/features/voice-hub/components/AgentForm.tsx',
    '<div role="alert" className="bg-red-50 dark:bg-red-900/30 text-red-600',
  ],
  [
    'src/features/voice-hub/pages/Login.tsx',
    '<div role="alert" className="mb-4 p-3 bg-red-50 text-red-600',
  ],
  [
    'src/features/voice-hub/pages/Register.tsx',
    '<div role="alert" className="mb-4 p-3 bg-red-50 text-red-600',
  ],
  [
    'src/features/voice-hub/pages/Dashboard/Admin.tsx',
    '<div role="alert" className="px-3 py-1 bg-yellow-100 text-yellow-800',
  ],
];

describe('aria-live em erro inline restante (id3734 subconjunto 4)', () => {
  it.each(cases)('%s anuncia o erro com role alert', (file, snippet) => {
    expect(readFileSync(file, 'utf8')).toContain(snippet);
  });
});
