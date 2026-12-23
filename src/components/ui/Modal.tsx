import type React from 'react';
import { useEffect, useId, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { modalBackdropMotion, modalDialogMotion } from '../../lib/motion.js';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({ isOpen, onClose, title, children }) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const reduceMotion = Boolean(useReducedMotion());
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modalRef.current?.focus();

    const getFocusableElements = (): HTMLElement[] => {
      if (!modalRef.current) return [];
      const selector = [
        'a[href]',
        'button:not([disabled])',
        'input:not([disabled])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        '[tabindex]:not([tabindex="-1"])',
      ].join(',');
      return Array.from(modalRef.current.querySelectorAll<HTMLElement>(selector)).filter(
        (el) => {
          if (el instanceof HTMLInputElement && el.type === 'hidden') return false;
          if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden';
        },
      );
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key === 'Tab') {
        const focusable = getFocusableElements();
        if (focusable.length === 0) {
          event.preventDefault();
          modalRef.current?.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;

        const inside = active instanceof Node && modalRef.current?.contains(active);
        if (!inside || active === modalRef.current) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      ref={modalRef}
      tabIndex={-1}
      variants={reduceMotion ? undefined : modalBackdropMotion}
      initial={reduceMotion ? undefined : 'hidden'}
      animate={reduceMotion ? undefined : 'show'}
      exit={reduceMotion ? undefined : 'exit'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs motion-gpu"
    >
      <motion.div
        variants={reduceMotion ? undefined : modalDialogMotion}
        initial={reduceMotion ? undefined : 'hidden'}
        animate={reduceMotion ? undefined : 'show'}
        exit={reduceMotion ? undefined : 'exit'}
        className="aurora-glass-pop bg-surface border border-line text-ink rounded-[var(--radius-modal)] p-6 max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring shadow-modal motion-gpu"
      >
        <div className="flex justify-between items-center gap-3 mb-4">
          <h2 id="modal-title" className="font-display text-lg font-bold tracking-tight text-ink">
        className="bg-surface text-ink border border-line rounded-lg p-6 max-w-md w-full shadow-modal motion-gpu"
        <div className="flex justify-between items-center mb-4">
          <h2 id={titleId} className="text-xl font-bold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar diálogo"
            className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-ink-2 motion-safe:transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            className="grid h-8 w-8 place-items-center rounded-full text-ink-2 hover:bg-surface-interactive hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <div>{children}</div>
      </motion.div>
    </motion.div>
  );
};
