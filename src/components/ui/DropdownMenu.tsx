import type React from 'react';
import { useState } from 'react';

export interface DropdownMenuProps {
  triggerLabel: string;
  items: Array<{ label: string; onClick: () => void }>;
}

export const DropdownMenu: React.FC<DropdownMenuProps> = ({ triggerLabel, items }) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = `dropdown-${Math.random().toString(36).substring(2, 6)}`;

  return (
    <div className="relative inline-block text-left">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-controls={menuId}
        onClick={() => setIsOpen(!isOpen)}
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
                type="button"
                role="menuitem"
                onClick={() => {
                  item.onClick();
                  setIsOpen(false);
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
