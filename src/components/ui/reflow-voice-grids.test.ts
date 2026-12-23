import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('reflow 320px — VoiceCommandWidget e grids voice-hub (id4136)', () => {
  it('limita o painel w-80 à viewport com margem', () => {
    const src = read('src/components/ui/VoiceCommandWidget.tsx');
    expect(src).toContain('w-80 max-w-[calc(100vw-2rem)]');
  });

  it('empilha o LiveSupervisor abaixo de lg e as métricas abaixo de sm', () => {
    const src = read('src/features/voice-hub/components/LiveSupervisor/LiveSupervisor.tsx');
    expect(src).toContain('grid grid-cols-1 lg:grid-cols-12');
    expect(src).toContain('col-span-1 lg:col-span-8');
    expect(src).toContain('col-span-1 lg:col-span-4');
    expect(src).toContain('grid grid-cols-1 sm:grid-cols-3');
    expect(src).not.toContain('grid grid-cols-12');
  });

  it('dá breakpoints aos grids de 4 colunas de Analytics e overview', () => {
    expect(read('src/features/voice-hub/pages/Dashboard/Analytics.tsx')).toContain(
      'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
    );
    expect(read('src/features/voice-hub/pages/Dashboard/overviewSections.tsx')).toContain(
      'grid grid-cols-2 sm:grid-cols-4',
    );
  });
});
