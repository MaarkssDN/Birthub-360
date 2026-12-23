import { type ReactNode, useCallback, useRef, useState } from 'react';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { BottomSheet } from './BottomSheet.js';
import { Button } from './Button.js';
import { Dialog } from './Dialog.js';

export interface ConfirmOptions {
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** 'danger' usa o botão vermelho (variant="destructive") — ações irreversíveis/de exclusão. */
  variant?: 'default' | 'danger';
}

/**
 * Substitui `window.confirm()` por um diálogo estilizado, reaproveitando o primitivo `Dialog` já
 * existente (foco preso, Escape, backdrop já resolvidos ali). Mantém a mesma forma de uso
 * imperativa que `confirm()` nativo tinha (`if (!(await confirm({...}))) return;`), pra minimizar
 * o diff nos ~14 call sites que já usavam `window.confirm()`/`confirm()` — troca de API, não de
 * fluxo. Renderize `dialog` uma vez no componente que chama `confirm(...)`.
 */
export function useConfirmDialog() {
  const isMobile = useIsMobile();
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      // Novo confirm com um aberto: o anterior resolve como cancelado,
      // nunca fica pendurado sem resposta.
      resolverRef.current?.(false);
      resolverRef.current = resolve;
      setOptions(opts);
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    setOptions(null);
    resolverRef.current?.(value);
    resolverRef.current = null;
  }, []);

  // Mobile (<768px): confirmação vira BottomSheet deslizável com ações
  // empilhadas em largura total (alvo de toque confortável, gesto nativo de
  // arrastar/fechar); desktop mantém o Dialog centrado.
  const dialog = options ? (
    isMobile ? (
      <BottomSheet
        open
        onOpenChange={(open) => {
          if (!open) settle(false);
        }}
        title={options.title}
      >
        <p className="text-sm text-ink-2 leading-relaxed">{options.description}</p>
        <div className="mt-5 flex flex-col gap-2 pb-2">
          <Button
            variant={options.variant === 'danger' ? 'destructive' : 'cosmic'}
            sound="confirm"
            shine={options.variant !== 'danger'}
            className="min-h-11 w-full"
            onClick={() => settle(true)}
          >
            {options.confirmLabel ?? 'Confirmar'}
          </Button>
          <Button
            variant="secondary"
            sound="click"
            className="min-h-11 w-full"
            onClick={() => settle(false)}
          >
            {options.cancelLabel ?? 'Cancelar'}
          </Button>
        </div>
      </BottomSheet>
    ) : (
    <Dialog
      isOpen
      onClose={() => settle(false)}
      title={options.title}
      subtitle={options.description}
      variant={options.variant === 'danger' ? 'classic' : 'cosmic'}
      footer={
        <>
          <Button
            variant="secondary"
            sound="click"
            // Ação irreversível: foco inicial no Cancelar (menos destrutiva).
            autoFocus={options.variant === 'danger'}
            onClick={() => settle(false)}
          >
            {options.cancelLabel ?? 'Cancelar'}
          </Button>
          <Button
            variant={options.variant === 'danger' ? 'destructive' : 'cosmic'}
            sound="confirm"
            shine={options.variant !== 'danger'}
            onClick={() => settle(true)}
          >
            {options.confirmLabel ?? 'Confirmar'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-2 leading-relaxed">{options.description}</p>
    </Dialog>
    )
    />
  ) : null;

  return { confirm, dialog };
}
