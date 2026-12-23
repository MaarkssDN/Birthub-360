import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('canvas gaps id4015 (Tina 39)', () => {
  it('RevenueSignalOrb botão tem nome acessível', () => {
    expect(read('src/features/dashboard/components/RevenueSignalOrb.tsx')).toContain(
      'aria-label="Impulsionar núcleo de pressão comercial"',
    );
  });

  it('pipeline decorativo aria-hidden e waveforms rotuladas', () => {
    expect(read('src/features/landing/components/B360UnifiedPipelineFlow.tsx')).toContain(
      'className="b360-unified-pipeline-canvas" aria-hidden="true"',
    );
    expect(
      read('src/features/voice-hub/components/studio/panels/TestSimulatorModal.tsx'),
    ).toContain('aria-label="Forma de onda da escuta do microfone"');
    expect(read('src/features/voice-hub/pages/Dashboard/Playground.tsx')).toContain(
      'aria-label="Forma de onda do reconhecimento de voz"',
    );
  });
});
