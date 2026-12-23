import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('widgets fixos inferiores respeitam safe-area (id4403)', () => {
  it.each([
    ['src/components/layout/AssistantsDock.tsx', '1rem'],
    ['src/components/ui/ModuleAgentWidget.tsx', '1rem'],
    ['src/components/ui/VoiceCommandWidget.tsx', '1rem'],
    ['src/components/ui/Toaster.tsx', '1.5rem'],
  ])('%s usa bottom calc com safe-area-inset-bottom', (file, base) => {
    expect(read(file)).toContain(
      `bottom-[calc(${base}+env(safe-area-inset-bottom,0px))]`,
    );
  });

  it('nenhum dos quatro mantém bottom fixo sem safe-area', () => {
    for (const file of [
      'src/components/layout/AssistantsDock.tsx',
      'src/components/ui/ModuleAgentWidget.tsx',
      'src/components/ui/VoiceCommandWidget.tsx',
      'src/components/ui/Toaster.tsx',
    ]) {
      expect(read(file)).not.toMatch(/fixed bottom-(4|6)\b/);
    }
  });
});
