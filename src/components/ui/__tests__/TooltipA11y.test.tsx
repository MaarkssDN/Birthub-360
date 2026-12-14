import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ToolTechPopover } from '../ToolTechPopover.js';
import { Tooltip } from '../Tooltip.js';

describe('TooltipA11y', () => {
  it('Tooltip abre no foco, soma describedby próprio do filho e fecha no Esc', async () => {
    render(
      <>
        <p id="ajuda-extra">Ajuda sintética</p>
        <Tooltip content="Dica sintética" delay={0}>
          <button type="button" aria-describedby="ajuda-extra">
            Ação
          </button>
        </Tooltip>
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'Ação' });
    fireEvent.focus(trigger);
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain('Dica sintética');
    const describedBy = trigger.getAttribute('aria-describedby') ?? '';
    expect(describedBy).toContain('ajuda-extra');
    expect(describedBy).toContain(tip.id);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });

  it('ToolTechPopover é diálogo nomeado sem botão aninhado e fecha no Esc', () => {
    const onClose = vi.fn();
    const { container } = render(
      <ToolTechPopover
        info={{
          name: 'Ferramenta Sintética',
          category: 'CRM',
          color: '#000000',
          bgColor: '#ffffff',
          borderColor: '#cccccc',
          description: 'Descrição sintética',
        }}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Ferramenta Sintética' })).toBeTruthy();
    expect(container.querySelector('button button')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
