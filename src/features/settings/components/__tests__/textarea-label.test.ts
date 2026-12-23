import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Gaps do id4008 (Mensagens): textareas placeholder-only sem nome acessível.
const cases: Array<[string, string]> = [
  [
    'src/features/hub/components/CommercialAgentCellPanel.tsx',
    'aria-label={`Demanda consultiva para testar com ${agentDetails.agent.name}`}',
  ],
  [
    'src/features/knowledge/components/Base.tsx',
    'aria-label="Conteúdo colado para a base de conhecimento"',
  ],
  [
    'src/features/voice-hub/pages/Dashboard/AgentOS.tsx',
    'aria-label="Editor do system prompt do agente (system_prompt.txt)"',
  ],
  [
    'src/features/settings/components/MemoryGovernancePanel.tsx',
    'aria-label="Nota da decisão (opcional)"',
  ],
];

describe('textarea aria-label (id4008)', () => {
  it.each(cases)('%s expõe nome acessível', (file, label) => {
    const source = readFileSync(resolve(process.cwd(), file), 'utf8');
    expect(source).toContain(label);
  });
});
