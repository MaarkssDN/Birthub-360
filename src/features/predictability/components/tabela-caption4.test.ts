import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const nativeCases: Array<[string, string]> = [
  [
    'src/features/predictability/components/PipelinePonderadoHub.tsx',
    'Cálculo por etapa do pipeline',
  ],
  [
    'src/features/voice-hub/components/landing/ComparisonTable.tsx',
    'Comparativo de capacidades: Birth Hub 360°, CRMs tradicionais e ferramentas de IA avulsas',
  ],
  ['src/features/voice-hub/pages/Dashboard/Analytics.tsx', 'Performance por agente'],
  ['src/features/voice-hub/pages/Dashboard/Telephony.tsx', 'Meus números de telefone'],
  ['src/features/voice-hub/pages/Dashboard/overviewSections.tsx', 'Chamadas recentes'],
  ['src/features/voice-hub/pages/Dashboard/Billing.tsx', 'Histórico de uso e cobranças'],
  ['src/features/voice-hub/pages/Dashboard/Observability.tsx', 'Traces e spans OpenTelemetry'],
  [
    'src/features/voice-hub/pages/Dashboard/Organization.tsx',
    'Trilha de auditoria da organização',
  ],
];

const primitiveCases: Array<[string, string, string]> = [
  [
    'src/features/market-intelligence/components/ProspeccaoInteligenteHub.tsx',
    'Contatos prospectados',
    'Tabela de contatos prospectados',
  ],
  [
    'src/features/sales-orchestration/components/ProcessosVendasHub.tsx',
    'Procedimentos de vendas',
    'Tabela de procedimentos de vendas',
  ],
];

describe('tabela caption subconjunto 4 — restantes + primitivos (id4049)', () => {
  it.each(nativeCases)('%s tem caption sr-only nomeando a tabela', (path, caption) => {
    const src = readFileSync(path, 'utf8');
    expect(src).toContain(`<caption className="sr-only">${caption}</caption>`);
  });

  it.each(primitiveCases)(
    '%s tem TableCaption sr-only e scrollRegionLabel nomeado',
    (path, caption, region) => {
      const src = readFileSync(path, 'utf8');
      expect(src).toContain(`<TableCaption className="sr-only">${caption}</TableCaption>`);
      expect(src).toContain(`scrollRegionLabel="${region}"`);
    },
  );
});
