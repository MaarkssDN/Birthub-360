// @vitest-environment jsdom
/**
 * Cobertura do PR #549 para design-system/index.tsx (36/117 descobertas) e
 * table.tsx (15/15): primitivas ainda não exercitadas pelo index.test.tsx —
 * Textarea, Checkbox, Select, Badge, Skeleton, Alert, Spinner, Progress,
 * Avatar, BirthubLogo — mais a família Table* completa.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  Alert,
  AtlasLogo,
  Avatar,
  Badge,
  BirthubLogo,
  Checkbox,
  Input,
  Progress,
  Select,
  Skeleton,
  Spinner,
  Textarea,
} from './index.js';
import { Table, TableCell, TableHead, TableRow } from './table.js';

describe('Textarea', () => {
  it('renderiza label, helper e erro com aria-describedby', () => {
    const { rerender } = render(
      <Textarea label="Descrição" helperText="Opcional" placeholder="Escreva..." />,
    );
    const ta = screen.getByPlaceholderText('Escreva...');
    expect(ta).toHaveAccessibleDescription('Opcional');

    rerender(<Textarea label="Descrição" error="Campo obrigatório" id="ta-1" />);
    expect(screen.getByText('Campo obrigatório')).toBeInTheDocument();
    expect(ta).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('Checkbox', () => {
  it('renderiza label e dispara onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Checkbox label="Aceito os termos" onChange={onChange} />);
    const cb = screen.getByRole('checkbox', { name: 'Aceito os termos' });
    await user.click(cb);
    expect(onChange).toHaveBeenCalled();
    expect(cb).toBeChecked();
  });
});

describe('Select', () => {
  it('renderiza opções, label e erro', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select
        label="Canal"
        options={[
          { value: 'wpp', label: 'WhatsApp' },
          { value: 'email', label: 'E-mail' },
        ]}
        onChange={onChange}
      />,
    );
    const sel = screen.getByLabelText('Canal');
    expect(screen.getByRole('option', { name: 'WhatsApp' })).toBeInTheDocument();
    await user.selectOptions(sel, 'email');
    expect(onChange).toHaveBeenCalled();

    const { rerender } = render(
      <Select label="X" options={[{ value: 'a', label: 'A' }]} error="inválido" />,
    );
    expect(screen.getByText('inválido')).toBeInTheDocument();
  });
});

describe('Badge', () => {
  it.each(['primary', 'secondary', 'success', 'warning', 'danger', 'info'] as const)(
    'renderiza variante %s',
    (variant) => {
      render(<Badge variant={variant}>badge-{variant}</Badge>);
      expect(screen.getByText(`badge-${variant}`)).toBeInTheDocument();
    },
  );
});

describe('Skeleton / Spinner / Progress / Avatar / logos', () => {
  it('Skeleton renderiza div animada', () => {
    const { container } = render(<Skeleton className="h-4" />);
    expect(container.querySelector('.animate-pulse')).not.toBeNull();
  });

  it('Spinner renderiza em todos os tamanhos', () => {
    const { rerender } = render(<Spinner size="sm" />);
    expect(document.querySelector('.animate-spin')).not.toBeNull();
    rerender(<Spinner size="lg" className="extra" />);
    expect(document.querySelector('.animate-spin')).toHaveClass('extra');
  });

  it('Progress clampa valor entre 0 e 100', () => {
    const { container, rerender } = render(<Progress value={150} />);
    expect(container.querySelector('[style*="width: 100%"]')).not.toBeNull();
    rerender(<Progress value={-5} />);
    expect(container.querySelector('[style*="width: 0%"]')).not.toBeNull();
    rerender(<Progress value={42} />);
    expect(container.querySelector('[style*="width: 42%"]')).not.toBeNull();
  });

  it('Avatar mostra iniciais ou imagem', () => {
    const { rerender } = render(<Avatar name="Maria Souza" />);
    expect(screen.getByText('MS')).toBeInTheDocument();

    rerender(<Avatar name="João" src="https://x.com/a.png" />);
    const img = screen.getByAltText('João');
    expect(img).toHaveAttribute('src', 'https://x.com/a.png');
  });

  it('BirthubLogo e AtlasLogo renderizam o símbolo', () => {
    const { container, rerender } = render(<BirthubLogo />);
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      '/brand/birthhub360-symbol.svg',
    );
    rerender(<AtlasLogo className="h-8" />);
    expect(container.querySelector('img')).not.toBeNull();
  });
});

describe('Alert', () => {
  it.each(['success', 'warning', 'danger', 'info'] as const)(
    'renderiza variante %s com título e descrição',
    (variant) => {
      render(<Alert title={`alerta-${variant}`} description="detalhes" variant={variant} />);
      expect(screen.getByText(`alerta-${variant}`)).toBeInTheDocument();
      expect(screen.getByText('detalhes')).toBeInTheDocument();
    },
  );
});

describe('Table family', () => {
  it('renderiza estrutura table/thead/tbody/tr/td/th', () => {
    render(
      <Table>
        <TableHead>
          <TableRow>
            <TableCell isHeader>Nome</TableCell>
          </TableRow>
        </TableHead>
        <tbody>
          <TableRow>
            <TableCell>Valor</TableCell>
          </TableRow>
        </tbody>
      </Table>,
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Nome' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Valor' })).toBeInTheDocument();
  });

  it('TableRow com onClick dispara em clique e teclado (Enter/Espaço)', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Table>
        <tbody>
          <TableRow onClick={onClick}>
            <TableCell>linha</TableCell>
          </TableRow>
        </tbody>
      </Table>,
    );
    const row = screen.getByRole('button', { name: 'linha' });
    await user.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
    row.focus();
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(2);
    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it('TableRow sem onClick não recebe cursor-pointer', () => {
    const { container } = render(
      <Table>
        <tbody>
          <TableRow>
            <TableCell>estática</TableCell>
          </TableRow>
        </tbody>
      </Table>,
    );
    // o componente sempre marca role/tabIndex (comportamento atual), mas só adiciona
    // cursor-pointer quando há onClick — é isso que distingue linha clicável de estática
    expect(container.querySelector('tr')?.className).not.toContain('cursor-pointer');
  });
});
