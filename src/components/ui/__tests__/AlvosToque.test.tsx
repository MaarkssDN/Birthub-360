import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { ButtonGroup } from '../ButtonGroup.js';
import { ContextualTip } from '../ContextualTip.js';

afterEach(() => cleanup());

describe('AlvosToque (WCAG 2.5.8, mínimo 24px)', () => {
  it('ContextualTip: expandir/fechar garantem min-h/min-w de 24px', () => {
    render(<ContextualTip id="t-toque" title="Dica sintética" description="Detalhe" />);
    for (const name of ['Recolher dica', 'Fechar dica']) {
      const button = screen.getByRole('button', { name });
      expect(button.className).toContain('min-h-6');
      expect(button.className).toContain('min-w-6');
    }
  });

  it('ButtonGroup sm: itens garantem altura mínima de 24px', () => {
    render(
      <ButtonGroup
        label="Período sintético"
        size="sm"
        value="a"
        onChange={() => {}}
        items={[
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ]}
      />,
    );
    expect(screen.getByRole('button', { name: 'A' }).className).toContain('min-h-6');
  });
});
