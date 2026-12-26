import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentForm } from '../../../../src/features/voice-hub/components/AgentForm.js';
import AgentOS from '../../../../src/features/voice-hub/pages/Dashboard/AgentOS.js';
import PlaygroundPage from '../../../../src/features/voice-hub/pages/Dashboard/Playground.js';
import ToolRegistry from '../../../../src/features/voice-hub/pages/Dashboard/ToolRegistry.js';
import PlaygroundLegado from '../../../../src/features/voice-hub/pages/Playground.js';

// a11y/noLabelWithoutControl: cada <label> precisa apontar para o seu campo.
describe('Voice Hub — rótulos acessíveis', () => {
  afterEach(() => {
    cleanup();
  });

  it('associa os rótulos do formulário de agente aos seus campos', () => {
    render(
      <MemoryRouter>
        <AgentForm />
      </MemoryRouter>,
    );

    expect(screen.getByLabelText('Nome do Agente').tagName).toBe('INPUT');
    expect(screen.getByLabelText('Idioma Principal').tagName).toBe('SELECT');
    expect(screen.getByLabelText('Descrição e Missão').tagName).toBe('TEXTAREA');
  });

  it('associa os rótulos de modelo e temperatura do playground', () => {
    render(
      <MemoryRouter>
        <PlaygroundPage />
      </MemoryRouter>,
    );

    expect(screen.getByLabelText(/Modelo/).tagName).toBe('SELECT');
    expect(screen.getByLabelText(/Temperatura/)).toHaveAttribute('type', 'range');
  });

  it('nomeia campo e botões só-ícone do playground (Dashboard e legado)', () => {
    for (const Pagina of [PlaygroundPage, PlaygroundLegado]) {
      const { unmount } = render(
        <MemoryRouter>
          <Pagina />
        </MemoryRouter>,
      );

      expect(screen.getByLabelText('Mensagem de teste').tagName).toBe('INPUT');
      expect(screen.getByRole('button', { name: 'Enviar mensagem de teste' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Ouvir mensagem' })).toBeInTheDocument();
      unmount();
    }
  });

  it('renomeia o botão do microfone ao ouvir e ao parar', async () => {
    class ReconhecimentoFake {
      continuous = false;
      interimResults = false;
      lang = '';
      onstart: (() => void) | null = null;
      onresult: unknown = null;
      onerror: unknown = null;
      onend: (() => void) | null = null;
      start() {
        this.onstart?.();
      }
      stop() {
        this.onend?.();
      }
    }
    Object.defineProperty(window, 'SpeechRecognition', {
      value: ReconhecimentoFake,
      configurable: true,
    });
    // Waveform: microfone, AudioContext e canvas falsos para o desenho real
    // executar (cor da marca vem do token --brand).
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      fillRect: () => undefined,
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      stroke: () => undefined,
    };
    const getContextOriginal = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() =>
      ctx) as typeof HTMLCanvasElement.prototype.getContext;
    class AudioContextFake {
      state = 'running';
      createAnalyser() {
        return {
          fftSize: 0,
          frequencyBinCount: 4,
          getByteTimeDomainData: (arr: Uint8Array) => arr.fill(128),
        };
      }
      createMediaStreamSource() {
        return { connect: () => undefined };
      }
      close() {
        return Promise.resolve();
      }
    }
    Object.defineProperty(window, 'AudioContext', {
      value: AudioContextFake,
      configurable: true,
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: () =>
          Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }),
      },
      configurable: true,
    });
    document.documentElement.style.setProperty('--brand', '#123456');
    try {
      render(
        <MemoryRouter>
          <PlaygroundPage />
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Ouvir mensagem' }));
      expect(screen.getByRole('button', { name: 'Parar de ouvir' })).toBeInTheDocument();
      // startAudioWave é assíncrono; espera o desenho usar o token --brand.
      await vi.waitFor(() => expect(ctx.strokeStyle).toBe('#123456'));
      expect(ctx.lineWidth).toBe(2.5);

      fireEvent.click(screen.getByRole('button', { name: 'Parar de ouvir' }));
      expect(screen.getByRole('button', { name: 'Ouvir mensagem' })).toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(window, 'SpeechRecognition');
      Reflect.deleteProperty(window, 'AudioContext');
      Reflect.deleteProperty(navigator, 'mediaDevices');
      HTMLCanvasElement.prototype.getContext = getContextOriginal;
      document.documentElement.style.removeProperty('--brand');
    }
  });

  it('nomeia campo e botão de envio do AgentOS', () => {
    render(
      <MemoryRouter>
        <AgentOS />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Playground/ }));
    expect(screen.getByLabelText('Mensagem para testar o agente').tagName).toBe('INPUT');
    expect(screen.getByRole('button', { name: 'Enviar mensagem' })).toBeInTheDocument();
  });

  it('nomeia o botão de configurações de cada ferramenta do ToolRegistry', () => {
    render(
      <MemoryRouter>
        <ToolRegistry />
      </MemoryRouter>,
    );

    const botoes = screen.getAllByRole('button', { name: /^Configurações de / });
    expect(botoes.length).toBeGreaterThan(0);
    for (const botao of botoes) {
      expect(botao.getAttribute('aria-label')).not.toBe('Configurações de ');
    }
  });
});
