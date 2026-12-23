import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { IconButton } from '../IconButton.js';

afterEach(() => {
  cleanup();
});

describe('IconButton target size mínimo 44px', () => {
  it.each(['sm', 'default', 'md'] as const)(
    'size %s renderiza alvo h-11 w-11 (44px), sem h-8/h-9/h-10',
    (size) => {
      render(
        React.createElement(
          IconButton,
          { size, 'aria-label': `ação ${size}` },
          React.createElement('span', { 'aria-hidden': true }, '×'),
        ),
      );
      const button = screen.getByRole('button', { name: `ação ${size}` });
      expect(button.className).toContain('h-11');
      expect(button.className).toContain('w-11');
      expect(button.className).not.toMatch(/\bh-(8|9|10)\b/);
      expect(button.className).not.toMatch(/\bw-(8|9|10)\b/);
    },
  );
});
