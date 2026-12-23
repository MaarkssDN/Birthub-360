import { motion, useReducedMotion } from 'framer-motion';
import type React from 'react';
import { useRef, useState } from 'react';
import { SoundFX } from '../../../../lib/soundEffects.js';

interface MagneticButtonProps {
  children: React.ReactNode;
  /** Destino endereçável (ex.: âncora interna). Com href, renderiza <a>. */
  href?: string;
  onClick?: () => void;
  className?: string;
  type?: 'button' | 'submit' | 'reset';
  strength?: number;
  playSound?: boolean;
  disabled?: boolean;
  'aria-pressed'?: boolean;
  'aria-label'?: string;
}

export function MagneticButton({
  children,
  href,
  onClick,
  className = '',
  type = 'button',
  strength = 0.28,
  playSound = true,
  disabled = false,
  'aria-pressed': ariaPressed,
  'aria-label': ariaLabel,
}: MagneticButtonProps) {
  const buttonRef = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const reduceMotion = Boolean(useReducedMotion());

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    if (reduceMotion || !buttonRef.current) return;
    const { clientX, clientY } = e;
    const { left, top, width, height } = buttonRef.current.getBoundingClientRect();
    const middleX = clientX - (left + width / 2);
    const middleY = clientY - (top + height / 2);
    setPosition({ x: middleX * strength, y: middleY * strength });
  };

  const handleMouseLeave = () => {
    setPosition({ x: 0, y: 0 });
  };

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    // Clique modificado em âncora abre nova guia: não mexe na aba atual.
    if (href && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) return;
    if (playSound) {
      SoundFX.play('click');
    }
    onClick?.();
  };

  const sharedProps = {
    onClick: handleClick,
    onMouseMove: handleMouseMove,
    onMouseEnter: handleMouseEnter,
    onMouseLeave: handleMouseLeave,
    animate: { x: position.x, y: position.y },
    transition: { type: 'spring' as const, damping: 15, stiffness: 220, mass: 0.1 },
    className: `relative inline-flex items-center justify-center select-none ${className}`,
  };

  if (href) {
    return (
      <motion.a
        ref={buttonRef as React.RefObject<HTMLAnchorElement>}
        href={href}
        aria-disabled={disabled || undefined}
        {...sharedProps}
      >
        {children}
      </motion.a>
    );
  }

  return (
    <motion.button
      ref={buttonRef as React.RefObject<HTMLButtonElement>}
      type={type}
      disabled={disabled}
      aria-pressed={ariaPressed}
      aria-label={ariaLabel}
      onClick={handleClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      animate={{ x: position.x, y: position.y }}
      transition={{ type: 'spring', damping: 15, stiffness: 220, mass: 0.1 }}
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      {...sharedProps}
    >
      {children}
    </motion.button>
  );
}
