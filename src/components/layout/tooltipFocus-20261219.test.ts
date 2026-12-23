import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

describe('tooltip com focus/Escape (Mia 35)', () => {
  it('SyncIndicator: hover e foco abrem, Escape fecha, describedby liga o tooltip', () => {
    const src = read('./SyncIndicator.tsx');
    expect(src).toContain('onMouseEnter={() => setShowTooltip(true)}');
    expect(src).toContain('onFocus={() => setShowTooltip(true)}');
    expect(src).toContain("e.key === 'Escape'");
    expect(src).toContain('aria-describedby={showTooltip ? tooltipId : undefined}');
    expect(src).toContain('id={tooltipId}');
    expect(src).toContain('role="tooltip"');
  });
  it('Tooltip canônico segue com hover+focus+dismiss', () => {
    const src = read('../ui/Tooltip.tsx');
    expect(src).toContain('useHover');
    expect(src).toContain('useFocus');
    expect(src).toContain('useDismiss');
  });
});
