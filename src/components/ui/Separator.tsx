import * as React from 'react';

import { cn } from '../../lib/utils.js';

export interface SeparatorProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Direção da linha. Padrão: horizontal. */
  orientation?: 'horizontal' | 'vertical';
  /**
   * Padrão `true`: divisor puramente visual (`aria-hidden`), sem anúncio —
   * é o caso da maioria das linhas de agrupamento, onde headings/labels já
   * comunicam a divisão. Use `decorative={false}` só quando a separação em
   * si for informação (quebra temática, grupos em toolbar/menu): aí expõe
   * `role="separator"` com `aria-orientation`.
   */
  decorative?: boolean;
}

const Separator = React.forwardRef<HTMLDivElement, SeparatorProps>(
  ({ className, orientation = 'horizontal', decorative = true, ...props }, ref) => (
    <div
      ref={ref}
      data-orientation={orientation}
      {...props}
      // Semântica depois do spread: chamador não sobrescreve role/aria-hidden
      // silenciosamente (mesmo padrão do Alert/Card).
      {...(decorative
        ? { 'aria-hidden': true, role: undefined, 'aria-orientation': undefined }
        : { role: 'separator', 'aria-orientation': orientation, 'aria-hidden': undefined })}
      className={cn(
        'shrink-0 bg-line',
        orientation === 'horizontal' ? 'h-px w-full' : 'w-px self-stretch',
        className,
      )}
    />
  ),
);
Separator.displayName = 'Separator';

export { Separator };
