import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

// Design System unificado (identidade L1–L6): as classes v2 que dependiam de
// design-v2.css (paleta navy/gold/offwhite) foram substituídas
// pelos tokens semânticos canônicos usados pelos primitivos V1
// (--brand/--on-brand, --surface/--ink/--line, aurora-glass-subtle,
// --focus-ring, --dur-*/--ease-*). API pública inalterada.
const buttonVariants = cva(
  'inline-flex items-center justify-center rounded-md text-sm font-medium transition-colors motion-safe:duration-[var(--dur-base)] motion-safe:ease-[var(--ease-operational)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        // Ouro canônico da marca — par oficial bg-brand/text-on-brand (>= 4.5:1 nos dois temas)
        default: 'bg-brand text-on-brand hover:brightness-110',
        destructive: 'bg-gradient-to-b from-rose-600 to-rose-700 text-white hover:brightness-105',
        outline:
          'aurora-glass-subtle border border-line bg-transparent text-ink hover:bg-surface-interactive',
        secondary:
          'aurora-glass-subtle border border-line bg-surface text-ink hover:bg-surface-interactive',
        ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
        link: 'text-brand-ink dark:text-brand underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-11 px-4 py-2',
        sm: 'h-11 rounded-md px-3',
        lg: 'h-11 rounded-md px-8',
        icon: 'h-11 w-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild = false, type, disabled, onClick, children, ...props },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';
    // Com asChild o filho pode ser <a>/<div>/<span>, onde o atributo
    // `disabled` é inválido e não bloqueia ativação nem é anunciado.
    // Nesses casos o estado vai como aria-disabled + guarda de clique;
    // filho nativo que suporta disabled mantém o atributo.
    const childType =
      asChild && React.isValidElement(children) ? (children as React.ReactElement).type : null;
    const childSupportsDisabled =
      typeof childType === 'string' &&
      ['button', 'input', 'select', 'textarea', 'fieldset'].includes(childType);
    const ariaDisabled = Boolean(asChild && disabled && !childSupportsDisabled);
    return (
      <Comp
        // type="button" por padrão: evita submit acidental em formulários.
        // Consumidores que precisam de submit passam type="submit" explicitamente.
        type={asChild ? undefined : (type ?? 'button')}
        className={cn(
          buttonVariants({ variant, size, className }),
          ariaDisabled &&
            'aria-disabled:pointer-events-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
        )}
        ref={ref}
        {...props}
        disabled={asChild && !childSupportsDisabled ? undefined : disabled}
        aria-disabled={ariaDisabled || undefined}
        data-disabled={ariaDisabled || undefined}
        onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
          if (ariaDisabled) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          onClick?.(event);
        }}
      >
        {children}
      </Comp>
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
