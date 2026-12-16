import { useEffect, useRef } from 'react';

// WCAG 2.5.2 (cancelamento de ponteiro): o Radix modal defere o fechamento
// ao pressionar fora p/ o click, mas o click dispara no ancestral comum
// mesmo soltando dentro do diálogo — arrastar de volta não cancela. Aqui
// rastreamos down/up: se o pointerdown foi fora e o pointerup foi dentro,
// vetamos o fechamento (preventDefault no onPointerDownOutside do Radix,
// que dispara durante o click). Clique completo fora fecha como antes;
// clique sintético sem pointerdown (teclado/AT) também fecha.
export function usePointerCancelOutside(open: boolean) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const downOutsideRef = useRef<boolean | null>(null);
  const upOutsideRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (!open) {
      downOutsideRef.current = null;
      upOutsideRef.current = null;
      return;
    }
    const isOutside = (event: PointerEvent) => {
      const content = contentRef.current;
      return !(content && event.target instanceof Node && content.contains(event.target));
    };
    const onPointerDown = (event: PointerEvent) => {
      // button undefined só em evento sintético (jsdom); navegador real sempre numera.
      downOutsideRef.current =
        (event.button === 0 || event.button === undefined) && isOutside(event);
      upOutsideRef.current = null;
    };
    const onPointerUp = (event: PointerEvent) => {
      upOutsideRef.current = isOutside(event);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
    };
  }, [open]);

  const onPointerDownOutside = (event: {
    preventDefault: () => void;
    detail: { originalEvent: PointerEvent };
  }) => {
    // Botão direito/meio fora não fecha (menu de contexto não é dispensa).
    const button = event.detail.originalEvent.button;
    if (button !== 0 && button !== undefined) {
      event.preventDefault();
      return;
    }
    if (downOutsideRef.current === true && upOutsideRef.current === false) {
      event.preventDefault();
    }
    downOutsideRef.current = null;
    upOutsideRef.current = null;
  };

  return { contentRef, onPointerDownOutside };
}
