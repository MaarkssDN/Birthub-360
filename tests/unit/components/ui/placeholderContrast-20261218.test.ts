import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('placeholder contrast (components/ui)', () => {
  it('ModuleAgentWidget placeholder alpha >= 60 (~6.8:1 on dark surface)', () => {
    const s = read('src/components/ui/ModuleAgentWidget.tsx');
    expect(s).toContain('placeholder-[#F8F9FF]/60');
    expect(s).not.toMatch(/placeholder-\[#F8F9FF\]\/(?:[0-4]\d|5[0-9])\b/);
  });
  it('sign-in inputs declare placeholder color (gray-500 ~4.8:1 on white)', () => {
    const s = read('src/components/ui/sign-in-page.tsx');
    expect(s.match(/placeholder:text-gray-500/g)).toHaveLength(2);
  });
  it('canonical controls keep placeholder:text-ink-2 (~7.6:1 on white)', () => {
    for (const f of ['Input.tsx','Textarea.tsx','v2/Input.tsx','CyberInput.tsx','CommandPalette.tsx']) {
      expect(read(`src/components/ui/${f}`)).toContain('placeholder:text-ink-2');
    }
  });
});
