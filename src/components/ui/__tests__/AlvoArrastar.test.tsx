import { readFileSync } from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GamificationWidget } from '../GamificationWidget.js';

// WCAG 2.5.8 (alvo mínimo 24×24) — restante do lote alvos-toque: "Limpar"
// do VoiceCommandWidget era texto de 10px sem padding (~14px), "Tentar" do
// ModuleAgentWidget ~23px e abas do GamificationWidget no limite exato.
describe('AlvoArrastar (WCAG 2.5.8)', () => {
  it('abas do GamificationWidget garantem min-h-6', () => {
    render(
      <GamificationWidget
        nextLevelXp={2000}
        show3DCore={false}
        sellerScore={{
          sellerName: 'Sintético',
          totalPoints: 500,
          level: 2,
          levelTitle: 'Teste',
          callsCount: 0,
          meetingsCount: 0,
          qualifiedCount: 0,
          dealsClosed: 0,
          wonRevenue: 0,
          badges: [],
          streakDays: 0,
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Missões & Badges/ }));
    for (const nome of ['Missões Diárias', 'Conquistas 3D']) {
      expect(screen.getByRole('button', { name: nome }).className).toContain('min-h-6');
    }
  });

  it('Limpar (voz) e Tentar (agente) garantem min-h-6 na fonte', () => {
    const voz = readFileSync('src/components/ui/VoiceCommandWidget.tsx', 'utf8');
    expect(voz).toMatch(/min-h-6[^"]*text-\[10px\]/);
    const agente = readFileSync('src/components/ui/ModuleAgentWidget.tsx', 'utf8');
    expect(agente).toMatch(/min-h-6 px-2 py-1 bg-red-900\/60/);
  });
});
