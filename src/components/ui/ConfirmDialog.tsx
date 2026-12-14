import { type ReactNode, useCallback, useId, useRef, useState } from 'react';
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
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);
  const descriptionId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setOptions(opts);
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    setOptions(null);
    resolverRef.current?.(value);
    resolverRef.current = null;
  }, []);

  const dialog = options ? (
    <Dialog
      isOpen
      alert
      describedById={descriptionId}
      // Foco inicial no Cancelar: Enter acidental não confirma ação destrutiva.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        cancelRef.current?.focus();
      }}
      onClose={() => settle(false)}
      title={options.title}
      variant={options.variant === 'danger' ? 'classic' : 'cosmic'}
      footer={
        <>
          <Button ref={cancelRef} variant="secondary" sound="click" onClick={() => settle(false)}>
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
      <p id={descriptionId} className="text-sm text-ink-2 leading-relaxed">
        {options.description}
      </p>
    </Dialog>
  ) : null;

  return { confirm, dialog };
}
