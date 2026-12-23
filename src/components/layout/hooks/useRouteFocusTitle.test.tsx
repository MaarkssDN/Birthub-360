// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { titleForPathname, useRouteFocusTitle } from './useRouteFocusTitle.js';

function Nav() {
  const navigate = useNavigate();
  return (
    <nav>
      <button onClick={() => navigate('/privacy')}>privacidade</button>
      <button onClick={() => navigate('/privacy?origem=rodape')}>query</button>
      <button onClick={() => navigate('/terms#secao')}>ancora</button>
      <button onClick={() => navigate('/app/crm/lead-1')}>subrota</button>
    </nav>
  );
}

function Shell() {
  useRouteFocusTitle();
  return (
    <>
      <Nav />
      <Routes>
        <Route path="/" element={<main id="main-content" tabIndex={-1}><h1>Início</h1></main>} />
        <Route path="/privacy" element={<main id="main-content" tabIndex={-1}><h1>Privacidade</h1></main>} />
        <Route path="/terms" element={<main id="main-content" tabIndex={-1}><h1 id="secao">Termos</h1></main>} />
        <Route path="/app/crm/lead-1" element={<main id="main-content" tabIndex={-1}><h1>Lead</h1></main>} />
      </Routes>
    </>
  );
}

afterEach(() => {
  cleanup();
  document.title = '';
});

describe('useRouteFocusTitle (id3861)', () => {
  it('mount inicial define título sem roubar foco', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Shell />
      </MemoryRouter>,
    );
    expect(document.title).toBe('Birth Hub 360°');
    expect(document.activeElement).toBe(document.body);
  });

  it('troca de pathname atualiza título e foca o main', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Shell />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('privacidade'));
    expect(document.title).toBe('Privacidade — Birth Hub 360°');
    expect(document.activeElement).toBe(document.getElementById('main-content'));
  });

  it('mudança só de query não rouba foco nem troca título', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Shell />
      </MemoryRouter>,
    );
    const btn = screen.getByText('privacidade');
    fireEvent.click(btn);
    btn.focus();
    fireEvent.click(screen.getByText('query'));
    expect(document.title).toBe('Privacidade — Birth Hub 360°');
    expect(document.activeElement).not.toBe(document.getElementById('main-content'));
  });

  it('âncora preserva destino: título atualiza, foco não vai ao main', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Shell />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('ancora'));
    expect(document.title).toBe('Termos de uso — Birth Hub 360°');
    expect(document.activeElement).not.toBe(document.getElementById('main-content'));
  });

  it('subrota /app usa label da aba e foca o main', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Shell />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('subrota'));
    expect(document.title).toMatch(/— Birth Hub 360°$/);
    expect(document.activeElement).toBe(document.getElementById('main-content'));
  });

  it('overrides /app sem TAB_META não anunciam Command Center (gap2 id4168)', () => {
    expect(titleForPathname('/app')).toBe('Central de Módulos — Birth Hub 360°');
    expect(titleForPathname('/app/home')).toBe('Central de Módulos — Birth Hub 360°');
    expect(titleForPathname('/app/pending-actions')).toBe(
      'Inbox de Aprovação Humana (HITL) — Birth Hub 360°',
    );
    expect(titleForPathname('/app/intelligence/pending-actions')).toBe(
      'Inbox de Aprovação Humana (HITL) — Birth Hub 360°',
    );
    expect(titleForPathname('/app/war-room')).toBe(
      'Arena Interativa de War Room — Birth Hub 360°',
    );
    expect(titleForPathname('/app/failover')).toBe(
      'Visualizador de Failover Multi-Região — Birth Hub 360°',
    );
    expect(titleForPathname('/app/resilience')).toBe(
      'Visualizador de Failover Multi-Região — Birth Hub 360°',
    );
    expect(titleForPathname('/app/characters')).toBe(
      'Central de Personagens e Agentes — Birth Hub 360°',
    );
    // dashboard de verdade segue Command Center pelo TAB_META
    expect(titleForPathname('/app/dashboard')).toBe('Command Center — Birth Hub 360°');
  });

  it('mapa de títulos das rotas fora do shell', () => {
    expect(titleForPathname('/login')).toBe('Entrar — Birth Hub 360°');
    expect(titleForPathname('/book/clinica-x')).toBe('Agendamento — Birth Hub 360°');
    expect(titleForPathname('/design-lab/components-v2')).toBe('Design Lab — Birth Hub 360°');
    expect(titleForPathname('/setup')).toBe('Configuração inicial — Birth Hub 360°');
  });
});
