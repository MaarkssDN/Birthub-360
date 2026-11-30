import { motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { sectionReveal } from '@/lib/motion';

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** Desloca o reveal para baixo da dobra sem animar (ex.: conteúdo já visível). */
  disabled?: boolean;
}

/**
 * Reveal — wrapper de entrada de seção/página do Motion System unificado (L6).
 * Renderiza o estado final direto quando o usuário prefere reduced motion
 * (`prefers-reduced-motion`) ou quando `disabled` é true. A flag legada
 * `design.newMotion` foi aposentada na fusão motion-v2 → motion (D-02).
 */
export function Reveal({ children, className, disabled = false }: RevealProps) {
  const reducedMotion = useReducedMotion();

  if (reducedMotion || disabled) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div className={className} variants={sectionReveal} initial="hidden" animate="show">
      {children}
    </motion.div>
  );
}
