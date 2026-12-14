import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-three/fiber', () => ({
  Canvas: () => <div data-testid="canvas" />,
  useFrame: vi.fn(),
}));
vi.mock('@react-three/drei', () => ({
  Float: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Sparkles: () => null,
}));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../../lib/soundEffects.js', () => ({ SoundFX: { play: vi.fn() } }));

import { RevenueSignalOrb } from './RevenueSignalOrb.js';

describe('RevenueSignalOrb', () => {
  it('mostra as métricas reais recebidas', () => {
    render(<RevenueSignalOrb conversionRate={12.34} pendingActivities={1234} closedThisMonth={7} />);
    expect(screen.getByText('Pressão Comercial ao Vivo')).toBeTruthy();
    expect(screen.getByText('12.3%')).toBeTruthy();
    expect(screen.getByText('1.234')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
  });

  it('zeros não viram número inventado', () => {
    render(<RevenueSignalOrb conversionRate={0} pendingActivities={0} closedThisMonth={0} />);
    expect(screen.getByText('0.0%')).toBeTruthy();
    expect(screen.getAllByText('0')).toHaveLength(2);
  });

  it('conversão total mostra 100.0%', () => {
    render(<RevenueSignalOrb conversionRate={100} pendingActivities={0} closedThisMonth={3} />);
    expect(screen.getByText('100.0%')).toBeTruthy();
  });

  it('conversão de metade mostra 50.0%', () => {
    render(<RevenueSignalOrb conversionRate={50} pendingActivities={2} closedThisMonth={1} />);
    expect(screen.getByText('50.0%')).toBeTruthy();
  });

  it('conversão de um quarto mostra 25.0%', () => {
    render(<RevenueSignalOrb conversionRate={25} pendingActivities={2} closedThisMonth={1} />);
    expect(screen.getByText('25.0%')).toBeTruthy();
  });

  it('canvas 3D é montado junto das métricas', () => {
    render(<RevenueSignalOrb conversionRate={5} pendingActivities={1} closedThisMonth={1} />);
    expect(screen.getByTestId('canvas')).toBeTruthy();
  });

  it('selo reflete animação (ao vivo quando visível)', () => {
    render(<RevenueSignalOrb conversionRate={5} pendingActivities={1} closedThisMonth={1} />);
    expect(screen.getByText('ao vivo')).toBeTruthy();
  });
});
