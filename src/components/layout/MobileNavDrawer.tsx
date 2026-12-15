import { useEffect, useRef } from 'react';
import { Sidebar } from './Sidebar.js';
import type { TabType } from './tabMeta.js';

interface MobileNavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab?: string;
  onSelectTab?: (tab: string) => void;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function MobileNavDrawer({ isOpen, onClose, activeTab }: MobileNavDrawerProps) {
  const drawerRef = useRef<HTMLElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  // Ref para o efeito de foco depender só de isOpen: trocar a identidade de
  // onClose com o drawer aberto não deve roubar/devolver foco.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    // Guarda quem abriu o drawer para devolver o foco ao fechar e move o
    // foco inicial para dentro dele (primeiro focável, ou o próprio drawer).
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const drawer = drawerRef.current;
    const firstFocusable = drawer?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    (firstFocusable ?? drawer)?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      // Trap simples de Tab: mantém o foco circulando dentro do drawer.
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusables = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusables.length === 0) {
        e.preventDefault();
        drawerRef.current.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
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
      previouslyFocusedRef.current?.focus();
      previouslyFocusedRef.current = null;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      {/* Backdrop decorativo: não focável; o fechamento por teclado é via
          Escape e pelos controles dentro do drawer. */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-overlay/80 backdrop-blur-sm transition-opacity duration-300 animate-fade-in"
      />

      {/* Gaveta da Sidebar Mobile com suporte a Safe Area */}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Navegação móvel"
        tabIndex={-1}
        className="relative z-50 flex h-full w-64 max-w-[85vw] flex-col bg-surface-elevated border-r border-line shadow-2xl animate-slide-in-left pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] focus:outline-none"
      >
        <Sidebar activeTab={activeTab as TabType} onCloseMobile={onClose} mobileOpen={isOpen} />
      </aside>
    </div>
  );
}
