import * as React from 'react';
import { motion } from 'framer-motion';
import { motion, useReducedMotion } from 'framer-motion';
import type * as React from 'react';
import { useId } from 'react';
import { cn } from '../../lib/utils.js';
import { SoundFX } from '../../lib/soundEffects.js';

export interface ButtonGroupItem<T extends string = string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Motivo do disabled: vira title + aria-describedby sr-only quando disabled. */
  disabledReason?: string;
}

export interface ButtonGroupProps<T extends string = string> {
  items: ButtonGroupItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  size?: 'sm' | 'default' | 'lg';
  soundFeedback?: boolean;
  /** Nome acessível do grupo (vira <legend> sr-only do fieldset). Sem ele o
      fieldset é anunciado como grupo sem nome por leitor de tela. */
  label?: string;
}

export function ButtonGroup<T extends string = string>({
  items,
  value,
  onChange,
  className,
  size = 'default',
  soundFeedback = false,
  label,
}: ButtonGroupProps<T>) {
  const reasonBaseId = React.useId().replace(/:/g, '');
  const pillLayoutId = useId();
  const reduceMotion = useReducedMotion();
  const sizeClasses = {
    sm: 'text-xs py-1 px-3',
    default: 'text-sm py-1.5 px-4',
    lg: 'text-base py-2 px-5',
  };

  return (
    // <fieldset> é o elemento semântico nativo de grupo de controles (substitui div[role=group]).
    <fieldset
      className={cn(
        'm-0 inline-flex min-w-0 items-center rounded-full border border-line bg-surface-2 p-1 shadow-inner',
        className,
      )}
    >
      {label && <legend className="sr-only">{label}</legend>}
      {items.map((item) => {
        const isSelected = item.value === value;
        const reasonId =
          item.disabled && item.disabledReason ? `${reasonBaseId}-${item.value}` : undefined;
        return (
          <React.Fragment key={item.value}>
          <button
            type="button"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              if (soundFeedback && item.value !== value) {
                SoundFX.play('click');
              }
              onChange(item.value);
            }}
            className={cn(
              'relative rounded-full font-medium motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring flex items-center gap-1.5 z-10 select-none',
              sizeClasses[size],
              isSelected ? 'text-ink font-bold' : 'text-ink-2 hover:text-ink',
              item.disabled && 'opacity-40 cursor-not-allowed',
            )}
            aria-pressed={isSelected}
            title={reasonId ? item.disabledReason : undefined}
            aria-describedby={reasonId}
          >
            {isSelected && (
              <motion.div
                layoutId={pillLayoutId}
                className="absolute inset-0 rounded-full bg-surface border border-brand/30 shadow-sm z-[-1]"
                transition={
                  reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 450, damping: 35 }
                }
              />
            )}
            {item.icon && (
              <span aria-hidden="true" className="shrink-0">
                {item.icon}
              </span>
            )}
            <span>{item.label}</span>
          </button>
          {reasonId && (
            <span id={reasonId} className="sr-only">
              {item.disabledReason}
            </span>
          )}
          </React.Fragment>
        );
      })}
    </fieldset>
  );
}

export interface ToggleButtonGroupProps<T extends string = string> extends ButtonGroupProps<T> {}

export function ToggleButtonGroup<T extends string = string>(props: ToggleButtonGroupProps<T>) {
  return <ButtonGroup {...props} />;
}
