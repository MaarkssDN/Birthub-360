import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Input } from './Input.js';
import { Select } from './Select.js';
import { Textarea } from './Textarea.js';

function expectReason(el: HTMLElement, reason: string) {
  expect(el.getAttribute('title')).toBe(reason);
  const descId = el.getAttribute('aria-describedby');
  expect(descId).toBeTruthy();
  const desc = document.getElementById(descId as string);
  expect(desc?.textContent).toBe(reason);
  expect(desc?.className).toContain('sr-only');
}

describe('disabledReason (Input, Select e Textarea)', () => {
  it('Input disabled expõe motivo em title e aria-describedby sr-only', () => {
    render(
      <Input aria-label="Nome" disabled disabledReason="Sem permissão para editar" />,
    );
    expectReason(screen.getByLabelText('Nome'), 'Sem permissão para editar');
  });

  it('Select disabled expõe motivo e preserva aria-describedby existente', () => {
    render(
      <>
        <span id="ajuda-select">ajuda</span>
        <Select
          aria-label="Plano"
          disabled
          disabledReason="Quota atingida"
          aria-describedby="ajuda-select"
        >
          <option value="a">A</option>
        </Select>
      </>,
    );
    const el = screen.getByLabelText('Plano');
    expect(el.getAttribute('title')).toBe('Quota atingida');
    const ids = (el.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toContain('ajuda-select');
    expect(ids.length).toBe(2);
    expect(document.getElementById(ids[1])?.textContent).toBe('Quota atingida');
  });

  it('Textarea disabled expõe motivo em title e aria-describedby sr-only', () => {
    render(
      <Textarea aria-label="Notas" disabled disabledReason="Registro encerrado" />,
    );
    expectReason(screen.getByLabelText('Notas'), 'Registro encerrado');
  });

  it('habilitado não mostra motivo nem title automático', () => {
    render(
      <>
        <Input aria-label="Nome" disabledReason="Sem permissão" />
        <Select aria-label="Plano" disabledReason="Quota atingida">
          <option value="a">A</option>
        </Select>
        <Textarea aria-label="Notas" disabledReason="Registro encerrado" />
      </>,
    );
    for (const label of ['Nome', 'Plano', 'Notas']) {
      const el = screen.getByLabelText(label);
      expect(el.getAttribute('title')).toBeNull();
      expect(el.getAttribute('aria-describedby')).toBeNull();
    }
    expect(screen.queryByText('Sem permissão')).toBeNull();
    expect(screen.queryByText('Quota atingida')).toBeNull();
    expect(screen.queryByText('Registro encerrado')).toBeNull();
  });

  it('title explícito do consumidor prevalece sobre o motivo', () => {
    render(
      <Input
        aria-label="Nome"
        disabled
        title="Título próprio"
        disabledReason="Sem permissão"
      />,
    );
    const el = screen.getByLabelText('Nome');
    expect(el.getAttribute('title')).toBe('Título próprio');
    const descId = el.getAttribute('aria-describedby');
    expect(document.getElementById(descId as string)?.textContent).toBe('Sem permissão');
  });
});
