import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error módulo .mjs sem tipos
import { bpeTokens, estimateTokens, measure, renderEager } from '../../../scripts/ci/check-skill-budget.mjs';
// @ts-expect-error módulo .mjs sem tipos
import { actionable, scanUnicode, severityOf } from '../../../scripts/ci/check-unicode-safety.mjs';
// @ts-expect-error módulo .mjs sem tipos
import { diffAgainstBaseline, scanPersonalPaths } from '../../../scripts/ci/validate-no-personal-paths.mjs';
// @ts-expect-error módulo .mjs sem tipos
import { checkSkills, checkTriggers, findSkillRefs, validate } from '../../../scripts/ci/validate-catalog-references.mjs';
// @ts-expect-error módulo .mjs sem tipos
import { parseFrontmatter } from '../../../scripts/ci/lib/skill-catalog.mjs';

const REPO = join(__dirname, '..', '..', '..');

describe('ONDA-046 · check-unicode-safety', () => {
  it('texto limpo (acentos PT-BR, emoji simples) não gera achado', () => {
    expect(scanUnicode('Olá, coração — ação ✓ 😀\nlinha 2')).toEqual([]);
  });
  it('detecta zero-width, BiDi override e tag characters com posição', () => {
    const f = scanUnicode(`ok\nabc\u200Bdef \u202Eoops \u{E0041}`);
    expect(f.map((x: { category: string }) => x.category)).toEqual([
      'zero-width/marca-direcional',
      'bidi-embedding/override',
      'tag-characters',
    ]);
    expect(f[0]).toMatchObject({ line: 2, col: 4, codePoint: 'U+200B' });
  });
  it('BOM no início é aceito; BOM no meio é achado', () => {
    expect(scanUnicode('\uFEFFtexto')).toEqual([]);
    expect(scanUnicode('texto\uFEFFx')).toHaveLength(1);
  });
  it('soft-hyphen é info e allowlist é por linha (outra linha do mesmo arquivo continua acionável)', () => {
    expect(severityOf('soft-hyphen')).toBe('info');
    const tours = '.agents/skills/exploratory-testing/references/tours.md';
    const list = [
      { file: 'a.md', line: 1, category: 'soft-hyphen' },
      { file: tours, line: 192, category: 'bidi-embedding/override' },
      { file: tours, line: 5, category: 'zero-width/marca-direcional' },
      { file: 'b.md', line: 3, category: 'bidi-embedding/override' },
    ];
    expect(actionable(list)).toEqual([
      { file: tours, line: 5, category: 'zero-width/marca-direcional' },
      { file: 'b.md', line: 3, category: 'bidi-embedding/override' },
    ]);
  });
  it('detecta as faixas ampliadas (variation selector suplementar, hangul filler, U+206E) e aceita emoji com U+FE0F', () => {
    const f = scanUnicode(`a\u{E0100}b\u3164c\u206Ed`);
    expect(f.map((i: { codePoint: string }) => i.codePoint)).toEqual(['U+E0100', 'U+3164', 'U+206E']);
    expect(scanUnicode(`\u{1F6E1}\uFE0F ok \u2696\uFE0F`)).toEqual([]);
  });
});

describe('ONDA-046 · validate-no-personal-paths', () => {
  it('detecta caminhos pessoais Windows, macOS e Linux', () => {
    const f = scanPersonalPaths('a C:\\Users\\Fulano\\x\nb /Users/ciclano/y\nc /home/beltrano/z');
    expect(f.map((x: { user: string }) => x.user)).toEqual(['Fulano', 'ciclano', 'beltrano']);
  });
  it('aceita placeholders e usuário público', () => {
    expect(
      scanPersonalPaths('C:\\Users\\<user>\\x ~/x %USERPROFILE% C:\\Users\\Public\\x /home/user/x C:\\Users\\%USER%\\x'),
    ).toEqual([]);
  });
  it('baseline: só contagem acima do baseline é novo', () => {
    expect(diffAgainstBaseline({ 'a.md': 2, 'b.md': 1 }, { 'a.md': 2 })).toEqual([{ file: 'b.md', count: 1, baseline: 0 }]);
    expect(diffAgainstBaseline({ 'a.md': 2 }, { 'a.md': 3 })).toEqual([]);
  });
});

describe('ONDA-046 · validate-catalog-references', () => {
  it('lê frontmatter simples, entre aspas, folded e multilinha', () => {
    expect(parseFrontmatter('---\nname: a\ndescription: "x y"\n---').description).toBe('x y');
    expect(parseFrontmatter('---\nname: a\ndescription: >-\n  um\n  dois\n---').description).toBe('um dois');
    expect(parseFrontmatter('---\nname: a\ndescription:\n  um\n  dois\n---').description).toBe('um dois');
    expect(parseFrontmatter('sem frontmatter')).toEqual({ name: null, description: '' });
  });
  it('apontamentos de skills inválidas: sem descrição e nome ≠ diretório', () => {
    const issues = checkSkills([
      { id: 'ok', name: 'ok', description: 'd', file: 'f' },
      { id: 'x', name: 'x', description: '', file: 'f' },
      { id: 'y', name: 'z', description: 'd', file: 'f' },
    ]);
    expect(issues.map((i: { kind: string }) => i.kind)).toEqual(['sem-description', 'name-diferente-do-diretorio']);
  });
  it('referências a skills são extraídas sem duplicar', () => {
    expect(findSkillRefs('.agents/skills/a-b e .claude/skills/c e .agents/skills/a-b')).toEqual(['a-b', 'c']);
  });
  it('triggers: skill sem grupo, só catch-all e regex inválida', () => {
    const t = {
      groups: [
        { id: 'g', idPatterns: ['^a-', '('] },
        { id: 'geral', catchAll: true, idPatterns: ['^z-'] },
      ],
    };
    const r = checkTriggers(t, ['a-1', 'z-1', 'q-1']);
    expect(r.unrouted).toEqual(['q-1']);
    expect(r.onlyCatchAll).toEqual(['z-1']);
    expect(r.invalidPatterns).toEqual([{ group: 'g', pattern: '(' }]);
  });
  it('catálogo real do repositório: 0 problemas, nenhuma skill sem roteamento', () => {
    const r = validate(REPO);
    expect(r.issues).toEqual([]);
    expect(r.skills).toBeGreaterThan(400);
    expect(r.onlyCatchAll).toBe(0);
  });
});

describe('ONDA-046 · check-skill-budget (lean@1)', () => {
  it('estimativa chars/4 e BPE opcional', () => {
    expect(estimateTokens('abcdefgh')).toBe(2);
    const b = bpeTokens('olá mundo');
    expect(b === null || b > 0).toBe(true);
  });
  it('lean@1 real respeita o orçamento de 3.000 tokens, sem skill eager ausente e sem remoções', () => {
    const r = measure(REPO, 'lean@1');
    expect(r.lean.tokensEst).toBeLessThanOrEqual(3000);
    if (r.lean.tokensBpe != null) expect(r.lean.tokensBpe).toBeLessThanOrEqual(3000);
    expect(r.withinBudget).toBe(true);
    expect(r.missingEagerSkills).toEqual([]);
    expect(r.deletedSkills).toBe(0);
    expect(r.reductionPctEst).toBeGreaterThanOrEqual(85);
  });
  it('o piso real inclui skill-triggers.json e continua dentro do orçamento (revisão 78 Oz, O2)', () => {
    const r = measure(REPO, 'lean@1');
    expect(r.triggersCounted).toBe(true);
    expect(r.floor.tokensEst).toBeGreaterThan(r.lean.tokensEst + 1000);
    expect(r.floor.tokensEst).toBeLessThanOrEqual(3000);
    if (r.floor.tokensBpe != null) expect(r.floor.tokensBpe).toBeLessThanOrEqual(3000);
    expect(r.reductionPctFloorEst).toBeGreaterThanOrEqual(85);
  });
  it('piso acima do orçamento reprova mesmo com lean pequeno (caso negativo)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'b360-floor-'));
    mkdirSync(join(dir, '.agents/context-profiles'), { recursive: true });
    mkdirSync(join(dir, '.agents/skills/s1'), { recursive: true });
    writeFileSync(join(dir, '.agents/skills/s1/SKILL.md'), '---\nname: s1\ndescription: curta\n---\n');
    writeFileSync(join(dir, '.agents/context-profiles/skill-triggers.json'), 'x'.repeat(4000));
    writeFileSync(
      join(dir, '.agents/context-profiles/lean@1.json'),
      JSON.stringify({
        id: 'lean@1',
        mode: 'advisory',
        eagerBudgetTokens: 500,
        eager: { router: 'r', skills: ['s1'] },
        onDemand: { triggersFile: '.agents/context-profiles/skill-triggers.json' },
      }),
    );
    const r = measure(dir, 'lean@1');
    expect(r.lean.tokensEst).toBeLessThan(500);
    expect(r.floor.tokensEst).toBeGreaterThan(500);
    expect(r.withinBudget).toBe(false);
  });
  it('renderEager acusa skill inexistente e trunca descrições', () => {
    const profile = { eager: { router: 'R', skills: ['a', 'faltando'], maxDescriptionChars: 10 } };
    const { text, missing } = renderEager(profile, [{ id: 'a', description: 'x'.repeat(50) }]);
    expect(missing).toEqual(['faltando']);
    expect(text).toContain('…');
    expect(text.length).toBeLessThan(40);
  });
  it('perfil acima do orçamento é reprovado (caso negativo)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'b360-lean-'));
    mkdirSync(join(dir, '.agents/context-profiles'), { recursive: true });
    mkdirSync(join(dir, '.agents/skills/s1'), { recursive: true });
    writeFileSync(join(dir, '.agents/skills/s1/SKILL.md'), '---\nname: s1\ndescription: curta\n---\n');
    writeFileSync(
      join(dir, '.agents/context-profiles/lean@1.json'),
      JSON.stringify({ id: 'lean@1', mode: 'advisory', eagerBudgetTokens: 10, eager: { router: 'x'.repeat(400), skills: ['s1'] } }),
    );
    const r = measure(dir, 'lean@1');
    expect(r.withinBudget).toBe(false);
  });
});
