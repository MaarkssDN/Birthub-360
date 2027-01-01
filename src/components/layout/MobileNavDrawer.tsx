import { useEffect, useRef } from 'react';
import { Sidebar } from './Sidebar.js';
import type { TabType } from './tabMeta.js';

interface MobileNavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab?: string;
  onSelectTab?: (tab: string) => void;
}

// Mesmo seletor/estratégia de trap de foco já usada em CommandPalette/Drawer.
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function MobileNavDrawer({ isOpen, onClose, activeTab }: MobileNavDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // M-3 (auditoria M03 do PR #832): o drawer declara aria-modal, então o foco
  // precisa ficar contido nele — foco inicial no primeiro elemento focável,
  // Tab/Shift+Tab cíclicos dentro do diálogo e retorno do foco ao elemento
  // que abriu o drawer ao fechar.
  useEffect(() => {
    if (!isOpen) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => {
      const first = drawerRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (first ?? drawerRef.current)?.focus();
    });

    const handleTabTrap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !drawerRef.current) return;
      const focusable = drawerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusable.length === 0) {
        event.preventDefault();
        drawerRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === drawerRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleTabTrap);

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', handleTabTrap);
      previouslyFocused.current?.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      {/* Backdrop: fecha ao clicar, mas fora da ordem de tabulação e da árvore
          de acessibilidade — quem usa teclado/tecnologia assistiva fecha com
          Escape ou pelo botão de fechar dentro do diálogo. */}
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="fixed inset-0 bg-overlay/80 backdrop-blur-sm motion-safe:transition-opacity motion-safe:duration-300 motion-safe:animate-fade-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring"
      />

      {/* Gaveta da Sidebar Mobile com suporte a Safe Area */}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Navegação móvel"
        tabIndex={-1}
        className="relative z-50 flex h-full w-64 max-w-[85vw] flex-col bg-surface-elevated border-r border-line shadow-2xl motion-safe:animate-slide-in-left pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]"
      >
        <Sidebar activeTab={activeTab as TabType} onCloseMobile={onClose} mobileOpen={isOpen} />
      </aside>
    </div>
  );
}
