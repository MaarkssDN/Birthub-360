import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const login = readFileSync(join(here, 'Landing360Login.tsx'), 'utf8');
const dossier = readFileSync(join(here, 'Landing360LoginDossier.tsx'), 'utf8');

describe('h1 único acessível na tela de login', () => {
  it('cockpit de autenticação tem exatamente um h1', () => {
    expect(login.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(login).toContain('Acessar o Command Center');
  });

  it('dossiê desktop-only não declara h1 (mobile não fica sem h1)', () => {
    expect(dossier).not.toMatch(/<h1[\s>]/);
    expect(dossier).toContain('hidden lg:flex');
  });
});
