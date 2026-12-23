import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const templates = readFileSync(
  'src/features/cadence/components/hub/JourneyTemplatesDialog.tsx',
  'utf8',
);
const drawer = readFileSync(
  'src/features/copiloto-ia/components/ConversationDetailDrawer.tsx',
  'utf8',
);
const apollo = readFileSync(
  'src/features/prospecting/components/prospecting-hub/tools/ApolloTool.tsx',
  'utf8',
);

describe('accordion/expand aria-expanded + aria-controls (Ema 32)', () => {
  it('JourneyTemplatesDialog anuncia estado e controla o painel de toques', () => {
    expect(templates).toContain('aria-expanded={isExpanded}');
    expect(templates).toContain('aria-controls={`journey-template-touches-${tpl.id}`}');
    expect(templates).toContain('id={`journey-template-touches-${tpl.id}`}');
  });

  it('InsightGroup anuncia estado e controla a evidência quando ela existe', () => {
    expect(drawer).toContain('aria-expanded={isExpanded}');
    expect(drawer).toContain('aria-controls={evidence.length > 0 ? evidenceId : undefined}');
    expect(drawer).toContain('id={evidenceId}');
  });

  it('ApolloTool anuncia filtros avançados e controla o painel', () => {
    expect(apollo).toContain('aria-expanded={showAdvanced}');
    expect(apollo).toContain('aria-controls={advancedFiltersId}');
    expect(apollo).toContain('<div id={advancedFiltersId} className="space-y-3">');
  });
});
