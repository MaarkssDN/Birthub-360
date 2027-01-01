import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useScrollSpy } from '@/features/landing/hooks/useScrollSpy';
import { Landing360Topbar } from '@/features/landing/pages/landing360/Landing360Topbar';

const SECTION_IDS = ['destaques', 'ia', 'ecossistema', 'provas-sociais', 'demonstracao'] as const;

type Entry = { target: Element; isIntersecting: boolean };

class CapturingIO {
  static instances: CapturingIO[] = [];
  readonly observed: Element[] = [];
  constructor(
    private readonly cb: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit,
  ) {
    CapturingIO.instances.push(this);
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
  emit(entries: Entry[]) {
    this.cb(entries as IntersectionObserverEntry[], this as unknown as IntersectionObserver);
  }
}

function mountSections() {
  for (const id of SECTION_IDS) {
    const section = document.createElement('section');
    section.id = id;
    document.body.appendChild(section);
  }
}

function entry(id: string, isIntersecting: boolean): Entry {
  return { target: document.getElementById(id) as Element, isIntersecting };
}

const originalIO = window.IntersectionObserver;

beforeEach(() => {
  CapturingIO.instances = [];
  window.IntersectionObserver = CapturingIO as unknown as typeof IntersectionObserver;
  window.history.replaceState(null, '', '/');
  mountSections();
});

afterEach(() => {
  window.IntersectionObserver = originalIO;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('useScrollSpy', () => {
  it('observa as seções existentes com faixa rootMargin e ativa a última na ordem do documento', () => {
    const { result } = renderHook(() => useScrollSpy(SECTION_IDS));
    const io = CapturingIO.instances[0];
    expect(io.options?.rootMargin).toBe('-40% 0px -55% 0px');
    expect(io.observed.map((el) => el.id)).toEqual([...SECTION_IDS]);
    expect(result.current.activeId).toBeNull();

    act(() => io.emit([entry('ia', true), entry('ecossistema', true)]));
    expect(result.current.activeId).toBe('ecossistema');

    // Sem seção na faixa, mantém o último estado (rodapé/intervalo).
    act(() => io.emit([entry('ia', false), entry('ecossistema', false)]));
    expect(result.current.activeId).toBe('ecossistema');
  });

  it('respeita o hash inicial sem atualizar o hash ao rolar', () => {
    window.history.replaceState(null, '', '/#provas-sociais');
    const { result } = renderHook(() => useScrollSpy(SECTION_IDS));
    expect(result.current.activeId).toBe('provas-sociais');

    act(() => CapturingIO.instances[0].emit([entry('destaques', true)]));
    expect(result.current.activeId).toBe('destaques');
    expect(window.location.hash).toBe('#provas-sociais');
  });

  it('clique segura o destino durante o voo e libera ao chegar ou expirar', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useScrollSpy(SECTION_IDS, { lockMs: 1200 }));
    const io = CapturingIO.instances[0];

    act(() => result.current.lockToSection('demonstracao'));
    expect(result.current.activeId).toBe('demonstracao');
    act(() => io.emit([entry('ia', true)]));
    expect(result.current.activeId).toBe('demonstracao');

    act(() => io.emit([entry('demonstracao', true)]));
    act(() => io.emit([entry('demonstracao', false), entry('ecossistema', true)]));
    expect(result.current.activeId).toBe('ecossistema');

    act(() => result.current.lockToSection('destaques'));
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    act(() => io.emit([entry('ecossistema', false), entry('ia', true)]));
    expect(result.current.activeId).toBe('ia');
  });

  it('desligado não observa e limpa o estado', () => {
    const { result, rerender } = renderHook(
      ({ enabled }) => useScrollSpy(SECTION_IDS, { enabled }),
      { initialProps: { enabled: true } },
    );
    act(() => CapturingIO.instances[0].emit([entry('ia', true)]));
    expect(result.current.activeId).toBe('ia');

    rerender({ enabled: false });
    expect(result.current.activeId).toBeNull();
    expect(CapturingIO.instances).toHaveLength(1);
  });
});

describe('Landing360Topbar scrollspy', () => {
  it('marca aria-current=location no desktop e no mobile, sem reordenar a nav', () => {
    render(
      <Landing360Topbar
        viewMode="public"
        theme="dark"
        toggleTheme={vi.fn()}
        mobileNavOpen
        setMobileNavOpen={vi.fn()}
        handleGoToLogin={vi.fn()}
        handleSwitchView={vi.fn()}
        handleOpenRoiSimulator={vi.fn()}
      />,
    );
    const desktop = screen.getByRole('navigation', { name: 'Navegação principal' });
    const desktopLinks = [...desktop.querySelectorAll('a')];
    expect(desktopLinks.map((a) => a.getAttribute('href'))).toEqual([
      '#destaques',
      '#ia',
      '#provas-sociais',
      '#demonstracao',
      '#ecossistema',
    ]);
    expect(desktopLinks.every((a) => !a.hasAttribute('aria-current'))).toBe(true);

    act(() => CapturingIO.instances[0].emit([entry('ecossistema', true)]));

    const current = screen
      .getAllByRole('link', { name: 'Integrações' })
      .filter((a) => a.getAttribute('aria-current') === 'location');
    expect(current).toHaveLength(2);
  });
});
