import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// FIX-AUTH-21: src/lib/auth/README.md é o mapa de políticas para quem opera
// ou audita. Este guarda falha se um módulo da pasta sumir do mapa, se uma
// regra vigente deixar de estar documentada ou se algo parecido com segredo
// entrar no README. Ressalva de governança: tests/ é do Agente 08; arquivo
// criado por critério expresso da FIX-AUTH-21, para ciência/G4.

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const readme = readFileSync(path.join(REPO_ROOT, 'src/lib/auth/README.md'), 'utf8');

describe('README de auth — mapa de políticas (FIX-AUTH-21)', () => {
  it('cita cada módulo de src/lib/auth', () => {
    const modules = readdirSync(path.join(REPO_ROOT, 'src/lib/auth')).filter((name) =>
      name.endsWith('.ts'),
    );
    expect(modules.length).toBeGreaterThan(0);
    for (const name of modules) {
      expect(readme, `${name} deveria estar no mapa`).toContain(name);
    }
  });

  it('documenta valores e regras vigentes', () => {
    for (const phrase of [
      '8–128 caracteres',
      'Argon2id',
      '7 dias',
      'INVALID_EMAIL_OR_PASSWORD',
      'falha o boot',
      'obrigatório em produção',
      'MFA/2FA não existe',
      'não tem teto absoluto',
      'decisão Marcelo/produto',
    ]) {
      expect(readme, `README deveria conter: ${phrase}`).toContain(phrase);
    }
  });

  // FIX-AUTH-22: o mapa de testes cita cada arquivo de __tests__/ e a
  // contagem de casos bate com o código — arquivo novo ou caso a mais sem
  // atualizar o README reprova aqui.
  it('mapa de testes cobre cada arquivo de __tests__ com a contagem real', () => {
    const testFiles = readdirSync(path.join(REPO_ROOT, 'src/lib/auth/__tests__')).filter((name) =>
      name.endsWith('.test.ts'),
    );
    expect(testFiles.length).toBeGreaterThan(0);
    let total = 0;
    for (const name of testFiles) {
      const source = readFileSync(path.join(REPO_ROOT, 'src/lib/auth/__tests__', name), 'utf8');
      // Casos executados: it/test diretos + linhas de cada it.each([...]).
      let cases = (source.match(/^\s*(it|test)\(/gm) ?? []).length;
      for (const block of source.matchAll(/(?:it|test)\.each\(\[([\s\S]*?)\]\)/g)) {
        cases += (block[1].match(/^\s*\[/gm) ?? []).length;
      }
      total += cases;
      expect(readme, `${name} deveria estar no mapa de testes`).toContain(name);
      const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(readme, `${name} deveria declarar ${cases} casos`).toMatch(
        new RegExp(`\\|\\s*\`${escapedName}\`\\s*\\|\\s*${cases}\\s*\\|`),
      );
    }
    expect(readme).toContain(`${testFiles.length} arquivos, ${total} casos executados`);
  });

  it('não contém padrão de segredo', () => {
    expect(readme).not.toMatch(/(secret|password|token)\s*[:=]\s*['"][^'"]{8,}['"]/i);
    expect(readme).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
  });
});
