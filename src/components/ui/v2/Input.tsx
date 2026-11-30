import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

// Design System unificado: mesmas classes semânticas do Input V1
// (aurora-glass-subtle + border-line + focus-ring canônico + variantes de
// estado mapeadas p/ tokens --danger/--ok). API pública inalterada.
const inputVariants = cva(
  'bh-official-control aurora-glass-subtle flex h-10 w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink transition-colors placeholder:text-ink-2 file:border-0 file:bg-transparent file:text-sm file:font-medium hover:border-line-strong focus-visible:border-line-strong motion-safe:duration-[var(--dur-base)] motion-safe:ease-[var(--ease-operational)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60',
  {
    variants: {
      variant: {
        default: '',
        error: 'border-danger focus-visible:ring-danger',
        success: 'border-ok focus-visible:ring-ok',
      },
      size: {
        default: 'h-10 px-3 py-2',
        sm: 'h-9 px-2 py-1 text-xs',
        lg: 'h-12 px-4 py-3 text-base',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'>,
    VariantProps<typeof inputVariants> {}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, variant, size, type, ...props }, ref) => {
    return (
      <input
        type={type}
        // aria-invalid sinaliza o estado de erro para leitores de tela,
        // independente do estilo visual da variant.
        aria-invalid={variant === 'error' || undefined}
        className={cn(inputVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input, inputVariants };
