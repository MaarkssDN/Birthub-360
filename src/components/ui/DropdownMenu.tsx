import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';

export interface DropdownMenuProps {
  triggerLabel: string;
  items: Array<{ label: string; onClick: () => void }>;
}

/**
 * Menu suspenso acessível (padrão APG "menu button"):
 * - aria-haspopup="menu" + aria-expanded/aria-controls com id estável (useId);
 * - abre com clique, Enter/Espaço, ArrowDown (foco no 1º item) ou ArrowUp
 *   (foco no último);
 * - ArrowDown/ArrowUp/Home/End navegam entre itens (roving focus);
 * - Esc fecha e devolve o foco ao gatilho; Tab fecha sem prender o foco;
 * - clique fora fecha.
 */
export const DropdownMenu: React.FC<DropdownMenuProps> = ({ triggerLabel, items }) => {
  const [isOpen, setIsOpen] = useState(false);
  // useId: id estável entre renders (Math.random trocava o aria-controls a cada render).
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const focusOnOpenRef = useRef<'first' | 'last' | null>(null);

  const close = (returnFocus: boolean) => {
    setIsOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const open = (focus: 'first' | 'last') => {
    focusOnOpenRef.current = focus;
  // Item que deve receber foco assim que o menu abrir via teclado.
  const pendingFocusRef = useRef<number | null>(null);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  const openWithFocus = (index: number) => {
    pendingFocusRef.current = index;
    setIsOpen(true);
  };

  useEffect(() => {
    if (!isOpen || !focusOnOpenRef.current) return;
    const idx = focusOnOpenRef.current === 'last' ? items.length - 1 : 0;
    itemRefs.current[idx]?.focus();
    focusOnOpenRef.current = null;
  }, [isOpen, items.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setIsOpen(false);
    return () => document.removeEventListener('pointerdown', onPointerDown);

  const onTriggerKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open('first');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      open('last');
    } else if (e.key === 'Escape' && isOpen) {
    if (isOpen && pendingFocusRef.current !== null) {
      itemRefs.current[pendingFocusRef.current]?.focus();
      pendingFocusRef.current = null;
    }
    if (!isOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
  const focusItem = (index: number) => {
    const count = items.length;
    if (count === 0) {
      return;
    }
    itemRefs.current[(index + count) % count]?.focus();
  };
  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      openWithFocus(0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      openWithFocus(items.length - 1);
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      close(true);
    }
  };

  const onItemKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const last = items.length - 1;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      itemRefs.current[idx === last ? 0 : idx + 1]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      itemRefs.current[idx === 0 ? last : idx - 1]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      itemRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      itemRefs.current[last]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'Tab') {
      setIsOpen(false);
  const onItemKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusItem(index + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusItem(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusItem(0);
        break;
      case 'End':
        event.preventDefault();
        focusItem(items.length - 1);
        break;
      case 'Escape':
        event.preventDefault();
        close(true);
        break;
      case 'Tab':
        // Não prender o foco: fecha e deixa o Tab seguir o fluxo natural.
        setIsOpen(false);
        break;
      default:
        break;
    }
  };

  return (
    <div ref={rootRef} className="relative inline-block text-left">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={menuId}
        onClick={() => setIsOpen(!isOpen)}
        className="min-h-11 px-4 py-2 aurora-glass-subtle text-ink rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        onClick={() => (isOpen ? close(false) : open('first'))}
        onKeyDown={onTriggerKeyDown}
        className="px-4 py-2 aurora-glass-subtle text-ink rounded focus-visible:ring-2"
        className="px-4 py-2 aurora-glass-subtle text-ink rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
      >
        {triggerLabel}
      </button>

      {isOpen && (
        <div
          id={menuId}
          role="menu"
          className="aurora-glass-pop absolute right-0 mt-2 w-48 max-w-[calc(100vw-2rem)] border rounded shadow-lg z-50 overflow-hidden"
          aria-label={triggerLabel}
          className="aurora-glass-pop absolute right-0 mt-2 w-48 border rounded shadow-lg z-50 overflow-hidden"
        >
          {items.map((item, idx) => (
            <div key={item.label} role="none">
              <button
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                onKeyDown={(e) => onItemKeyDown(e, idx)}
                onClick={() => {
                  item.onClick();
                  close(true);
                }}
                className="aurora-row-hover flex min-h-11 w-full items-center text-left px-4 py-2 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
                onKeyDown={(event) => onItemKeyDown(event, idx)}
                className="aurora-row-hover w-full text-left px-4 py-2 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring"
              >
                {item.label}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
