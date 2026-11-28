import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils.js';

type Icon3DTone = 'cyan' | 'pink' | 'gold' | 'iris' | 'ok' | 'warn';

type Icon3DSize = 'sm' | 'md' | 'lg' | 'xl';

interface Icon3DProps extends HTMLAttributes<HTMLSpanElement> {
  /** Ícone lucide (ou qualquer SVG). */
  icon?: LucideIcon;
  /** Conteúdo alternativo já renderizado (ex.: BrandIcon). Tem precedência sobre `icon`. */
  children?: ReactNode;
  tone?: Icon3DTone;
  size?: Icon3DSize;
  /** Aplica o estado "aceso" (item selecionado, módulo ativo). */
  active?: boolean;
  /** Rótulo acessível — obrigatório quando o ícone é o único conteúdo interativo. */
  label?: string;
}

const TONE_CLASS: Record<Icon3DTone, string> = {
  cyan: 'icon-3d-cyan',
  pink: 'icon-3d-pink',
  gold: 'icon-3d-gold',
  iris: 'icon-3d-iris',
  ok: 'icon-3d-ok',
  warn: 'icon-3d-warn',
};

const SIZE_CLASS: Record<Icon3DSize, string> = {
  sm: 'icon-3d-sm',
  md: 'icon-3d-md',
  lg: 'icon-3d-lg',
  xl: 'icon-3d-xl',
};

/**
 * Ícone 3D da plataforma: "poço" de vidro com extrusão por luz (CSS puro,
 * sem WebGL — seguro para o app Android/Capacitor). Use `tone` para casar
 * com a cor do módulo e `active` para o estado selecionado.
 *
 * Ex.: <Icon3D icon={LayoutDashboard} tone="cyan" size="md" active />
 */
export const Icon3D = forwardRef<HTMLSpanElement, Icon3DProps>(function Icon3D(
  { icon: Icon, children, tone = 'cyan', size = 'md', active = false, label, className, ...props },
  ref,
) {
  if (label) {
    return (
      <span
        ref={ref}
        role="img"
        aria-label={label}
        className={cn(
          'icon-3d shrink-0',
          TONE_CLASS[tone],
          SIZE_CLASS[size],
          active && 'icon-3d-active',
          className,
        )}
        {...props}
      >
        {Icon ? <Icon aria-hidden="true" /> : children}
      </span>
    );
  }

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cn(
        'icon-3d shrink-0',
        TONE_CLASS[tone],
        SIZE_CLASS[size],
        active && 'icon-3d-active',
        className,
      )}
      {...props}
    >
      {Icon ? <Icon aria-hidden="true" /> : children}
    </span>
  );
});

export type { Icon3DProps, Icon3DTone, Icon3DSize };
