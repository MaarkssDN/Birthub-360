import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const glow = readFileSync('src/features/analytics/components/GlowChart.tsx', 'utf8');
const ai = readFileSync('src/features/dashboard/components/AiGatewayShowcase.tsx', 'utf8');
describe('chart aria dashboards', () => {
  it('GlowChart expõe role img com descrição', () => {
    expect(glow).toContain('role="img"');
    expect(glow).toContain('entrada, ganho e perda por mês');
  });
  it('AiGateway gráficos com role img e labels', () => {
    expect(ai.match(/role="img"/g)).toHaveLength(2);
    expect(ai).toContain('custo e latência por modelo');
    expect(ai).toContain('chamadas por dia');
  });
});
