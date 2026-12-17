import { describe, expect, it } from 'vitest';
import { CommercialAgentV3RegistryService } from '../../../../../src/features/intelligence/commercial-v3/services/commercialAgentV3Registry.service.js';

describe('playbook content cache', () => {
  it('segunda leitura vem do cache com conteúdo idêntico', () => {
    const registry = CommercialAgentV3RegistryService.getInstance();
    const agent = registry.listAgents().find((a) => registry.getPlaybooks(a.id).length > 0);
    expect(agent).toBeDefined();
    const playbook = registry.getPlaybooks(agent!.id)[0];
    const first = registry.getPlaybookContent(agent!.id, playbook.id);
    const second = registry.getPlaybookContent(agent!.id, playbook.id);
    if (first === null) {
      expect(second).toBeNull();
    } else {
      expect(second?.content).toBe(first.content);
      expect(second?.playbook.id).toBe(playbook.id);
    }
  });
});
