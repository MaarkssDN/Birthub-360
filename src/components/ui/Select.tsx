import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '../../lib/utils.js';

const selectVariants = cva(
  // focus-visible:ring fica na base (não por variante) para que filled/ghost/cosmic
  // também mostrem foco visível — WCAG 2.4.7 (antes só a variante default tinha anel).
  'bh-official-control flex w-full rounded-control border bg-surface text-sm pointer-coarse:min-h-11 pointer-coarse:text-base text-ink motion-safe:transition-colors motion-safe:duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60',
  {
    variants: {
      variant: {
        default: 'border-line hover:border-line-strong focus-visible:border-line-strong',
        filled: 'border-transparent bg-surface-2 hover:bg-surface-subtle focus-visible:bg-surface',
        ghost: 'border-transparent bg-transparent hover:bg-surface-interactive',
        cosmic: 'border-line bg-surface',
      },
      size: {
        default: 'h-11 px-3 py-2',
        sm: 'h-11 px-2.5 py-1 text-xs',
        md: 'h-11 px-3 py-1.5',
        lg: 'h-11 px-4 py-2.5 text-base',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

// Chevron próprio (gap id4287): sem appearance-none a seta nativa varia por
// SO/navegador e destoa do design system. SVG embutido evita wrapper no DOM
// (sem mudança de layout nos usos existentes); pr-10 reserva o espaço para o
// texto longo não ficar sob a seta. Cor slate-500 legível em claro e escuro.
const CHEVRON_BG =
  'url("data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2216%22%20height=%2216%22%20viewBox=%220%200%2024%2024%22%20fill=%22none%22%20stroke=%22%2364748b%22%20stroke-width=%222%22%20stroke-linecap=%22round%22%20stroke-linejoin=%22round%22%3E%3Cpath%20d=%22m6%209%206%206%206-6%22/%3E%3C/svg%3E")';

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'>,
    VariantProps<typeof selectVariants> {
  /** Estado de erro (mesmo contrato do Input): borda/anel danger + aria-invalid. */
  error?: boolean;
  /** Mensagem de erro renderizada e ligada via aria-describedby/aria-errormessage. */
  errorMessage?: string;
}

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, variant, size, error, errorMessage, style, id, ...props }, ref) => {
    const generatedId = React.useId();
    const hasError = Boolean(error || errorMessage);
    const errorId = errorMessage ? `${id ?? generatedId}-error` : undefined;
    const describedBy = [props['aria-describedby'], errorId].filter(Boolean).join(' ') || undefined;
    // multiple é listbox: sem chevron nem appearance-none.
    const chevron = !props.multiple;

    const select = (
      <select
        id={id}
        className={cn(
          selectVariants({ variant, size }),
          chevron && 'appearance-none pr-10',
          hasError && 'border-danger focus-visible:border-danger focus-visible:ring-danger',
          className,
        )}
        style={
          chevron
            ? {
                backgroundImage: CHEVRON_BG,
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right 0.75rem center',
                backgroundSize: '1rem',
                ...style,
              }
            : style
        }
        ref={ref}
        {...props}
        aria-invalid={hasError || props['aria-invalid'] || undefined}
        aria-describedby={describedBy}
        aria-errormessage={errorId}
      />
    );

    if (!errorMessage) return select;
    return (
      <>
        {select}
        <p id={errorId} className="mt-1 text-xs font-medium text-danger">
          {errorMessage}
        </p>
  /** Motivo do disabled: vira title (hover) + texto sr-only via aria-describedby. */
  disabledReason?: string;
  ({ className, variant, size, disabledReason, ...props }, ref) => {
    const reasonId = React.useId().replace(/:/g, '');
    const showReason = Boolean(props.disabled && disabledReason);
    const describedBy =
      [props['aria-describedby'], showReason ? reasonId : undefined].filter(Boolean).join(' ') ||
      undefined;
        <select
          className={cn(selectVariants({ variant, size, className }))}
          ref={ref}
          {...props}
          title={props.title ?? (showReason ? disabledReason : undefined)}
          aria-describedby={describedBy}
        />
        {showReason ? (
          <span id={reasonId} className="sr-only">
            {disabledReason}
          </span>
        ) : null}
      </>
  ({ className, variant, size, error, ...props }, ref) => {
          error && 'border-danger focus-visible:ring-danger',
        aria-invalid={error || props['aria-invalid'] || undefined}
    );
  },
);
Select.displayName = 'Select';

export { Select, selectVariants };
