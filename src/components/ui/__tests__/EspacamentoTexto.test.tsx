import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { Button } from '../Button.js';
import { Input } from '../Input.js';
import { Select } from '../Select.js';

afterEach(cleanup);

describe('espaçamento de texto (WCAG 1.4.12) — controle cresce, não corta', () => {
  it('Button: altura mínima (não fixa) e rótulo pode quebrar linha', () => {
    render(<Button>Salvar alterações do negócio sintético</Button>);
    const botao = screen.getByRole('button', { name: /Salvar alterações/ });
    expect(botao.className).toContain('min-h-9');
    expect(botao.className).not.toMatch(/(^|\s)h-9(\s|$)/);
    expect(botao.className).not.toContain('whitespace-nowrap');
  });

  it('Input e Select: altura mínima nos tamanhos com texto', () => {
    render(
      <>
        <Input aria-label="Nome sintético" />
        <Select aria-label="Etapa sintética">
          <option value="a">Qualificação</option>
        </Select>
      </>,
    );
    for (const campo of [
      screen.getByLabelText('Nome sintético'),
      screen.getByLabelText('Etapa sintética'),
    ]) {
      expect(campo.className).toContain('min-h-10');
      expect(campo.className).not.toMatch(/(^|\s)h-10(\s|$)/);
    }
  });
});
