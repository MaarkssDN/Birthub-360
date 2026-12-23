import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// id4116 (grupos de conteúdo): detalhes do Act3, passos FLOW e
// capabilities eram div/span sem semântica de lista; contagem e
// agrupamento não eram anunciados por leitor de tela.
const LANDING_DIR = join(process.cwd(), 'src/features/landing');

function source(relativePath: string): string {
  return readFileSync(join(LANDING_DIR, relativePath), 'utf8');
}

describe('grupos de conteúdo da landing como listas (id4116)', () => {
  it('detalhes do Act3 são ul/li com role="list"', () => {
    const act3 = source('luxury/components/Act3Singularity.tsx');
    expect(act3).toContain('<ul role="list" className="mt-8 pt-6');
    expect(act3).toContain('<li key={detail}');
    expect(act3).not.toContain('<div key={detail}');
  });

  it('passos FLOW são ol/li ordenados com role="list"', () => {
    const impeccable = source('pages/Landing360Impeccable.tsx');
    expect(impeccable).toContain('<ol role="list" className="lp-flow">');
    expect(impeccable).toContain('<motion.li');
    expect(impeccable).toContain('</motion.li>');
    expect(impeccable).not.toContain('<div className="lp-flow">');
  });

  it('capabilities do pilar são ul/li com role="list"', () => {
    const pillar = source('components/pillars/PillarContent.tsx');
    expect(pillar).toContain('<ul role="list" className="grid grid-cols-1 sm:grid-cols-2');
    expect(pillar).toContain('<li\n                key={cap.title}');
    expect(pillar).not.toContain('<div\n                key={cap.title}');
  });
});
