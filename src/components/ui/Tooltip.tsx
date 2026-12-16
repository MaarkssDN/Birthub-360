import {
  autoUpdate,
  FloatingPortal,
  flip,
  offset,
  type Placement,
  safePolygon,
  shift,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useRole,
} from '@floating-ui/react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useId,
  useState,
} from 'react';
import { cn } from '../../lib/utils.js';

export interface TooltipProps {
  content: ReactNode;
  children: ReactElement;
  placement?: Placement;
  delay?: number;
  className?: string;
  disabled?: boolean;
}

/**
 * Tooltip — componente de dica contextual visual acessível.
 * Utiliza @floating-ui/react e Framer Motion para posicionamento inteligente e animação suave.
 */
export function Tooltip({
  content,
  children,
  placement = 'top',
  delay = 200,
  className,
  disabled = false,
}: TooltipProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const [isOpen, setIsOpen] = useState(false);
  const tooltipId = useId();

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen && !disabled,
    onOpenChange: setIsOpen,
    placement,
    whileElementsMounted: autoUpdate,
    middleware: [offset(8), flip({ fallbackAxisSideDirection: 'start' }), shift({ padding: 8 })],
  });

  const hover = useHover(context, {
    delay: { open: delay, close: 50 },
    enabled: !disabled,
    // WCAG 1.4.13 (conteúdo em hover/foco): o ponteiro pode sair do
    // gatilho e pousar sobre a dica sem ela sumir no caminho.
    handleClose: safePolygon(),
  });
  const focus = useFocus(context, {
    enabled: !disabled,
  });
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: 'tooltip' });

  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss, role]);

  if (!isValidElement(children)) {
    return <>{children}</>;
  }

  // Preserva um aria-describedby próprio do filho e soma o id da dica
  // quando aberta — antes o spread de getReferenceProps vinha depois e
  // o describedby do filho apagava a ligação com a dica.
  const childProps = (children as ReactElement<{ [key: string]: unknown }>).props;
  const describedBy = [
    typeof childProps['aria-describedby'] === 'string' ? childProps['aria-describedby'] : undefined,
    isOpen && !disabled && content ? tooltipId : undefined,
  ]
    .filter(Boolean)
    .join(' ');
  const child = cloneElement(children as ReactElement<any>, {
    ...getReferenceProps(childProps),
    ref: refs.setReference,
    'aria-describedby': describedBy || undefined,
  });

  return (
    <>
      {child}
      <FloatingPortal>
        <AnimatePresence>
          {isOpen && !disabled && content && (
            <motion.div
              {...getFloatingProps()}
              // id depois do spread: getFloatingProps traz um id próprio
              // que sobrescrevia tooltipId e quebrava o aria-describedby.
              id={tooltipId}
              ref={refs.setFloating}
              style={floatingStyles}
              initial={{
                opacity: 0,
                scale: reduceMotion ? 1 : 0.95,
                y: reduceMotion
                  ? 0
                  : placement.startsWith('top')
                    ? 4
                    : placement.startsWith('bottom')
                      ? -4
                      : 0,
              }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: reduceMotion ? 1 : 0.95 }}
              transition={{ duration: reduceMotion ? 0 : 0.15, ease: 'easeOut' }}
              className={cn(
                'z-[9999] max-w-xs rounded-card border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-card select-none',
                className,
              )}
            >
              {content}
            </motion.div>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  );
}
