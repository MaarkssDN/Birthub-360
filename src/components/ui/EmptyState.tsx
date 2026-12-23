import { motion, useReducedMotion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import type React from 'react';
import { Button } from './Button.js';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
  /** Nível do título no outline da página (padrão h3, compatível com o uso atual). */
  headingLevel?: 2 | 3 | 4;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  icon,
  headingLevel = 3,
}: EmptyStateProps) {
  const reduceMotion = useReducedMotion();
  const Heading = `h${headingLevel}` as 'h2' | 'h3' | 'h4';

  return (
    <motion.div
      role="status"
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="relative my-6 flex flex-col items-center justify-center overflow-hidden rounded-card border border-line bg-surface p-12 text-center shadow-card"
    >
      {/* Ícone puramente decorativo — o título/descrição já carregam a informação
          (evita anúncio redundante por leitor de tela). */}
      <div
        aria-hidden="true"
        className="icon-3d icon-3d-cyan relative z-10 mb-4 text-[color:var(--color-brand-accent)]"
        style={{ width: 48, height: 48, borderRadius: '9999px' }}
      >
        {icon || <Sparkles className="h-5 w-5" strokeWidth={1.5} />}
      </div>

      <Heading className="relative z-10 mb-2 font-display text-xl font-semibold tracking-tight text-ink">
        {title}
      </Heading>
      <p className="relative z-10 text-ink-2 max-w-md mb-6 text-sm leading-relaxed">
        {description}
      </p>

      {actionLabel && onAction && (
        <Button
          onClick={onAction}
          variant="primary"
          className="relative z-10 cursor-pointer text-xs font-bold"
        >
          {actionLabel}
        </Button>
      )}
    </motion.div>
  );
}
