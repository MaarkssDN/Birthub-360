// Ao dispensar um elemento que contém o foco (Alert, toast, dica), o
// nó focado some do DOM e o foco cairia no body — o usuário de teclado
// perde o lugar. Move p/ o próximo focável fora do elemento (ou o
// anterior, se não houver). Se o foco NÃO está dentro (timeout ou
// dispensa programática com o usuário em outro lugar), não rouba foco.
export function restoreFocusOutside(root: HTMLElement | null): void {
  if (!root?.contains(document.activeElement)) return;
  const focusables = Array.from(
    document.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter(
    (el) =>
      !root.contains(el) &&
      !el.hidden &&
      el.getAttribute('aria-hidden') !== 'true' &&
      !el.closest('[aria-hidden="true"]'),
  );
  const after = focusables.find(
    (el) => root.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  (after ?? focusables[focusables.length - 1])?.focus();
}
