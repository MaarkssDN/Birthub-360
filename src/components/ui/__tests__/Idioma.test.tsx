import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { VisualState, type VisualStateType } from '../VisualState.js';

afterEach(cleanup);

describe('idioma — selos de estado em pt-BR', () => {
  it('rótulos padrão do VisualState são pt-BR (visível e aria-label)', () => {
    const casos: Array<[VisualStateType, string]> = [
      ['LIVE', 'Ao vivo'],
      ['SYNCING', 'Sincronizando'],
      ['PROCESSING', 'Processando'],
      ['RECOMMENDED', 'Recomendado'],
      ['ACTION_REQUIRED', 'Ação necessária'],
      ['BLOCKED', 'Bloqueado'],
      ['PLANNED', 'Planejado'],
      ['NO_DATA', 'Sem dados'],
    ];
    render(
      <>
        {casos.map(([state]) => (
          <VisualState key={state} state={state} />
        ))}
      </>,
    );
    for (const [, rotulo] of casos) {
      expect(screen.getByRole('status', { name: rotulo })).toHaveTextContent(rotulo);
    }
  });

  it('rótulo customizado do chamador é preservado', () => {
    render(<VisualState state="LIVE" label="Tempo real" />);
    expect(screen.getByRole('status', { name: 'Tempo real' })).toBeTruthy();
  });
});
