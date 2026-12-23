import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const kpiV2 = readFileSync('src/components/kpi/v2/KpiCardV2.tsx', 'utf8');
const bento = readFileSync('src/components/ui/bento/BentoMetric.tsx', 'utf8');

describe('direção textual de KPI/trend para leitor de tela', () => {
  it('KpiCardV2 anuncia alta/queda/estável além da seta e da cor', () => {
    expect(kpiV2).toContain('<span className="sr-only">');
    expect(kpiV2).toContain("'Em alta de '");
    expect(kpiV2).toContain("'Em queda de '");
    expect(kpiV2).toContain("'Estável em '");
  });

  it('BentoMetric esconde o glifo da AT e anuncia a direção e o label', () => {
    expect(bento).toContain('<span aria-hidden="true">');
    expect(bento).toContain("'Em alta de ' : 'Em queda de '");
    expect(bento).toContain('delta.label');
  });
});
