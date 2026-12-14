import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { DialogFooter } from '../Dialog.js';
import { DrawerFooter } from '../Drawer.js';

afterEach(cleanup);

describe('ordem de leitura — visual segue o DOM (WCAG 1.3.2/2.4.3)', () => {
  it.each([
    ['DialogFooter', DialogFooter],
    ['DrawerFooter', DrawerFooter],
  ] as const)('%s: sem col-reverse no mobile, ações na ordem do DOM', (_nome, Footer) => {
    const { container } = render(
      <Footer>
        <button type="button">Cancelar</button>
        <button type="button">Confirmar sintético</button>
      </Footer>,
    );
    const rodape = container.firstElementChild;
    expect(rodape?.className).toContain('flex-col');
    expect(rodape?.className).not.toContain('flex-col-reverse');
    const botoes = screen.getAllByRole('button');
    expect(botoes.map((b) => b.textContent)).toEqual(['Cancelar', 'Confirmar sintético']);
  });
});
