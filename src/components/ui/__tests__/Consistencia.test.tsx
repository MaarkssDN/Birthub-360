import { act, cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { toast } from '../../../lib/toast.js';
import { Alert } from '../Alert.js';
import { Timeline } from '../Timeline.js';
import { Toaster } from '../Toaster.js';

afterEach(cleanup);

function iconeDe(el: HTMLElement | null): string {
  return el?.querySelector('svg')?.getAttribute('class') ?? '';
}

// WCAG 3.2.4: mesmo conceito, mesmo ícone/nome. Mapa canônico de severidade
// (Alert): sucesso=CheckCircle2, aviso=AlertTriangle, erro=AlertCircle,
// info=Info. Toaster usava AlertTriangle p/ erro e Timeline AlertCircle p/
// alerta âmbar — invertidos em relação ao Alert.
describe('identificação consistente — ícone de severidade (WCAG 3.2.4)', () => {
  it('erro é AlertCircle no Alert e no Toaster; aviso é AlertTriangle', async () => {
    const { container } = render(
      <>
        <Alert severity="error">Erro sintético</Alert>
        <Alert severity="warning">Aviso sintético</Alert>
        <Toaster />
      </>,
    );
    act(() => {
      toast.error('Toast de erro sintético');
    });
    const toastErro = await screen.findByText('Toast de erro sintético');
    const iconeToast = iconeDe(toastErro.closest('[data-toast-id]'));
    const alertas = container.querySelectorAll('[role="alert"]');
    const iconeErro = iconeDe(alertas[0] as HTMLElement);
    expect(iconeErro).toContain('lucide-circle-alert');
    expect(iconeToast).toContain('lucide-circle-alert');
    expect(iconeToast).not.toContain('lucide-triangle-alert');
  });

  it('alerta da Timeline (âmbar/aviso) é AlertTriangle, como o warning do Alert', () => {
    const { container } = render(
      <Timeline
        items={[
          {
            id: '1',
            type: 'alert',
            title: 'Alerta sintético',
            description: 'Detalhe',
            timestamp: 'agora',
          },
        ]}
      />,
    );
    const icone = iconeDe(container);
    expect(icone).toContain('lucide-triangle-alert');
    expect(icone).not.toContain('lucide-circle-alert');
    expect(screen.getByText(/Alerta:/)).toBeTruthy();
  });
});
