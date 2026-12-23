import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const hub = readFileSync(join(here, 'SocialSellingHub.tsx'), 'utf8');
const wizard = readFileSync(join(here, '../../onboarding/components/SetupWizard.tsx'), 'utf8');

describe('skip link + landmark main nas rotas fora do shell (Noa 31)', () => {
  it('/social-selling renderiza SkipLink antes do main focável', () => {
    expect(hub).toContain('<SkipLink />');
    expect(hub).toContain('<main');
    expect(hub).toContain('id="main-content"');
    expect(hub).toContain('tabIndex={-1}');
    expect(hub.indexOf('<SkipLink />')).toBeLessThan(hub.indexOf('<main'));
    expect(hub.match(/<main/g)).toHaveLength(1);
  });

  it('/setup renderiza SkipLink antes do main focável', () => {
    expect(wizard).toContain('<SkipLink />');
    expect(wizard).toContain('<main id="main-content" tabIndex={-1}');
    expect(wizard.indexOf('<SkipLink />')).toBeLessThan(wizard.indexOf('<main'));
    expect(wizard.match(/<main/g)).toHaveLength(1);
  });
});
