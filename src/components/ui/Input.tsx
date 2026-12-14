import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from '../../lib/utils.js';

const inputVariants = cva(
  'bh-official-control aurora-glass-subtle flex w-full rounded-control border border-input bg-surface text-ink placeholder:text-ink-2 motion-safe:transition-colors motion-safe:duration-200 hover:border-line-strong focus-visible:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60 disabled:hover:border-input',
  {
    variants: {
      inputSize: {
        default: 'min-h-10 px-4 py-2 text-sm',
        sm: 'min-h-8 px-3 py-1 text-xs',
        md: 'min-h-9 px-3 py-1.5 text-sm',
        lg: 'min-h-11 px-4 py-2.5 text-base',
      },
      variant: {
        default: '',
        filled: 'border-transparent bg-surface-2 hover:bg-surface-subtle focus-visible:bg-surface',
        ghost: 'border-transparent bg-transparent hover:bg-surface-interactive',
        cosmic: 'border-input bg-surface',
        vancouver: 'border-input bg-surface',
      },
    },
    defaultVariants: {
      inputSize: 'default',
      variant: 'default',
    },
  },
);

export interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'>,
    VariantProps<typeof inputVariants> {
  error?: boolean;
  /** Mensagem de erro renderizada e ligada ao campo via aria-describedby (implica aria-invalid). */
  errorMessage?: string;
  /** Dica renderizada abaixo do campo e ligada via aria-describedby (somada a describedby/erro). */
  hint?: string;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, variant, inputSize, error, errorMessage, hint, ...props }, ref) => {
    const generatedId = React.useId();
    const errorId = errorMessage ? `${props.id ?? generatedId}-erro` : undefined;
    const hintId = hint ? `${props.id ?? generatedId}-dica` : undefined;
    const describedBy =
      [props['aria-describedby'], hintId, errorId].filter(Boolean).join(' ') || undefined;
    const field = (
      <input
        type={type}
        className={cn(
          inputVariants({ variant, inputSize }),
          (error || errorMessage) && 'border-danger focus-visible:ring-danger',
          className,
        )}
        ref={ref}
        {...props}
        aria-describedby={describedBy}
        aria-invalid={error || Boolean(errorMessage) || props['aria-invalid'] || undefined}
      />
    );
    if (!errorMessage && !hint) return field;
    return (
      <>
        {field}
        {hint && (
          <p id={hintId} className="mt-1.5 text-xs text-ink-2">
            {hint}
          </p>
        )}
        {errorMessage && (
          <p id={errorId} className="mt-1.5 text-xs font-medium text-danger">
            {errorMessage}
          </p>
        )}
      </>
    );
  },
);
Input.displayName = 'Input';

export { Input };
