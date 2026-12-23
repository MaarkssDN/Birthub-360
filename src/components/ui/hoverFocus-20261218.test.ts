import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('hover tem equivalente de foco (Mia 35)', () => {
  it('tooltips revelados no hover também no foco', () => {
    expect(read('./BugReportButton.tsx')).toContain('group-focus-visible:opacity-100');
    expect(read('./CopilotTrigger.tsx')).toContain('group-focus-visible:opacity-100');
    expect(read('./VoiceCommandWidget.tsx')).toContain('group-focus-within:opacity-100');
  });
  it('estados hover via mouse também via foco/blur', () => {
    expect(read('./ModuleAgentWidget.tsx')).toContain('onFocus={() => setIsHovered(true)}');
    expect(read('../../features/landing/components/CinematicFX.tsx')).toContain('onFocus={() => setHoveredIdx(i)}');
  });
});
