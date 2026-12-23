import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Varredura tabIndex positivo (Célia 33, 18/12/2026).
 *
 * tabIndex > 0 cria ordem de foco explícita separada da ordem do DOM
 * (WCAG 2.4.3 / anti-padrão ARIA): o elemento pula na frente de todos os
 * focáveis da página. O correto é 0 (ordem natural) ou -1 (foco
 * programático). Na main 6bac264e a varredura achou zero ocorrências em
 * src/components + src/features — este teste trava a regressão.
 */

const ROOTS = ['src/components', 'src/features'];
const POSITIVE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'JSX tabIndex={n>0}', regex: /\btabIndex\s*=\s*\{\s*[1-9]\d*\s*\}/ },
  { label: 'atributo tabindex="n>0"', regex: /\btabindex\s*=\s*["'][1-9]\d*["']/i },
  { label: 'objeto tabIndex: n>0', regex: /\btabIndex\s*:\s*[1-9]\d*\b/ },
  {
    label: 'setAttribute tabindex positivo',
    regex: /setAttribute\(\s*['"]tabindex['"]\s*,\s*['"][1-9]/i,
  },
  { label: 'atribuição .tabIndex = n>0', regex: /\.tabIndex\s*=\s*[1-9]\d*\b/ },
];

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules') continue;
      files.push(...collectSourceFiles(full));
    } else if (/\.(tsx?|jsx?)$/.test(entry) && !/\.(test|spec|stories)\./.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

describe('tabIndex positivo (varredura Célia 33)', () => {
  it('nenhum arquivo de components/features usa tabIndex > 0', () => {
    const offenders: string[] = [];
    let scanned = 0;
    for (const root of ROOTS) {
      for (const file of collectSourceFiles(join(process.cwd(), root))) {
        scanned += 1;
        const lines = readFileSync(file, 'utf8').split('\n');
        lines.forEach((line, index) => {
          for (const { label, regex } of POSITIVE_PATTERNS) {
            if (regex.test(line)) {
              offenders.push(
                `${relative(process.cwd(), file)}:${index + 1} [${label}] ${line.trim()}`,
              );
            }
          }
        });
      }
    }
    // A varredura precisa ter cobertura real, não passar por lista vazia.
    expect(scanned).toBeGreaterThan(500);
    expect(offenders).toEqual([]);
  });

  it('os padrões detectam positivo e ignoram 0/-1/roving', () => {
    const hits = (line: string) => POSITIVE_PATTERNS.some(({ regex }) => regex.test(line));
    expect(hits('<div tabIndex={1} />')).toBe(true);
    expect(hits('<div tabindex="3" />')).toBe(true);
    expect(hits('tabIndex: 2,')).toBe(true);
    expect(hits("el.setAttribute('tabindex', '1')")).toBe(true);
    expect(hits('btn.tabIndex = 4;')).toBe(true);
    expect(hits('<div tabIndex={0} />')).toBe(false);
    expect(hits('<div tabIndex={-1} />')).toBe(false);
    expect(hits('tabIndex={isSelected ? 0 : -1}')).toBe(false);
    expect(hits('tabIndex={onClick ? 0 : undefined}')).toBe(false);
    expect(hits("target.setAttribute('tabindex', '-1')")).toBe(false);
  });
});
