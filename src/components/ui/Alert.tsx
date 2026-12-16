import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import * as React from 'react';
import { cn } from '../../lib/utils.js';
import { restoreFocusOutside } from './restoreFocus.js';

const alertVariants = cva(
  'relative w-full rounded-card border border-line bg-surface px-4 py-3 text-sm text-ink flex items-start gap-3',
  {
    variants: {
      severity: {
        success: 'bg-[color:color-mix(in_srgb,var(--ok)_9%,var(--surface))]',
        warning: 'bg-[color:color-mix(in_srgb,var(--warn)_10%,var(--surface))]',
        error: 'bg-[color:color-mix(in_srgb,var(--critical)_9%,var(--surface))]',
        info: 'bg-[color:color-mix(in_srgb,var(--info)_9%,var(--surface))]',
        brand: 'bg-[color:color-mix(in_srgb,var(--brand)_8%,var(--surface))]',
      },
    },
    defaultVariants: {
      severity: 'info',
    },
  },
);

const iconWellVariants = cva('grid h-8 w-8 shrink-0 place-items-center rounded-full', {
  variants: {
    severity: {
      success: 'bg-[color:color-mix(in_srgb,var(--ok)_16%,var(--surface))] text-ok',
      warning: 'bg-[color:color-mix(in_srgb,var(--warn)_18%,var(--surface))] text-gold',
      error: 'bg-[color:color-mix(in_srgb,var(--critical)_14%,var(--surface))] text-critical',
      info: 'bg-[color:color-mix(in_srgb,var(--info)_14%,var(--surface))] text-primary',
      brand:
        'bg-[color:color-mix(in_srgb,var(--iris)_16%,var(--surface))] text-[color:var(--iris)]',
    },
  },
  defaultVariants: {
    severity: 'info',
  },
});

const severityIcons = {
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
  info: Info,
  brand: Info,
};

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  title?: string;
  onClose?: () => void;
  icon?: React.ReactNode;
}

export const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ className, severity = 'info', title, onClose, icon, children, ...props }, ref) => {
    const IconComponent = severityIcons[severity ?? 'info'];
    const rootRef = React.useRef<HTMLDivElement | null>(null);
    const setRef = React.useCallback(
      (node: HTMLDivElement | null) => {
        rootRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
      },
      [ref],
    );

    // Fechar com o foco no botão derrubaria o foco p/ o body quando o
    // pai desmonta o alerta: restaura antes de avisar o pai. Sem foco
    // dentro (fechamento programático), restoreFocusOutside não rouba.
    const handleClose = () => {
      restoreFocusOutside(rootRef.current);
      onClose?.();
    };

    // Erro/aviso interrompem (role=alert, assertivo); sucesso/info/brand
    // apenas anunciam sem interromper (role=status, educado). Antes tudo
    // era alert — sucesso/info interrompiam a leitura sem necessidade.
    const role = severity === 'error' || severity === 'warning' ? 'alert' : 'status';

    return (
      <div
        ref={setRef}
        role={role}
        className={cn(alertVariants({ severity }), className)}
        {...props}
      >
        {/* Ícone de severidade é redundante para leitor de tela — a live
            region já anuncia o conteúdo textual; aria-hidden evita ruído. */}
        <div aria-hidden="true" className={iconWellVariants({ severity })}>
          {icon ?? <IconComponent className="h-4 w-4" strokeWidth={1.5} />}
        </div>
        <div className="min-w-0 flex-1 pt-1">
          {title && (
            // Título do alerta não é seção do documento: h5 arbitrário
            // pulava níveis e poluía o sumário de títulos. <p> com o
            // mesmo visual; a live region já anuncia o texto.
            <p className="mb-1 font-display text-sm font-semibold leading-none tracking-[-0.02em] text-ink">
              {title}
            </p>
          )}
          <div className="text-[13px] leading-relaxed text-ink-2">{children}</div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={handleClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-[color:color-mix(in_srgb,var(--ink)_5%,transparent)] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            aria-label="Fechar alerta"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        )}
      </div>
    );
  },
);

Alert.displayName = 'Alert';
