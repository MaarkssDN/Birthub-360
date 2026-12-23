/**
 * FIX-MOBILE-UI-20261215 (86 ALANA): alvos de toque >=44px em pointer coarse,
 * BottomSheet com título/fechar acessíveis e MobileNavDrawer modal com
 * trava de scroll. Classes pointer-coarse são o contrato (jsdom não aplica
 * media query de ponteiro), por isso assertamos a classe, não o pixel.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { MobileNavDrawer } from '@/components/layout/MobileNavDrawer';
import { Carousel, CarouselSlide } from '@/components/ui/Carousel';
import { useConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { Toggle } from '@/components/ui/Toggle';
import { Pagination } from '@/components/ui/Pagination';
import { DropdownMenu } from '@/components/ui/DropdownMenu';
import { TabNavCards } from '@/components/ui/TabNavCards';
import { CopyButton } from '@/components/ui/CopyButton';
import { Alert } from '@/components/ui/Alert';
import { ContextualTip } from '@/components/ui/ContextualTip';
import { LoginPage } from '@/components/ui/sign-in-page';
import { MemoryRouter } from 'react-router-dom';

const emblaApi = vi.hoisted(() => ({
  selectedScrollSnap: () => 0,
  scrollSnapList: () => [0, 1, 2],
  canScrollPrev: () => false,
  canScrollNext: () => true,
  on: () => {},
  off: () => {},
  scrollPrev: () => {},
  scrollNext: () => {},
  scrollTo: () => {},
}));
vi.mock('embla-carousel-react', () => ({
  default: () => [() => {}, emblaApi],
}));
vi.mock('embla-carousel-autoplay', () => ({ default: () => ({}) }));

vi.mock('@/components/layout/Sidebar', () => ({
  Sidebar: () => (
    <nav>
      <button type="button">Primeiro item</button>
      <button type="button">Último item</button>
    </nav>
  ),
}));

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

describe('alvos de toque mobile', () => {
  it('Button garante min-h-11 em pointer coarse (ícone também min-w-11)', () => {
    render(
      <>
        <Button>Salvar</Button>
        <Button size="icon-sm" aria-label="Fechar" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Salvar' }).className).toContain(
      'pointer-coarse:min-h-11',
    );
    expect(screen.getByRole('button', { name: 'Fechar' }).className).toContain(
      'pointer-coarse:min-w-11',
    );
  });

  it('IconButton garante 44x44 em pointer coarse', () => {
    render(<IconButton aria-label="Menu" />);
    const cls = screen.getByRole('button', { name: 'Menu' }).className;
    expect(cls).toContain('pointer-coarse:min-h-11');
    expect(cls).toContain('pointer-coarse:min-w-11');
  });

  it('Input usa 44px e fonte 16px em pointer coarse (sem zoom iOS)', () => {
    render(<Input aria-label="Nome" />);
    const cls = screen.getByLabelText('Nome').className;
    expect(cls).toContain('pointer-coarse:min-h-11');
    expect(cls).toContain('pointer-coarse:text-base');
  });
});

describe('BottomSheet', () => {
  it('renderiza título, descrição e botão fechar de 44px mesmo sem title', () => {
    render(
      <BottomSheet open onOpenChange={vi.fn()}>
        <p>conteúdo</p>
      </BottomSheet>,
    );
    expect(screen.getByText('Detalhes')).toBeInTheDocument();
    const close = screen.getByRole('button', { name: 'Fechar painel' });
    expect(close.className).toContain('h-11');
    expect(close.className).toContain('w-11');
  });
});

describe('MobileNavDrawer', () => {
  it('é dialog modal, trava scroll, foca primeiro item e Escape fecha', () => {
    const onClose = vi.fn();
    render(<MobileNavDrawer isOpen onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Navegação móvel' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.body.style.overflow).toBe('hidden');
    expect(screen.getByRole('button', { name: 'Primeiro item' })).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Tab no último item volta ao primeiro (focus trap)', () => {
    render(<MobileNavDrawer isOpen onClose={vi.fn()} />);
    const last = screen.getByRole('button', { name: 'Último item' });
    last.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Primeiro item' })).toHaveFocus();
  });
});

describe('Carousel', () => {
  it('dots e setas têm alvo de toque de 44px', () => {
    render(
      <Carousel>
        <CarouselSlide>Um</CarouselSlide>
        <CarouselSlide>Dois</CarouselSlide>
        <CarouselSlide>Três</CarouselSlide>
      </Carousel>,
    );
    const dot = screen.getByRole('tab', { name: 'Ir para slide 2' });
    expect(dot.className).toContain('min-h-11');
    expect(dot.className).toContain('min-w-11');
    expect(screen.getByRole('button', { name: 'Próximo slide' }).className).toContain(
      'pointer-coarse:h-11',
    );
  });
});

describe('MobileNavDrawer gesto', () => {
  it('swipe para a esquerda fecha a gaveta; swipe curto não fecha', () => {
    const onClose = vi.fn();
    render(<MobileNavDrawer isOpen onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Navegação móvel' });
    fireEvent.touchStart(dialog, { touches: [{ clientX: 200 }] });
    fireEvent.touchMove(dialog, { touches: [{ clientX: 170 }] });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.touchMove(dialog, { touches: [{ clientX: 100 }] });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('useConfirmDialog mobile', () => {
  it('em viewport <768px usa BottomSheet com ações empilhadas 44px', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    })) as typeof window.matchMedia;
    try {
      const onResult = vi.fn();
      function Harness() {
        const { confirm, dialog } = useConfirmDialog();
        return (
          <div>
            <button
              type="button"
              onClick={async () => onResult(await confirm({ title: 'Excluir?', description: 'Sem volta.', confirmLabel: 'Excluir', variant: 'danger' }))}
            >
              Disparar
            </button>
            {dialog}
          </div>
        );
      }
      render(<Harness />);
      fireEvent.click(screen.getByRole('button', { name: 'Disparar' }));
      const confirmBtn = await screen.findByRole('button', { name: 'Excluir' });
      expect(confirmBtn.className).toContain('min-h-11');
      expect(screen.getByRole('button', { name: 'Fechar painel' })).toBeInTheDocument();
      fireEvent.click(confirmBtn);
      await waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('primitivos de formulário e paginação (frente 6)', () => {
  it('Select e Textarea usam 44px/16px em pointer coarse (sem zoom iOS)', () => {
    render(
      <>
        <Select aria-label="Status">
          <option>Aberto</option>
        </Select>
        <Textarea aria-label="Observações" />
      </>,
    );
    expect(screen.getByLabelText('Status').className).toContain('pointer-coarse:min-h-11');
    expect(screen.getByLabelText('Status').className).toContain('pointer-coarse:text-base');
    expect(screen.getByLabelText('Observações').className).toContain('pointer-coarse:text-base');
  });

  it('Toggle expande a área de toque para 44px de altura via pseudo-elemento', () => {
    render(<Toggle checked={false} onChange={vi.fn()} label="Ativo" />);
    const sw = screen.getByRole('switch', { name: 'Ativo' });
    expect(sw.className).toContain('after:-inset-y-2.5');
    expect(sw).toHaveAttribute('aria-checked', 'false');
  });

  it('Pagination: botões e campos com alvo mínimo de 44px', () => {
    render(
      <Pagination
        page={2}
        totalPages={5}
        onPageChange={vi.fn()}
        pageSize={10}
        onPageSizeChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Primeira página' }).className).toContain('min-h-11');
    expect(screen.getByRole('button', { name: 'Anterior' }).className).toContain('min-h-11');
    expect(screen.getByLabelText('Ir para a página').className).toContain('pointer-coarse:min-h-11');
  });
});

describe('DropdownMenu (lote 36)', () => {
  it('trigger e itens com 44px, Escape e clique fora fecham', () => {
    const onClick = vi.fn();
    render(<DropdownMenu triggerLabel="Ações" items={[{ label: 'Editar', onClick }]} />);
    const trigger = screen.getByRole('button', { name: 'Ações' });
    expect(trigger.className).toContain('min-h-11');
    fireEvent.click(trigger);
    const item = screen.getByRole('menuitem', { name: 'Editar' });
    expect(item.className).toContain('min-h-11');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Editar' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('TabNavCards (lote 43)', () => {
  it('botões aria-pressed sem tab órfão e setas movem seleção/foco', () => {
    const onSelect = vi.fn();
    const Icon = () => null;
    render(
      <TabNavCards
        items={[
          { id: 'a', icon: Icon, title: 'A' },
          { id: 'b', icon: Icon, title: 'B' },
        ]}
        activeId="a"
        onSelect={onSelect}
      />,
    );
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'A' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'B' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(screen.getByRole('group', { name: 'Navegação' }), { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith('b');
  });
});

describe('CopyButton/Alert (reposição 13:32)', () => {
  it('alvos de toque 44px em pointer coarse', () => {
    render(
      <>
        <CopyButton value="x" />
        <Alert title="Aviso" onClose={vi.fn()} />
      </>,
    );
    expect(screen.getByRole('button', { name: /copiar/i }).className).toContain(
      'pointer-coarse:min-h-11',
    );
    expect(screen.getByRole('button', { name: 'Fechar alerta' }).className).toContain(
      'pointer-coarse:h-11',
    );
  });
});

describe('ContextualTip (FIX-MOBILE-UI-9)', () => {
  it('expandir/fechar com 44px', () => {
    render(<ContextualTip title="Dica" description="Texto" />);
    expect(screen.getByRole('button', { name: 'Recolher dica' }).className).toContain('h-11');
    expect(screen.getByRole('button', { name: 'Fechar dica' }).className).toContain('w-11');
  });
});

describe('LoginPage (despacho direto 15:57)', () => {
  it('mostrar/ocultar senha com 44px', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    const btn = screen.getByRole('button', { name: 'Mostrar senha' });
    expect(btn.className).toContain('h-11');
    fireEvent.click(btn);
    expect(screen.getByRole('button', { name: 'Ocultar senha' })).toBeInTheDocument();
  });
});

describe('residuais <44px (19/12/2026)', () => {
  it('LoginPage: voltar 44px em pointer coarse', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    const cls = screen.getByRole('button', { name: 'Voltar' }).className;
    expect(cls).toContain('pointer-coarse:min-h-11');
    expect(cls).toContain('pointer-coarse:min-w-11');
  });

  it('BugReportButton e AppTopbar (avatar/logout) declaram 44px em pointer coarse', async () => {
    const { readFileSync } = await import('node:fs');
    for (const file of [
      'src/components/ui/BugReportButton.tsx',
      'src/components/layout/AppTopbar.tsx',
    ]) {
      const src = readFileSync(file, 'utf8');
      const hits = src.match(/pointer-coarse:min-h-11 pointer-coarse:min-w-11/g) ?? [];
      expect(hits.length).toBeGreaterThanOrEqual(file.includes('AppTopbar') ? 2 : 1);
    }
  });
});
