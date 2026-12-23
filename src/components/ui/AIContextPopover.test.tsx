import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const get = vi.fn().mockResolvedValue({ summary: 'Resumo', nextAction: 'Ligar' });
vi.mock('../../lib/api.js', () => ({ api: { get: (...args: unknown[]) => get(...args) } }));

import { AIContextPopover } from './AIContextPopover.js';

function renderPopover() {
  return render(
    <AIContextPopover entityType="company" entityId="c1" entityName="Acme">
      <button type="button">Ver insights</button>
    </AIContextPopover>,
  );
}

describe('AIContextPopover — trigger semântica/aria-expanded/foco (id3875)', () => {
  it('trigger é o botão filho com aria-haspopup/expanded/controls, sem span clicável', async () => {
    renderPopover();
    const trigger = screen.getByRole('button', { name: 'Ver insights' });
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    // Nenhum ancestral clicável sem semântica envolvendo o trigger.
    expect(trigger.closest('span')).toBeNull();

    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(dialog.id);
    expect(dialog.id).not.toBe('');
  });

  it('foco entra no popover ao abrir e retorna ao trigger ao fechar (Escape e X)', async () => {
    renderPopover();
    const trigger = screen.getByRole('button', { name: 'Ver insights' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Fechar insight' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('filho não-elemento ganha botão trigger real', async () => {
    render(
      <AIContextPopover entityType="deal" entityId="d1" entityName="Deal X">
        Insights
      </AIContextPopover>,
    );
    const trigger = screen.getByRole('button', { name: 'Insights' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger);
    await screen.findByRole('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });
});
