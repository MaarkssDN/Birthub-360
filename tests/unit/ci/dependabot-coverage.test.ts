// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// C19 — Dependabot além da raiz. Antes só o npm da raiz era atualizado;
// landing/, agente-codigo-local/, as actions pinadas e os Dockerfile
// ficavam sem atualização automática de segurança. Este teste falha se
// algum manifesto real voltar a ficar descoberto ou se o limite
// anti-inundação de PRs for removido (fila de PRs já saturada).

const config = readFileSync('.github/dependabot.yml', 'utf8');

function entries(): Array<{ ecosystem: string; directory: string }> {
  const found: Array<{ ecosystem: string; directory: string }> = [];
  const pattern =
    /package-ecosystem:\s*"([^"]+)"\s*\n\s*directory:\s*"([^"]+)"/g;
  for (const match of config.matchAll(pattern)) {
    found.push({ ecosystem: match[1], directory: match[2] });
  }
  return found;
}

describe('.github/dependabot.yml — cobertura C19', () => {
  it('cobre os três package.json reais do repositório', () => {
    const npm = entries()
      .filter((e) => e.ecosystem === 'npm')
      .map((e) => e.directory)
      .sort();
    expect(npm).toEqual(['/', '/agente-codigo-local', '/landing']);
  });

  it('cobre github-actions e os dois Dockerfile reais', () => {
    const all = entries();
    expect(all).toContainEqual({ ecosystem: 'github-actions', directory: '/' });
    const docker = all
      .filter((e) => e.ecosystem === 'docker')
      .map((e) => e.directory)
      .sort();
    expect(docker).toEqual(['/', '/docker/postgres']);
  });

  it('não duplica ecossistema+diretório', () => {
    const keys = entries().map((e) => `${e.ecosystem}:${e.directory}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('todo ecossistema tem limite de PRs abertos (anti-inundação)', () => {
    const limits = config.match(/open-pull-requests-limit:\s*(\d+)/g) ?? [];
    expect(limits.length).toBe(entries().length);
    for (const limit of limits) {
      const value = Number(limit.split(':')[1]);
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThanOrEqual(5);
    }
  });

  it('ignora a dependência local file:.. nos subprojetos', () => {
    const ignores = config.match(/dependency-name:\s*"react-example"/g) ?? [];
    expect(ignores.length).toBe(2);
  });
});
