import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hook = vi.fn();
vi.mock('../../../hooks/useWorkspace.js', () => ({
  useWorkspace: (...args: unknown[]) => hook(...args),
}));
vi.mock('./SinglePageDashboard.js', () => ({
  SinglePageDashboard: () => <div>dashboard-base</div>,
}));
vi.mock('../../../components/workspace/WorkspaceReadySection.js', () => ({
  WorkspaceReadySection: () => <div>secao-workspace</div>,
}));

import { AdaptiveDashboard } from './AdaptiveDashboard.js';

describe('AdaptiveDashboard', () => {
  beforeEach(() => {
    hook.mockReset();
  });

  it('workspace READY mostra seção por cargo além da base', () => {
    hook.mockReturnValue({
      workspace: { status: 'READY', jobRole: { name: 'SDR' } },
      isLoading: false,
      error: null,
    });
    render(<AdaptiveDashboard />);
    expect(screen.getByText('dashboard-base')).toBeTruthy();
    expect(screen.getByText('secao-workspace')).toBeTruthy();
    expect(document.body.textContent).toContain('Seu workspace — SDR');
  });

  it('workspace READY GESTOR mostra cargo no título', () => {
    hook.mockReturnValue({
      workspace: { status: 'READY', jobRole: { name: 'GESTOR' } },
      isLoading: false,
      error: null,
    });
    render(<AdaptiveDashboard />);
    expect(document.body.textContent).toContain('Seu workspace — GESTOR');
  });

  it('workspace READY CLOSER mostra cargo no título', () => {
    hook.mockReturnValue({
      workspace: { status: 'READY', jobRole: { name: 'CLOSER' } },
      isLoading: false,
      error: null,
    });
    render(<AdaptiveDashboard />);
    expect(document.body.textContent).toContain('Seu workspace — CLOSER');
  });

  it('workspace READY sem nome de cargo não mostra título pendurado', () => {
    hook.mockReturnValue({
      workspace: { status: 'READY', jobRole: null },
      isLoading: false,
      error: null,
    });
    render(<AdaptiveDashboard />);
    expect(screen.getByText('secao-workspace')).toBeTruthy();
    expect(document.body.textContent).toContain('Seu workspace');
    expect(document.body.textContent).not.toContain('Seu workspace —');
  });

  it('carregando workspace mantém base sem seção inventada', () => {
    hook.mockReturnValue({ workspace: null, isLoading: true, error: null });
    render(<AdaptiveDashboard />);
    expect(screen.getByText('dashboard-base')).toBeTruthy();
    expect(screen.queryByText('secao-workspace')).toBeNull();
  });

  it('sem cargo não bloqueia nem inventa seção', () => {
    hook.mockReturnValue({
      workspace: { status: 'NO_JOB_ROLE', jobRole: null },
      isLoading: false,
      error: null,
    });
    render(<AdaptiveDashboard />);
    expect(screen.getByText('dashboard-base')).toBeTruthy();
    expect(screen.queryByText('secao-workspace')).toBeNull();
  });

  it('workspace nulo sem erro mantém dashboard base', () => {
    hook.mockReturnValue({ workspace: null, isLoading: false, error: null });
    render(<AdaptiveDashboard />);
    expect(screen.getByText('dashboard-base')).toBeTruthy();
    expect(screen.queryByText('secao-workspace')).toBeNull();
  });

  it('erro do workspace mantém dashboard base', () => {
    hook.mockReturnValue({ workspace: null, isLoading: false, error: 'x' });
    render(<AdaptiveDashboard />);
    expect(screen.getByText('dashboard-base')).toBeTruthy();
    expect(screen.queryByText('secao-workspace')).toBeNull();
  });
});
