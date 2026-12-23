import { motion, useReducedMotion } from 'framer-motion';
import React from 'react';
import { useId } from 'react';
import { SoundFX } from '../../lib/soundEffects.js';
import { cn } from '../../lib/utils.js';

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Motivo do disabled: vira title + aria-describedby sr-only quando disabled. */
  disabledReason?: string;
  label?: string;
  description?: string;
  className?: string;
  id?: string;
  'aria-label'?: string;
}

export function Toggle({
  checked,
  onChange,
  disabled = false,
  disabledReason,
  label,
  description,
  className,
  id,
  'aria-label': ariaLabel,
}: ToggleProps) {
  const shouldReduceMotion = useReducedMotion();
  const generatedId = useId();
  const toggleId = id || generatedId;
  const rawReasonId = React.useId().replace(/:/g, '');
  const reasonId = disabled && disabledReason ? rawReasonId : undefined;
  const toggleId = id || (label ? `toggle-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);
  const labelId = label ? `${toggleId}-label` : undefined;
  const descriptionId = description ? `${toggleId}-description` : undefined;

  const handleToggle = () => {
    if (disabled) return;
    SoundFX.play('focus');
    onChange(!checked);
  };
  // Sem handler de teclado próprio: <button> nativo já dispara click em
  // Enter/Space — handler extra alternava duas vezes no Enter (id4016).

  const classicStyles = {
    // Alvo de toque 44x44 (WCAG 2.5.8); o trilho visual segue h-6 w-11 no span interno.
    container: 'h-11 w-11',
    track: 'h-6 w-11',
    checked: 'bg-brand shadow-sm hover:brightness-110',
    unchecked: 'bg-surface-subtle border-input hover:bg-surface-interactive',
    thumb: 'h-5 w-5 bg-white shadow-sm',
  };

  return (
    <div className={cn('flex items-center justify-between gap-3', className)}>
      {(label || description) && (
        // biome-ignore lint/a11y/useKeyWithClickEvents: texto é atalho de clique; o controle focável é o switch ao lado
        // biome-ignore lint/a11y/noStaticElementInteractions: idem, sem papel próprio para não duplicar o switch
        <div
          onClick={handleToggle}
          className={cn('flex flex-col select-none', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}
        >
          {label && <span className="text-sm font-semibold text-ink">{label}</span>}
          {description && (
            <span id={toggleId ? `${toggleId}-description` : undefined} className="text-xs text-ink-2 leading-relaxed">
              {description}
            </span>
          )}
        </label>
            <span id={descriptionId} className="text-xs text-ink-2 leading-relaxed">
        // biome-ignore lint/a11y/noStaticElementInteractions: clique no rótulo é atalho de mouse; o caminho de teclado é o próprio switch focável ao lado.
        // biome-ignore lint/a11y/useKeyWithClickEvents: idem — teclado opera o switch, não o rótulo.
        <div className="flex flex-col select-none cursor-pointer" onClick={handleToggle}>
          {label && (
            <span id={labelId} className="text-sm font-semibold text-ink">
              {label}
        </div>
      )}

      <button
        type="button"
        role="switch"
        id={toggleId}
        aria-checked={checked}
        aria-label={ariaLabel || label}
        aria-describedby={description && toggleId ? `${toggleId}-description` : undefined}
        aria-label={ariaLabel || label || 'Alternar opção'}
        title={reasonId ? disabledReason : undefined}
        aria-describedby={reasonId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : labelId}
        aria-describedby={descriptionId}
        disabled={disabled}
        onClick={handleToggle}
        className={cn(
          'relative inline-flex shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
          'relative inline-flex shrink-0 cursor-pointer items-center rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
          'relative inline-flex shrink-0 cursor-pointer items-center rounded-full after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-[\'\'] pointer-coarse:after:-inset-y-2.5 border-2 border-transparent transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
          'relative inline-flex shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
          classicStyles.container,
          disabled && 'cursor-not-allowed opacity-50 hover:brightness-100',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 rounded-full border-2 border-transparent transition-all duration-300',
            classicStyles.track,
            checked ? classicStyles.checked : classicStyles.unchecked,
          )}
        />
        <motion.span
          className={cn('pointer-events-none absolute left-[2px] top-[12px] rounded-full', classicStyles.thumb)}
          animate={{
            x: checked ? 20 : 0,
            scale: 1,
          }}
          transition={
            shouldReduceMotion
              ? { duration: 0.1 }
              : {
                  x: { type: 'spring', stiffness: 500, damping: 30, mass: 0.8 },
                  scale: { duration: 0.25, ease: 'easeOut' },
                }
          }
        />
      </button>
      {reasonId && (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
    </div>
  );
}
