/**
 * BottomSheet — wrapper sobre Vaul (https://github.com/emilkowalski/vaul)
 *
 * Substitui modais/drawers em viewports mobile (< 768px) por um bottom sheet
 * deslizável nativo-like, mantendo o Drawer.tsx existente para desktop.
 *
 * Uso:
 *   <BottomSheet open={open} onOpenChange={setOpen} title="Detalhe">
 *     ...conteúdo...
 *   </BottomSheet>
 */
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { type ReactNode, useState } from 'react';
import { type ReactNode, useId } from 'react';
import { Drawer } from 'vaul';

interface BottomSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  children: ReactNode;
  /** Snap points em fração da viewport (ex.: [0.5, 1]). Default: [0.85] */
  snapPoints?: (number | string)[];
  /** Índice do snap point ativo inicial. */
  defaultSnapPoint?: number | string | null;
}

export function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  snapPoints = [0.85],
  defaultSnapPoint = 0.85,
}: BottomSheetProps) {
  // Snap controlado de verdade: antes setActiveSnapPoint era noop e o gesto de
  // arrastar entre snap points nunca mudava o ponto ativo.
  const [activeSnapPoint, setActiveSnapPoint] = useState<number | string | null>(
    defaultSnapPoint,
  );
  const descriptionId = useId();
  return (
    <Drawer.Root
      open={open}
      onOpenChange={onOpenChange}
      snapPoints={snapPoints}
      activeSnapPoint={activeSnapPoint}
      setActiveSnapPoint={setActiveSnapPoint}
      // shouldScaleBackground=true aplica o efeito visual de zoom na página ao abrir
      shouldScaleBackground
    >
      <Drawer.Portal>
        {/* Overlay semi-transparente */}
        <Drawer.Overlay className="aurora-scrim fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" />

        {/* Painel deslizável */}
        <Drawer.Content
          className="aurora-glass-pop fixed bottom-0 left-0 right-0 z-50 flex max-h-[92dvh] flex-col rounded-t-2xl border-t border-line bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          aria-describedby="bottom-sheet-description"
          className="aurora-glass-pop fixed bottom-0 left-0 right-0 z-50 flex flex-col rounded-t-2xl border-t border-line bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          aria-describedby={description ? descriptionId : undefined}
        >
          {/* Handle de arraste */}
          <div
            className="mx-auto mt-3 h-1.5 w-12 flex-shrink-0 rounded-full bg-line"
            aria-hidden="true"
          />

          {/* Fechar sem gesto: swipe/Escape/overlay não bastam para teclado e
              leitor de tela — botão nomeado, alvo de 44px (id4040). */}
          <Drawer.Close
            aria-label="Fechar painel"
            className="absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-full text-ink-2 hover:bg-[color:color-mix(in_srgb,var(--ink)_5%,transparent)] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </Drawer.Close>

          {/* Header opcional */}
          <div className="relative px-6 pb-2 pt-4">
            <Drawer.Title
              className={title ? 'pr-12 text-base font-bold text-ink' : 'sr-only'}
            >
              {title ?? 'Detalhes'}
            </Drawer.Title>
            <Drawer.Description
              id="bottom-sheet-description"
              className={description ? 'mt-0.5 pr-12 text-xs text-ink-2' : 'sr-only'}
            >
              {description ?? 'Painel deslizante'}
            </Drawer.Description>
            <Drawer.Close
              type="button"
              aria-label="Fechar painel"
              className="absolute right-3 top-2 grid h-11 w-11 place-items-center rounded-full text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </Drawer.Close>
          </div>
          {!title && (
            // Radix/Vaul exige Title para nomear o diálogo; sem título visível,
            // mantém nome acessível sem alterar o layout.
            <Drawer.Title className="sr-only">Painel</Drawer.Title>
          )}
          {(title || description) && (
            <div className="px-6 pb-2 pt-4">
              {title && (
                <Drawer.Title className="text-base font-bold text-ink">{title}</Drawer.Title>
              )}
              {description && (
                <Drawer.Description id={descriptionId} className="mt-0.5 text-xs text-ink-2">
                  {description}
                </Drawer.Description>
              )}
            </div>
          )}

          {/* Conteúdo com scroll próprio */}
          {/* pb = 1.5rem (pb-6) + safe-area-inset-bottom: a classe `pb-safe-area-inset-bottom`
              não existia em nenhum CSS/Tailwind (referência morta — auditoria DEM-20261115-001);
              substituída por arbitrary value que soma o inset real do notch/home indicator. */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-6 pb-[calc(1.5rem_+_env(safe-area-inset-bottom,0px))]">
            {children}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
