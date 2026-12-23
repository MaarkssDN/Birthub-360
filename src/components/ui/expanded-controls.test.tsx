import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ContextualTip } from './ContextualTip.js';

// id4085: botões aria-expanded do shell sem aria-controls e painel sem id.
describe('expanded/controls do shell (id4085)', () => {
  it('ContextualTip: botão controla a descrição pelo id', () => {
    render(<ContextualTip id="dica-1" title="Título" description="Texto da dica" />);
    const button = screen.getByRole('button', { name: 'Recolher dica' });
    const controlsId = button.getAttribute('aria-controls');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(controlsId).toBeTruthy();
    expect(document.getElementById(controlsId as string)?.textContent).toBe('Texto da dica');

    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Expandir dica' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
  });

  it('demais pares botão/painel ligam aria-controls ao id do painel', () => {
    const read = (path: string) => readFileSync(path, 'utf8');
    const pairs: Array<[string, string]> = [
      ['src/components/layout/AssistantsDock.tsx', 'aria-controls={controlsId}'],
      ['src/components/layout/ModuleRail.tsx', 'aria-controls={panelId}'],
      ['src/components/ui/GamificationWidget.tsx', 'aria-controls={panelId}'],
      ['src/components/ui/ModuleAgentWidget.tsx', 'aria-controls={panelId}'],
    ];
    for (const [path, needle] of pairs) {
      expect(read(path), path).toContain(needle);
    }
    // Painéis recebem o id correspondente.
    expect(read('src/components/layout/AssistantsDock.tsx')).toContain('id={id}');
    expect(read('src/features/chatbook/components/FloatingChatbook.tsx')).toContain('id={id}');
    expect(read('src/components/layout/Sidebar.tsx')).toContain('id={panelId}');
    expect(read('src/components/layout/v2/SidebarV2.tsx')).toContain('id={panelId}');
    expect(read('src/components/ui/GamificationWidget.tsx')).toContain('id={panelId}');
    expect(read('src/components/ui/ModuleAgentWidget.tsx')).toContain('id={panelId}');
  });
});
