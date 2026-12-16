import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { BottomSheet } from '../BottomSheet.js';
import { Fab } from '../Fab.js';
import { IconButton } from '../IconButton.js';
import { Modal } from '../Modal.js';
import { auditTailwindArbitraryClasses } from '../semanticTokensValidator.js';

afterEach(() => {
  cleanup();
});

describe('Modal — ids únicos e tokens (FIX-DESIGN-SYSTEM-2-20261215)', () => {
  it('duas instâncias têm aria-labelledby distintos apontando para o próprio título', () => {
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(
          Modal,
          { isOpen: true, onClose: () => {}, title: 'Primeiro' },
          React.createElement('p', null, 'A'),
        ),
        React.createElement(
          Modal,
          { isOpen: true, onClose: () => {}, title: 'Segundo' },
          React.createElement('p', null, 'B'),
        ),
      ),
    );
    const [first, second] = screen.getAllByRole('dialog');
    expect(first.getAttribute('aria-labelledby')).not.toBe(second.getAttribute('aria-labelledby'));
    expect(first).toHaveAccessibleName('Primeiro');
    expect(second).toHaveAccessibleName('Segundo');
  });
});

describe('BottomSheet — nome e descrição acessíveis', () => {
  it('sem título visível, mantém nome acessível (Title sr-only)', () => {
    render(
      React.createElement(
        BottomSheet,
        { open: true, onOpenChange: () => {}, description: 'Detalhes do item' },
        React.createElement('p', null, 'Conteúdo'),
      ),
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName('Painel');
    expect(dialog).toHaveAccessibleDescription('Detalhes do item');
  });
});

describe('IconButton/Fab — nome acessível', () => {
  it('IconButton expõe o aria-label como nome', () => {
    render(
      React.createElement(
        IconButton,
        { 'aria-label': 'Configurações' },
        React.createElement('span', { 'aria-hidden': true }, '⚙'),
      ),
    );
    expect(screen.getByRole('button', { name: 'Configurações' })).toBeInTheDocument();
  });

  it('Fab com label é nomeado pelo texto visível, ícone decorativo', () => {
    render(
      React.createElement(Fab, {
        label: 'Novo lead',
        icon: React.createElement('span', null, '+'),
      }),
    );
    expect(screen.getByRole('button', { name: 'Novo lead' })).toBeInTheDocument();
  });
});

describe('semanticTokensValidator — guarda ligada à suíte', () => {
  it('detecta classe arbitrária de hex/pixel e aceita token semântico', () => {
    expect(auditTailwindArbitraryClasses('bg-[#ff0000] p-4').valid).toBe(false);
    expect(auditTailwindArbitraryClasses('w-[13px]').arbitraryClasses).toEqual(['w-[13px]']);
    expect(auditTailwindArbitraryClasses('bg-surface text-ink border-line').valid).toBe(true);
  });

  it('primitivos canônicos não usam hex/pixel arbitrário em classe', () => {
    const canonical = [
      'v2/Badge.tsx',
      'v2/Button.tsx',
      'v2/Card.tsx',
      'v2/Dialog.tsx',
      'v2/Input.tsx',
      'Badge.tsx',
      'Input.tsx',
      'Skeleton.tsx',
      'DropdownMenu.tsx',
      'Toggle.tsx',
      'Modal.tsx',
      'BottomSheet.tsx',
      'IconButton.tsx',
      'Fab.tsx',
      'Alert.tsx',
      'Select.tsx',
      'Textarea.tsx',
      'CopyButton.tsx',
      'ThemeSwitcher.tsx',
      'Pagination.tsx',
      'Checklist.tsx',
      'ConfirmDialog.tsx',
      'TabNavCards.tsx',
      'Timeline.tsx',
      'CompareTable.tsx',
      'ActionPlanSteps.tsx',
      'ContextualTip.tsx',
      'Carousel.tsx',
      'FindingsList.tsx',
      'BugReportButton.tsx',
      'KpiCard.tsx',
      'StatsGrid.tsx',
      'CalendarHeatmap.tsx',
      'FunnelBars.tsx',
      'DealsGrid.tsx',
      'ChannelDonut.tsx',
      'CompareBar.tsx',
      'ButtonGroup.tsx',
      'EmptyState.tsx',
    ];
    for (const file of canonical) {
      const source = readFileSync(join(process.cwd(), 'src/components/ui', file), 'utf8');
      const audit = auditTailwindArbitraryClasses(source);
      expect(audit.arbitraryClasses, `${file}: ${audit.arbitraryClasses.join(', ')}`).toEqual([]);
    }
  });
});

describe('official-identity.css — hierarquia de superfícies', () => {
  it('surface-2, subtle e elevated são degraus distintos derivados dos tokens oficiais', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/official-identity.css'), 'utf8');
    const value = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
    const surface2 = value('--surface-2');
    const subtle = value('--surface-subtle');
    const elevated = value('--surface-elevated');
    expect(surface2).toBeTruthy();
    expect(new Set([surface2, subtle, elevated]).size).toBe(3);
    for (const v of [surface2, subtle, elevated]) {
      expect(v).toContain('var(--color-surface');
      expect(v).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    }
  });
});
