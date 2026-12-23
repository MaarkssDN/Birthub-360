import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ButtonGroup } from './ButtonGroup.js';
import { Toggle } from './Toggle.js';

describe('disabledReason (ButtonGroup e Toggle)', () => {
  it('ButtonGroup item disabled expõe motivo em title e aria-describedby sr-only', () => {
    render(
      <ButtonGroup
        label="Período"
        value="dia"
        onChange={() => {}}
        items={[
          { value: 'dia', label: 'Dia' },
          { value: 'ano', label: 'Ano', disabled: true, disabledReason: 'Sem dados do ano' },
        ]}
      />,
    );
    const btn = screen.getByText('Ano').closest('button') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('title')).toBe('Sem dados do ano');
    const descId = btn.getAttribute('aria-describedby');
    expect(descId).toBeTruthy();
    const desc = document.getElementById(descId as string);
    expect(desc?.textContent).toBe('Sem dados do ano');
    expect(desc?.className).toContain('sr-only');
    const enabled = screen.getByText('Dia').closest('button') as HTMLButtonElement;
    expect(enabled.getAttribute('title')).toBeNull();
    expect(enabled.getAttribute('aria-describedby')).toBeNull();
  });

  it('Toggle disabled expõe motivo em title e aria-describedby sr-only', () => {
    render(
      <Toggle
        checked={false}
        onChange={() => {}}
        disabled
        disabledReason="Requer plano Pro"
        label="Automação"
      />,
    );
    const sw = screen.getByRole('switch');
    expect((sw as HTMLButtonElement).disabled).toBe(true);
    expect(sw.getAttribute('title')).toBe('Requer plano Pro');
    const descId = sw.getAttribute('aria-describedby');
    expect(descId).toBeTruthy();
    const desc = document.getElementById(descId as string);
    expect(desc?.textContent).toBe('Requer plano Pro');
    expect(desc?.className).toContain('sr-only');
  });

  it('Toggle habilitado não mostra motivo nem title automático', () => {
    render(
      <Toggle checked onChange={() => {}} disabledReason="Requer plano Pro" label="Automação" />,
    );
    const sw = screen.getByRole('switch');
    expect(sw.getAttribute('title')).toBeNull();
    expect(sw.getAttribute('aria-describedby')).toBeNull();
    expect(screen.queryByText('Requer plano Pro')).toBeNull();
  });
});
