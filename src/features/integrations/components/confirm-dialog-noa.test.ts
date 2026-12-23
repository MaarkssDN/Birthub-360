import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const externalCrm = readFileSync(
  'src/features/integrations/components/ExternalCrmPanel.tsx',
  'utf8',
);
const agentRegistry = readFileSync(
  'src/features/voice-hub/pages/Dashboard/AgentRegistry.tsx',
  'utf8',
);

describe('confirm nativo substituído por ConfirmDialog (Noa 31)', () => {
  it('ExternalCrmPanel não usa window.confirm e renderiza o dialog', () => {
    expect(externalCrm).not.toContain('window.confirm');
    expect(externalCrm).toContain('useConfirmDialog');
    expect(externalCrm).toContain('await confirm({');
    expect(externalCrm).toContain('{dialog}');
  });

  it('AgentRegistry não usa window.confirm e renderiza o dialog', () => {
    expect(agentRegistry).not.toContain('window.confirm');
    expect(agentRegistry).toContain('useConfirmDialog');
    expect(agentRegistry).toContain('await confirm({');
    expect(agentRegistry).toContain('{dialog}');
  });

  it('ambas as confirmações são destrutivas (variant danger)', () => {
    expect(externalCrm).toContain("variant: 'danger'");
    expect(agentRegistry).toContain("variant: 'danger'");
  });
});
