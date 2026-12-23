import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// id3773: 4 alert() nativos bloqueantes no voice-hub trocados por
// toast.error (barramento global; <Toaster/> montado no MainLayout, que
// envolve o voice-hub via AppLayout — role="alert" no Toaster anuncia
// sem bloquear a interface).
const cases: Array<[string, string]> = [
  [
    'src/features/voice-hub/components/CommandPalette.tsx',
    "toast.error('Erro 500: Conexão interrompida com o gateway SIP Twilio.",
  ],
  [
    'src/features/voice-hub/components/design-system/CommandPalette.tsx',
    "toast.error('Erro 500: Conexão interrompida com o gateway SIP Twilio.",
  ],
  [
    'src/features/voice-hub/components/studio/panels/TestSimulatorModal.tsx',
    "toast.error('Seu navegador não suporta reconhecimento de voz.')",
  ],
  [
    'src/features/voice-hub/pages/Dashboard/Playground.tsx',
    "toast.error('Seu navegador não suporta reconhecimento de voz.')",
  ],
];

describe('alert() nativo trocado por toast.error (id3773)', () => {
  it.each(cases)('%s usa toast.error e não chama alert()', (file, snippet) => {
    const source = readFileSync(file, 'utf8');
    expect(source).toContain(snippet);
    expect(source).toContain("import { toast } from '");
    expect(source).not.toMatch(/(^|[^.\w])alert\(/m);
  });
});
