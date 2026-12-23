/* eslint-disable jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- backdrop fecha também por Escape */

import { Filter, Info, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { useFocusTrap } from '../../lib/useFocusTrap.js';
import type { TechToolInfo } from './TechToolLogo.js';

interface ToolTechPopoverProps {
  info: TechToolInfo | null;
  onClose: () => void;
  onFilterByTool?: (toolName: string) => void;
}

export const ToolTechPopover: React.FC<ToolTechPopoverProps> = ({
  info,
  onClose,
  onFilterByTool,
}) => {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useFocusTrap<HTMLDivElement>(Boolean(info), onClose);
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  // Escape fecha; foco vai pro botão Fechar ao abrir e volta pro controle que abriu ao fechar.
  // Tab fica preso no painel (aria-modal): circula entre os focáveis e recaptura se o
  // foco escapar para trás do modal. Escopo do popover em si (sem tocar a API pública nem
  // os 3 consumidores) — o listener é registrado de novo a cada abertura e sempre
  // removido no cleanup, nunca acumula.
  useEffect(() => {
    if (!info) return;
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.tabIndex >= 0);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const focusOutside = !active || !panel.contains(active);
      if (event.shiftKey && (focusOutside || active === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (focusOutside || active === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const previous = previouslyFocusedRef.current;
      if (previous?.isConnected) previous.focus?.();
    };
  }, [info, onClose]);

  if (!info) return null;

  return (
    // Backdrop de diálogo modal: clique fecha por conveniência de mouse/touch, mas o
    // equivalente de teclado é o Escape (tratado no useEffect acima) — o padrão de dismiss
    // por overlay não-focável é o mesmo endossado pelas ARIA Authoring Practices para diálogos,
    // por isso o disable pontual abaixo (mesmo raciocínio já documentado em CrmBoard.tsx).
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
      {/* Backdrop não-focável: Escape é o equivalente de teclado. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black/60 backdrop-blur-xs"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop modal não-focável; equivalente de teclado é o Escape no listener acima.
    // biome-ignore lint/a11y/useKeyWithClickEvents: idem — fechar por teclado é o Escape, não o clique no backdrop.
    <div
      data-testid="tool-tech-popover-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={(event) => {
        // Só fecha se o clique foi no próprio backdrop, não em algo dentro do painel.
        if (event.target === event.currentTarget) onClose();
      }}
    >
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tool-tech-popover-title"
        className="relative bg-surface border border-line text-ink rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-5 animate-in zoom-in-95 duration-300 relative overflow-hidden"
        style={{
          boxShadow: `0 20px 50px -10px ${info.color}25`,
        }}
      >
        {/* Background glow accent */}
        <div
          className="absolute -top-24 -right-24 w-48 h-48 rounded-full blur-3xl opacity-30 pointer-events-none"
          style={{ backgroundColor: info.color }}
        />

        <div className="flex justify-between items-start">
          <div className="flex items-center gap-3">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-xl border shadow-inner"
              style={{
                backgroundColor: info.bgColor,
                borderColor: info.borderColor,
                color: info.color,
              }}
            >
              {info.name.charAt(0)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3
                  id="tool-tech-popover-title"
                  className="text-xl font-bold text-ink tracking-tight"
                >
                  {info.name}
                </h3>
                <span
                  className="text-[10px] uppercase tracking-wider font-extrabold px-2 py-0.5 rounded-full border"
                  style={{
                    backgroundColor: info.bgColor,
                    borderColor: info.borderColor,
                    color: info.color,
                  }}
                >
                  {info.category}
                </span>
              </div>
              <p className="text-xs text-ink-2 mt-0.5 flex items-center gap-1">
                <Info className="w-3 h-3 text-blue-400" />
                Ecossistema Tecnológico Mapeado
              </p>
            </div>
          </div>

          <button
            type="button"
            ref={closeButtonRef}
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-xl text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-surface-2 border border-line rounded-2xl p-4 space-y-2">
          <p className="text-sm text-ink-2 leading-relaxed">{info.description}</p>
        </div>

        <div className="flex items-center gap-3 pt-2">
          {onFilterByTool && (
            <button
              type="button"
              onClick={() => {
                onFilterByTool(info.name);
                onClose();
              }}
              className="flex-1 flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-slate-950 font-bold py-2.5 px-4 rounded-xl transition-colors shadow-md hover:shadow-blue-500/25 motion-safe:active:scale-95"
            >
              <Filter className="w-4 h-4" />
              Filtrar empresas com esta ferramenta
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 bg-surface-2 hover:bg-line text-ink-2 rounded-xl font-medium transition-colors"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
