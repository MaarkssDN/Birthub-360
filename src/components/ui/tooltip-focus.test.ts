import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) =>
  readFileSync(join(process.cwd(), 'src/components/ui', file), 'utf8');

const cases = [
  ['BugReportButton.tsx', 'bug-report-tooltip'],
  ['CopilotTrigger.tsx', 'copilot-trigger-tooltip'],
  ['VoiceCommandWidget.tsx', 'voice-command-tooltip'],
] as const;

describe('tooltips custom — visíveis por foco de teclado (id3739)', () => {
  it.each(cases)('%s: tooltip com id/role, descrito pelo botão e visível no foco', (file, id) => {
    const source = read(file);
    expect(source).toContain(`id="${id}"`);
    expect(source).toContain('role="tooltip"');
    expect(source).toContain(`aria-describedby="${id}"`);
    expect(source).toContain('group-hover:opacity-100 group-focus-within:opacity-100');
  });

  it('CopilotTrigger: tooltip não é recortado por overflow-hidden do botão', () => {
    expect(read('CopilotTrigger.tsx')).not.toContain('overflow-hidden');
  });
});
