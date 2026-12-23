import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync('src/features/lgpd/pages/DsrRequestForm.tsx', 'utf8');

describe('DSR preferred channel radios (id4393)', () => {
  it('labels provide a 44px touch target', () => {
    expect(src.match(/min-h-11 cursor-pointer items-center/g)).toHaveLength(2);
  });
  it('radios use brand accent and visible focus ring', () => {
    expect(src.match(/accent-brand focus-visible:outline-none focus-visible:ring-2/g)).toHaveLength(2);
  });
  it('hint is described by the fieldset', () => {
    expect(src).toContain('aria-describedby="dsr-preferred-channel-hint"');
    expect(src).toContain('id="dsr-preferred-channel-hint"');
  });
});
