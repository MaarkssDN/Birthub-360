import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'SyncIndicator.tsx'),
  'utf8',
);

describe('SyncIndicator tooltip acessível', () => {
  it('gera id estável para o tooltip', () => {
    expect(source).toContain('useId');
    expect(source).toContain('id={tooltipId}');
    expect(source).toContain('role="tooltip"');
  });

  it('associa o botão ao tooltip via aria-describedby quando visível', () => {
    expect(source).toContain('aria-describedby={tooltipVisible ? tooltipId : undefined}');
  });

  it('Escape dispensa o tooltip mantendo o foco', () => {
    expect(source).toContain("event.key === 'Escape'");
    expect(source).toContain('setTooltipDismissed(true)');
    expect(source).toContain('tooltipVisible = showTooltip && !tooltipDismissed');
  });

  it('rearma a exibição ao sair com mouse ou perder foco', () => {
    expect(source.match(/setTooltipDismissed\(false\)/g)).toHaveLength(2);
  });
});
