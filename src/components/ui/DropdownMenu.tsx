import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';

export interface DropdownMenuProps {
  triggerLabel: string;
  items: Array<{ label: string; onClick: () => void }>;
}

export const DropdownMenu: React.FC<DropdownMenuProps> = ({ triggerLabel, items }) => {
  const [isOpen, setIsOpen] = useState(false);
  // useId: id estável entre renders (Math.random trocava o aria-controls a cada render).
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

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

  return (
    <div ref={rootRef} className="relative inline-block text-left">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={menuId}
        onClick={() => setIsOpen(!isOpen)}
        className="min-h-11 px-4 py-2 aurora-glass-subtle text-ink rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        {triggerLabel}
      </button>

      {isOpen && (
        <div
          id={menuId}
          role="menu"
          className="aurora-glass-pop absolute right-0 mt-2 w-48 max-w-[calc(100vw-2rem)] border rounded shadow-lg z-50 overflow-hidden"
        >
          {items.map((item, idx) => (
            <div key={idx} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  item.onClick();
                  setIsOpen(false);
                }}
                className="aurora-row-hover flex min-h-11 w-full items-center text-left px-4 py-2 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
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
