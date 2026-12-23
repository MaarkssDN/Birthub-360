import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Levantamento H30 id4227: valor de máquina (slug, domínio, token/chave,
// canal, código/variável/evento/tópico, ID digitado e JSON) em type="text"
// sem desligar autocapitalização/autocorreção/spellcheck — o teclado mobile
// capitaliza/autocorrige antes do onChange e pode corromper o valor.
// Domínios já corrigidos no head id4175 não são duplicados aqui.
const MACHINE_ATTRS = ['autoCapitalize="none"', 'autoCorrect="off"', 'spellCheck={false}'];

const CASES: Array<[string, string[]]> = [
  ['src/features/calendar/components/BookingLinksModal.tsx', ['id="booking-link-slug"']],
  [
    'src/features/integrations/components/externalCrm/ExternalCrmConnectModal.tsx',
    ['id="modal-crm-token"', 'id="modal-crm-domain"'],
  ],
  ['src/features/integrations/omie/components/OmieConnectionPanel.tsx', ['id="omie-app-key"']],
  [
    'src/features/integrations/slack/components/SlackConnectionPanel.tsx',
    ['id="slack-default-channel"'],
  ],
  [
    'src/features/integrations/birth-voice/components/VoiceHubConnectionPanel.tsx',
    ['id="voice-hub-agent-id"'],
  ],
  [
    'src/features/copiloto-ia/components/BitrixMappingSettingsTab.tsx',
    ['id="mapping-semantic-field"', 'id="mapping-bitrix-code"'],
  ],
  ['src/features/voice-hub/components/studio/panels/InspectorPanel.tsx', ['id={newVarNameId}']],
  [
    'src/features/voice-hub/components/studio/panels/BottomDrawer.tsx',
    ['placeholder="key"', 'placeholder="value"'],
  ],
  [
    'src/features/voice-hub/pages/Dashboard/Developers.tsx',
    ['id={`$' + '{fieldId}-webhook-eventos`}'],
  ],
  [
    'src/features/settings/components/MemoryGovernancePanel.tsx',
    ['id="memory-source-execution"', 'id="memory-topic"'],
  ],
  ['src/features/voice-hub/components/VoiceHubView.tsx', ['id="lead-id-input"']],
  ['src/features/voice-hub/pages/Dashboard/Supervision.tsx', ['id="session-id-input"']],
  ['src/features/cadence/components/hub/StartRunDialog.tsx', ['id="run-lead-id"']],
  ['src/features/mobile/components/FieldMeetingRecorder.tsx', ['id="field-meeting-lead-id"']],
  ['src/features/crm360/components/PropostaDetail.tsx', ['id="reconcile-payment-intent"']],
  ['src/features/intelligence/components/AISuiteHub.tsx', ['id="ai-suite-payload"']],
];

describe('spellCheck/autoCapitalize em campos de máquina (H30 id4227)', () => {
  it.each(CASES)('%s desliga autocapitalização/autocorreção/spellcheck', (file, anchors) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    for (const anchor of anchors) {
      const index = source.indexOf(anchor);
      expect(index, `${file} contém ${anchor}`).toBeGreaterThanOrEqual(0);
      // Atributos logo após a âncora, dentro da mesma tag de abertura.
      const tagEnd = source.indexOf('/>', index);
      const block = source.slice(index, tagEnd === -1 ? index + 600 : tagEnd);
      for (const attr of MACHINE_ATTRS) {
        expect(block, `${file} ${anchor} tem ${attr}`).toContain(attr);
      }
    }
  });

  it('cobre os 20 campos do levantamento', () => {
    expect(CASES.reduce((total, [, anchors]) => total + anchors.length, 0)).toBe(20);
  });
});
