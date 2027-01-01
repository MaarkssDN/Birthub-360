import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { EvolutionUsageNotice } from '../EvolutionUsageNotice.js';

/**
 * Aviso de uso exigido pela condição (b) do LICENSE da Evolution API 2.3.8:
 * texto exato visível a administradores no painel WhatsApp.
 */
afterEach(() => cleanup());

describe('EvolutionUsageNotice', () => {
  it('exibe o aviso de uso com produto, fundação e versão pinada', () => {
    render(React.createElement(EvolutionUsageNotice));
    expect(screen.getByTestId('evolution-usage-notice').textContent).toBe(
      'Transporte WhatsApp: Evolution API (Evolution Foundation), versão 2.3.8.',
    );
  });
});
