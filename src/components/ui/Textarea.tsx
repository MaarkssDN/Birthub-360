import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '../../lib/utils.js';

const textareaVariants = cva(
  // focus-visible:ring fica na base (não por variante) para que filled/ghost/holographic
  // também mostrem foco visível — WCAG 2.4.7 (antes só a variante default tinha anel).
  'bh-official-control flex min-h-[80px] w-full rounded-control border text-sm pointer-coarse:text-base text-ink placeholder:text-ink-2 motion-safe:transition-colors motion-safe:duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60',
  // resize-y: resize horizontal (padrão do navegador) estoura layout/grid; chamador pode
  // sobrescrever com resize-none/resize via className (twMerge mantém a última).
  'bh-official-control flex min-h-[80px] w-full resize-y rounded-control border text-sm text-ink placeholder:text-ink-2 motion-safe:transition-colors motion-safe:duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60',
  'bh-official-control flex min-h-20 w-full rounded-control border text-sm text-ink placeholder:text-ink-2 motion-safe:transition-colors motion-safe:duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60',
  {
    variants: {
      variant: {
        default:
          'border-line bg-surface px-4 py-3 hover:border-line-strong focus-visible:border-line-strong',
        filled:
          'border-transparent bg-surface-2 px-4 py-3 hover:bg-surface-subtle focus-visible:bg-surface',
        ghost: 'border-transparent bg-transparent px-4 py-3 hover:bg-surface-interactive',
        holographic: 'border-line bg-surface px-4 py-3',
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
  /** Motivo do disabled: vira title (hover) + texto sr-only via aria-describedby. */
  disabledReason?: string;
  /** Estado de erro (contrato do Input): borda/anel danger + aria-invalid forçado. */
  error?: boolean;
  /** Mensagem de erro visível, ligada via aria-describedby + aria-errormessage. Implica erro. */
  errorMessage?: string;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, variant, disabledReason, error, errorMessage, ...props }, ref) => {
    const reasonId = React.useId().replace(/:/g, '');
    const errorId = React.useId().replace(/:/g, '');
    const showReason = Boolean(props.disabled && disabledReason);
    const hasError = Boolean(error || errorMessage);
    const describedBy =
      [
        props['aria-describedby'],
        showReason ? reasonId : undefined,
        errorMessage ? errorId : undefined,
      ]
        .filter(Boolean)
        .join(' ') || undefined;

    return (
      <>
        <textarea
          className={cn(
            textareaVariants({ variant }),
            hasError && 'border-danger focus-visible:ring-danger',
            className,
          )}
          ref={ref}
          {...props}
          title={props.title ?? (showReason ? disabledReason : undefined)}
          aria-describedby={describedBy}
          aria-invalid={hasError ? true : props['aria-invalid']}
          aria-errormessage={errorMessage ? errorId : props['aria-errormessage']}
        />
        {errorMessage ? (
          <p id={errorId} className="mt-1 text-sm text-danger">
            {errorMessage}
          </p>
        ) : null}
        {showReason ? (
          <span id={reasonId} className="sr-only">
            {disabledReason}
          </span>
        ) : null}
      </>
  ({ className, variant, error, ...props }, ref) => {
      <textarea
        className={cn(
          textareaVariants({ variant }),
          error && 'border-danger focus-visible:ring-danger',
          className,
        )}
        ref={ref}
        {...props}
        aria-invalid={error || props['aria-invalid'] || undefined}
      />
    );
  },
);
Textarea.displayName = 'Textarea';

export { Textarea, textareaVariants };
