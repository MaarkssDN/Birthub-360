/**
 * Foco ao limpar o painel de transcrição (gap id3878): sem estar ouvindo,
 * "Limpar" desmonta o painel com o botão focado — o foco deve voltar ao
 * botão do microfone, não cair no body. Ouvindo, o painel permanece e o
 * foco fica no "Limpar".
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render as rtlRender, screen, cleanup, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

vi.mock('@/lib/navigationBus', () => ({
  navigationBus: { requestNavigation: vi.fn(() => true) },
}));

import { VoiceCommandWidget } from '@/components/ui/VoiceCommandWidget';
import { BrandProvider } from '@/contexts/BrandContext';

function render(ui: React.ReactElement) {
  return rtlRender(<BrandProvider>{ui}</BrandProvider>);
}

class FakeSpeechRecognition implements SpeechRecognitionLike {
  continuous = false;
  interimResults = true;
  lang = '';
  onresult: ((event: SpeechRecognitionEventLike) => void) | null = null;
  onerror: (() => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();

  emit(transcript: string) {
    this.onresult?.({
      results: [{ 0: { transcript }, isFinal: true }],
    });
  }
}

let fakeRecognition: FakeSpeechRecognition;

beforeEach(() => {
  vi.clearAllMocks();
  fakeRecognition = new FakeSpeechRecognition();
  // @ts-expect-error — stub mínimo de teste, não a interface DOM completa.
  window.SpeechRecognition = function SpeechRecognitionStub() {
    return fakeRecognition;
  };
});

afterEach(() => {
  cleanup();
  // @ts-expect-error — limpo o stub entre testes.
  delete window.SpeechRecognition;
});

describe('VoiceCommandWidget — foco ao limpar', () => {
  it('limpar sem ouvir devolve o foco ao botão do microfone', () => {
    render(<VoiceCommandWidget />);

    act(() => {
      fakeRecognition.emit('abrir crm');
    });

    const limpar = screen.getByRole('button', { name: 'Limpar' });
    limpar.focus();
    expect(limpar).toHaveFocus();

    fireEvent.click(limpar);

    expect(screen.getByRole('button', { name: 'Comando de Voz por Microfone' })).toHaveFocus();
  });

  it('limpar ouvindo mantém o painel e o foco no Limpar', () => {
    render(<VoiceCommandWidget />);

    fireEvent.click(screen.getByRole('button', { name: 'Comando de Voz por Microfone' }));

    const limpar = screen.getByRole('button', { name: 'Limpar' });
    limpar.focus();
    fireEvent.click(limpar);

    expect(screen.getByRole('button', { name: 'Limpar' })).toHaveFocus();
  });
});
