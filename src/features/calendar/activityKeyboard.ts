/**
 * Teclado do card de atividade do Calendar — um significado por tecla:
 * - Enter: abre o detalhe, exatamente uma vez.
 * - Space: com permissão de arrastar, é o pickup/drop do dnd-kit
 *   (KeyboardSensor restrito a Space); sem permissão, abre o detalhe
 *   (semântica de botão), também uma vez.
 * Antes, Enter disparava click() + onOpen() (abertura duplicada) e Space
 * disparava click() competindo com o pickup de arrastar.
 */
export interface ActivityCardKeyEvent {
  key: string;
  preventDefault: () => void;
}

export function handleActivityCardKeyDown(
  event: ActivityCardKeyEvent,
  options: {
    canDrag: boolean;
    onOpen: () => void;
    onDragKeyDown?: (event: ActivityCardKeyEvent) => void;
  },
): void {
  if (event.key === 'Enter') {
    event.preventDefault();
    options.onOpen();
    return;
  }
  if (event.key === ' ' || event.key === 'Spacebar') {
    if (options.canDrag) {
      options.onDragKeyDown?.(event);
      return;
    }
    event.preventDefault();
    options.onOpen();
  }
}
