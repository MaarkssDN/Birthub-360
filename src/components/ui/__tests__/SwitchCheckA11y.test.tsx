import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Checklist } from '../Checklist.js';
import { Toggle } from '../Toggle.js';

describe('SwitchCheckA11y', () => {
  it('Toggle é switch nomeado, descrito e alterna uma vez por clique', () => {
    const onChange = vi.fn();
    render(
      <Toggle
        checked={false}
        onChange={onChange}
        label="Notificações"
        description="Receber alertas por e-mail"
      />,
    );
    const sw = screen.getByRole('switch', { name: 'Notificações' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(sw.getAttribute('aria-describedby')).toBeTruthy();
    expect(
      document.getElementById(sw.getAttribute('aria-describedby') as string)?.textContent,
    ).toBe('Receber alertas por e-mail');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('Checklist anuncia item concluído além do ícone visual', () => {
    render(
      <Checklist
        items={[
          { id: 'a', text: 'Configurar perfil', checked: true },
          { id: 'b', text: 'Importar contatos' },
        ]}
      />,
    );
    expect(screen.getByText(/Configurar perfil/).textContent).toContain('(concluído)');
    expect(screen.getByText(/Importar contatos/).textContent).not.toContain('(concluído)');
  });
});
