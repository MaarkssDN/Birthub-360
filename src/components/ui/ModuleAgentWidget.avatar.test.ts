import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync('src/components/ui/ModuleAgentWidget.tsx', 'utf8');

describe('ModuleAgentWidget avatar decorativo (id4146)', () => {
  it('avatar nao repete agent.ariaLabel como alt', () => {
    expect(src).not.toContain('alt={agent.ariaLabel}');
  });
  it('dois avatares decorativos com alt vazio e aria-hidden', () => {
    expect(src.match(/alt=""\s*\n\s*aria-hidden="true"/g)).toHaveLength(2);
  });
  it('Sparkles adjacentes ao nome sao aria-hidden', () => {
    expect(src.match(/<Sparkles[^>]*aria-hidden="true" \/>/g)).toHaveLength(2);
  });
});
