import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AiReasoningPipeline } from '../AiReasoningPipeline.js';
import { AiReasoningVisualizer } from '../AiReasoningVisualizer.js';
import { BlockedState } from '../BlockedState.js';
import { ButtonGroup } from '../ButtonGroup.js';
import { ModulePlaceholder } from '../ModulePlaceholder.js';
import { VisualState } from '../VisualState.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubReducedMotion() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

describe('prefers-reduced-motion — estados ui', () => {
  it('BlockedState renderiza sem escala inicial quando reduce', () => {
    stubReducedMotion();
    render(<BlockedState title="Bloqueado" description="Sintético" />);
    const el = screen.getByRole('status');
    expect(el).toHaveTextContent('Bloqueado');
    expect(el.style.transform ?? '').not.toContain('scale(0.96)');
  });

  it('VisualState ACTION_REQUIRED desliga pulse via motion-reduce', () => {
    render(<VisualState state="ACTION_REQUIRED" />);
    const el = screen.getByRole('status');
    expect(el.className).toContain('motion-reduce:animate-none');
  });

  it('ButtonGroup renderiza pill ativa sem spring quando reduce', () => {
    stubReducedMotion();
    render(
      <ButtonGroup
        label="Período"
        items={[
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ]}
        value="a"
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'A' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('ModulePlaceholder renderiza sem deslize inicial quando reduce', () => {
    stubReducedMotion();
    const { container } = render(
      <ModulePlaceholder title="Módulo" description="Sintético" icon="target" />,
    );
    expect(screen.getByRole('heading', { name: 'Módulo' })).toBeInTheDocument();
    expect(container.innerHTML).not.toContain('translateY(20px)');
  });

  it('AiReasoningPipeline sem ping infinito quando reduce', () => {
    stubReducedMotion();
    const { container } = render(
      <AiReasoningPipeline currentStep="ANALYSIS" details={{ ANALYSIS: 'Sintético' } as never} />,
    );
    expect(screen.getByText('Sintético')).toBeInTheDocument();
    expect(container.querySelector('.animate-ping')).toBeNull();
  });

  it('AiReasoningVisualizer vai direto ao estado final quando reduce', () => {
    stubReducedMotion();
    const { container } = render(<AiReasoningVisualizer />);
    expect(screen.getByText('EXECUTION')).toBeInTheDocument();
    expect(container.querySelector('.animate-pulse')?.className).toContain(
      'motion-reduce:animate-none',
    );
    // Estado final: 4 passos passados com check, sem avanço animado.
    expect(container.querySelectorAll('svg.lucide-check')).toHaveLength(4);
  });
});
