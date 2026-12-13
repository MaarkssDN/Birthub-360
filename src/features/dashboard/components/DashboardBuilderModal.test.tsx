import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardBuilderModal } from './DashboardBuilderModal.js';

const base = {
  onClose: vi.fn(),
  currentRole: 'SDR' as const,
  onSelectRole: vi.fn(),
  activeWidgets: ['realtimeCockpit' as const],
  visibleKpis: ['leadsToday' as const],
  isCustomized: false,
  onSave: vi.fn(),
  onReset: vi.fn(),
};

describe('DashboardBuilderModal', () => {
  it('fechado não renderiza nada', () => {
    const { container } = render(<DashboardBuilderModal {...base} isOpen={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('aberto mostra salvar e restaurar', () => {
    render(<DashboardBuilderModal {...base} isOpen />);
    expect(screen.getByText('Salvar e Aplicar')).toBeTruthy();
    expect(screen.getByText('Restaurar Padrão do Cargo')).toBeTruthy();
  });

  it('salvar aplica só widgets habilitados e KPIs selecionados', () => {
    const onSave = vi.fn();
    render(<DashboardBuilderModal {...base} isOpen onSave={onSave} />);
    fireEvent.click(screen.getByText('Salvar e Aplicar'));
    expect(onSave).toHaveBeenCalledWith(['realtimeCockpit'], ['leadsToday']);
  });

  it('restaurar chama onReset', () => {
    const onReset = vi.fn();
    render(<DashboardBuilderModal {...base} isOpen onReset={onReset} />);
    fireEvent.click(screen.getByText('Restaurar Padrão do Cargo'));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('trocar perfil chama onSelectRole com o cargo escolhido', () => {
    const onSelectRole = vi.fn();
    render(<DashboardBuilderModal {...base} isOpen onSelectRole={onSelectRole} />);
    fireEvent.click(screen.getByText('GESTOR'));
    expect(onSelectRole).toHaveBeenCalledWith('GESTOR');
  });

  it('perfil CLOSER também chama onSelectRole', () => {
    const onSelectRole = vi.fn();
    render(<DashboardBuilderModal {...base} isOpen onSelectRole={onSelectRole} />);
    fireEvent.click(screen.getByText('CLOSER'));
    expect(onSelectRole).toHaveBeenCalledWith('CLOSER');
  });

  it('perfil SDR também chama onSelectRole', () => {
    const onSelectRole = vi.fn();
    render(<DashboardBuilderModal {...base} isOpen onSelectRole={onSelectRole} />);
    fireEvent.click(screen.getByText('SDR'));
    expect(onSelectRole).toHaveBeenCalledWith('SDR');
  });

  it('fechar chama onClose sem salvar', () => {
    const onClose = vi.fn();
    const onSave = vi.fn();
    render(<DashboardBuilderModal {...base} isOpen onClose={onClose} onSave={onSave} />);
    fireEvent.click(screen.getByLabelText('Fechar'));
    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});
