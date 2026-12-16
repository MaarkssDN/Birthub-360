import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '../../lib/utils.js';

const textareaVariants = cva(
  // focus-visible:ring fica na base (não por variante) para que filled/ghost/holographic
  // também mostrem foco visível — WCAG 2.4.7 (antes só a variante default tinha anel).
  'bh-official-control flex min-h-[80px] w-full rounded-control border text-sm text-ink placeholder:text-ink-2 motion-safe:transition-colors motion-safe:duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60',
  {
    variants: {
      variant: {
        default:
          'border-input bg-surface px-4 py-3 hover:border-line-strong focus-visible:border-line-strong',
        filled:
          'border-transparent bg-surface-2 px-4 py-3 hover:bg-surface-subtle focus-visible:bg-surface',
        ghost: 'border-transparent bg-transparent px-4 py-3 hover:bg-surface-interactive',
        holographic: 'border-input bg-surface px-4 py-3',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    VariantProps<typeof textareaVariants> {
  /** Marca inválido (aria-invalid); associe a mensagem com aria-describedby e o nome com label/aria-label. */
  error?: boolean;
  /** Mensagem de erro renderizada e ligada ao campo via aria-describedby (implica aria-invalid). */
  errorMessage?: string;
  /** Dica renderizada abaixo do campo e ligada via aria-describedby (somada a describedby/erro). */
  hint?: string;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, variant, error, errorMessage, hint, ...props }, ref) => {
    const generatedId = React.useId();
    const errorId = errorMessage ? `${props.id ?? generatedId}-erro` : undefined;
    const hintId = hint ? `${props.id ?? generatedId}-dica` : undefined;
    const describedBy =
      [props['aria-describedby'], hintId, errorId].filter(Boolean).join(' ') || undefined;
    const field = (
      <textarea
        className={cn(
          textareaVariants({ variant, className }),
          (error || errorMessage) && 'border-danger focus-visible:ring-danger',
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
Textarea.displayName = 'Textarea';

export { Textarea, textareaVariants };
