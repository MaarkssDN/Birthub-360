import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { FloatingChatbook } from './FloatingChatbook.js';

vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({
    playbook: 'geral',
    setPlaybook: vi.fn(),
    info: { label: 'Geral' },
  }),
}));
vi.mock('../../../hooks/usePlaybookMatrixData.js', () => ({
  usePlaybookMatrixData: () => ({ objections: [], qualifications: [] }),
}));
vi.mock('../../../hooks/useAssistantChat.js', () => ({
  useAssistantChat: () => ({
    messages: [],
    inputQuery: '',
    setInputQuery: vi.fn(),
    isSearching: false,
    searchMode: 'general',
    setSearchMode: vi.fn(),
    handleSendMessage: vi.fn(),
    activeRecord: null,
  }),
}));
vi.mock('../../../hooks/useRoleplaySimulator.js', () => ({
  useRoleplaySimulator: () => ({
    roleplayPersona: null,
    setRoleplayPersona: vi.fn(),
    roleplayActive: false,
    setRoleplayActive: vi.fn(),
    roleplayMessages: [],
    roleplayInput: '',
    setRoleplayInput: vi.fn(),
    roleplayScore: 0,
    roleplayFeedback: null,
    roleplayError: null,
    isRoleplayThinking: false,
    startRoleplay: vi.fn(),
    handleRoleplaySubmit: vi.fn(),
  }),
}));
vi.mock('../../../hooks/usePlaybookMatrixFilters.js', () => ({
  usePlaybookMatrixFilters: () => ({
    selectedSegment: 'all',
    setSelectedSegment: vi.fn(),
    selectedPersona: 'all',
    setSelectedPersona: vi.fn(),
    playbookView: 'objections',
    setPlaybookView: vi.fn(),
    copiedKey: null,
    handleCopy: vi.fn(),
    filteredObjections: [],
    filteredQualifications: [],
  }),
}));
vi.mock('../../../lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn() },
}));

// jsdom não implementa scrollIntoView (usado no mount do drawer).
Element.prototype.scrollIntoView = vi.fn();

function Harness({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <MemoryRouter>
      <button type="button">Abrir copiloto</button>
      <FloatingChatbook isOpen={isOpen} onClose={onClose} />
    </MemoryRouter>
  );
}

describe('FloatingChatbook — foco/Escape/dialog (id3878)', () => {
  it('abre como dialog modal nomeado e move o foco para dentro', () => {
    render(<Harness isOpen onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: /copilot/i });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('Escape fecha e o foco retorna ao disparador', () => {
    const onClose = vi.fn();
    const { rerender } = render(<Harness isOpen={false} onClose={onClose} />);
    const trigger = screen.getByRole('button', { name: 'Abrir copiloto' });
    trigger.focus();
    rerender(<Harness isOpen onClose={onClose} />);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(<Harness isOpen={false} onClose={onClose} />);
    expect(document.activeElement).toBe(trigger);
  });

  it('Tab no último focável volta ao primeiro e Shift+Tab no primeiro vai ao último', () => {
    render(<Harness isOpen onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
      ),
    );
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('backdrop é decorativo e clique nele fecha', () => {
    const onClose = vi.fn();
    render(<Harness isOpen onClose={onClose} />);
    const backdrop = screen.getByTestId('floating-chatbook-backdrop');
    expect(backdrop).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
