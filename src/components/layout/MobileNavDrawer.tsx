import { useEffect, useRef } from 'react';
import { Sidebar } from './Sidebar.js';
import type { TabType } from './tabMeta.js';

interface MobileNavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab?: string;
  onSelectTab?: (tab: string) => void;
}

export function MobileNavDrawer({ isOpen, onClose, activeTab }: MobileNavDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusables = () =>
      Array.from(
        drawerRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true');
    focusables()[0]?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      {/* Backdrop Semântico e Acessível */}
      <button
        type="button"
        aria-label="Fechar menu de navegação"
        onClick={onClose}
        className="fixed inset-0 bg-overlay/80 backdrop-blur-sm transition-opacity duration-300 animate-fade-in"
      />

      {/* Gaveta da Sidebar Mobile com suporte a Safe Area */}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Navegação móvel"
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchMove={(e) => {
          const startX = touchStartX.current;
          const currentX = e.touches[0]?.clientX;
          // Swipe horizontal para a esquerda fecha a gaveta (gesto nativo de
          // drawer); limiar de 64px evita fechar em rolagem vertical/diagonal.
          if (startX !== null && currentX !== undefined && startX - currentX > 64) {
            touchStartX.current = null;
            onClose();
          }
        }}
        onTouchEnd={() => {
          touchStartX.current = null;
        }}
        className="relative z-50 flex h-full w-64 max-w-[85vw] flex-col bg-surface-elevated border-r border-line shadow-2xl animate-slide-in-left pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]"
      >
        <Sidebar activeTab={activeTab as TabType} onCloseMobile={onClose} mobileOpen={isOpen} />
      </aside>
    </div>
  );
}
