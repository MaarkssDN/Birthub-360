import * as React from 'react';

type FocusableElement = Element & {
  focus: (options?: FocusOptions) => void;
};

function isFocusableElement(element: Element | null): element is FocusableElement {
  return Boolean(
    element &&
      element !== element.ownerDocument.body &&
      typeof (element as Partial<FocusableElement>).focus === 'function',
  );
}

/**
 * O modo conveniência de Dialog/Drawer não renderiza um Trigger do Radix, então o
 * retorno automático de foco do primitivo não tem destino. Capturamos o elemento ativo
 * em layout effect — antes do autofocus passivo do FocusScope — e o restauramos no
 * fechamento. Se o elemento sumiu ou não aceita foco, não prevenimos o evento e o
 * comportamento padrão do Radix continua valendo.
 */
export function useReturnFocus(isOpen: boolean) {
  const returnFocusRef = React.useRef<Element | null>(null);

  React.useLayoutEffect(() => {
    if (!isOpen) return;

    const activeElement = document.activeElement;
    returnFocusRef.current = isFocusableElement(activeElement) ? activeElement : null;
  }, [isOpen]);

  return React.useCallback((event: Event) => {
    const target = returnFocusRef.current;
    if (!isFocusableElement(target) || !target.isConnected) return;

    target.focus();
    if (target.ownerDocument.activeElement === target) {
      event.preventDefault();
    }
  }, []);
}
