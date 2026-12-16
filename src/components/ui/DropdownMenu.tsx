import type React from 'react';
import { type KeyboardEvent, useId, useRef, useState } from 'react';

export interface DropdownMenuProps {
  triggerLabel: string;
  items: Array<{ label: string; onClick: () => void }>;
}

export const DropdownMenu: React.FC<DropdownMenuProps> = ({ triggerLabel, items }) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const close = (focusTrigger = false) => {
    setIsOpen(false);
    if (focusTrigger) triggerRef.current?.focus();
  };

  const focusItem = (index: number) => {
    const last = items.length - 1;
    const next = index < 0 ? last : index > last ? 0 : index;
    itemRefs.current[next]?.focus();
  };

  // Padrão menu WAI-ARIA: setas/Home/End navegam, Esc fecha e devolve foco, Tab fecha.
  const onMenuKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusItem(index + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusItem(index - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusItem(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusItem(items.length - 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Tab') close();
  };

  return (
    <div className="relative inline-block text-left">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={menuId}
        onClick={() => setIsOpen(!isOpen)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setIsOpen(true);
            requestAnimationFrame(() =>
              focusItem(event.key === 'ArrowDown' ? 0 : items.length - 1),
            );
          } else if (event.key === 'Escape' && isOpen) close(true);
        }}
        className="px-4 py-2 aurora-glass-subtle text-ink rounded focus-visible:ring-2"
      >
        {triggerLabel}
      </button>

      {isOpen && (
        <div
          id={menuId}
          role="menu"
          className="aurora-glass-pop absolute right-0 mt-2 w-48 border rounded shadow-lg z-50 overflow-hidden"
        >
          {items.map((item, idx) => (
            <div key={idx} role="none">
              <button
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                onKeyDown={(event) => onMenuKeyDown(event, idx)}
                onClick={() => {
                  item.onClick();
                  close(true);
                }}
                className="aurora-row-hover w-full text-left px-4 py-2 text-ink"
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
