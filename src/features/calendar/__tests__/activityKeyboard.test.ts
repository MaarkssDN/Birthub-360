import { describe, expect, it, vi } from 'vitest';
import { handleActivityCardKeyDown } from '../activityKeyboard.js';

function keyEvent(key: string) {
  return { key, preventDefault: vi.fn() };
}

describe('handleActivityCardKeyDown', () => {
  it('Enter abre exatamente uma vez (sem click duplicado)', () => {
    const onOpen = vi.fn();
    const onDragKeyDown = vi.fn();
    const event = keyEvent('Enter');
    handleActivityCardKeyDown(event, { canDrag: true, onOpen, onDragKeyDown });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onDragKeyDown).not.toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('Space com canDrag delega ao dnd-kit e não abre', () => {
    const onOpen = vi.fn();
    const onDragKeyDown = vi.fn();
    const event = keyEvent(' ');
    handleActivityCardKeyDown(event, { canDrag: true, onOpen, onDragKeyDown });
    expect(onDragKeyDown).toHaveBeenCalledTimes(1);
    expect(onDragKeyDown).toHaveBeenCalledWith(event);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('Space sem canDrag abre uma vez (semântica de botão)', () => {
    const onOpen = vi.fn();
    const event = keyEvent(' ');
    handleActivityCardKeyDown(event, { canDrag: false, onOpen });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('outras teclas não abrem nem delegam', () => {
    const onOpen = vi.fn();
    const onDragKeyDown = vi.fn();
    handleActivityCardKeyDown(keyEvent('ArrowRight'), { canDrag: true, onOpen, onDragKeyDown });
    handleActivityCardKeyDown(keyEvent('Tab'), { canDrag: false, onOpen, onDragKeyDown });
    expect(onOpen).not.toHaveBeenCalled();
    expect(onDragKeyDown).not.toHaveBeenCalled();
  });
});
