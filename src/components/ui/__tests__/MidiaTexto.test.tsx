import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { rec, toastError } = vi.hoisted(() => ({
  rec: { start: vi.fn(), stop: vi.fn() } as Record<string, unknown>,
  toastError: vi.fn(),
}));

vi.mock('../../../lib/nativeSpeech.js', () => ({
  createSpeechRecognition: () => rec,
}));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));
vi.mock('../../../lib/toast.js', () => ({ toast: { error: toastError, success: vi.fn() } }));

import { VoiceCommandWidget } from '../VoiceCommandWidget.js';

// WCAG 1.2.x/4.1.3: comando de voz tem alternativa textual (transcrição +
// resultado), mas o resultado não era anunciado e erro de microfone era
// silencioso. Sem <audio>/<video> em ui/ — SoundFX é sempre reforço.
describe('MidiaTexto (WCAG 1.2.x)', () => {
  it('resultado do comando é anunciado em role=status', () => {
    render(<VoiceCommandWidget />);
    fireEvent.click(screen.getByRole('button', { name: 'Comando de Voz por Microfone' }));
    const onresult = rec.onresult as (e: unknown) => void;
    act(() => {
      onresult({
        results: [Object.assign([{ transcript: 'xyzzy' }], { isFinal: true })],
      });
    });
    expect(screen.getByRole('status').textContent).toContain('Não entendi o comando');
  });

  it('erro de microfone avisa em texto (toast), não silencia', () => {
    render(<VoiceCommandWidget />);
    const onerror = rec.onerror as () => void;
    act(() => onerror());
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('microfone'));
  });
});
