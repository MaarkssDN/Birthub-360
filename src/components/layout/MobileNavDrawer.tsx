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
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/**
 * Drawer de navegação mobile como diálogo modal de verdade: foco entra no
 * drawer ao abrir, Tab circula dentro dele (não escapa para o conteúdo por
 * trás do backdrop), Escape fecha, o foco volta para o elemento que abriu e
 * o scroll do body fica travado enquanto aberto. Antes era só um overlay
 * visual — teclado/leitor de tela continuavam navegando a página coberta.
 */
  const drawerRef = useRef<HTMLElement | null>(null);
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const drawer = drawerRef.current;
      drawer
        ? Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
            (el) => !el.hasAttribute('hidden') && el.getAttribute('aria-hidden') !== 'true',
          )
        : [];
    focusables()[0]?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      if (e.key !== 'Tab' || !drawer) return;
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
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
      previouslyFocused?.focus();
    };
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
      // Foco fora do diálogo (clique no backdrop, elemento que desmontou):
      // recaptura em vez de deixar o Tab andar pela página atrás do modal.
      if (!active || !drawerRef.current.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === drawerRef.current)) {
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
      // Só devolve se o disparador ainda existe; focar elemento desconectado
      // é no-op e o foco cairia no body sem registro.
      if (previouslyFocused.current?.isConnected) {
        previouslyFocused.current.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      {/* Backdrop: fecha ao clicar, mas fora da ordem de tabulação e da árvore
          de acessibilidade — quem usa teclado/tecnologia assistiva fecha com
          Escape ou pelo botão de fechar dentro do diálogo. É div, não button:
          aria-hidden em elemento focável é violação e o clique focaria o
          backdrop escondido. */}
      <div
        aria-hidden="true"
        data-testid="mobile-nav-backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-overlay/80 backdrop-blur-sm motion-safe:transition-opacity motion-safe:duration-300 motion-safe:animate-fade-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring"
        className="fixed inset-0 bg-overlay/80 backdrop-blur-sm transition-opacity duration-300 motion-safe:animate-fade-in"
      />

      {/* Gaveta da Sidebar Mobile com suporte a Safe Area */}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        id="mobile-nav-drawer"
        aria-label="Navegação móvel"
        tabIndex={-1}
        className="relative z-50 flex h-full w-64 max-w-[85vw] flex-col bg-surface-elevated border-r border-line shadow-2xl motion-safe:animate-slide-in-left pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]"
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
