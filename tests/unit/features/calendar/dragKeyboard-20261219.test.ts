import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const calendar = readFileSync('src/features/calendar/components/Calendar.tsx', 'utf8');
const crmBoard = readFileSync('src/components/CrmBoard.tsx', 'utf8');
const toaster = readFileSync('src/components/ui/Toaster.tsx', 'utf8');

describe('drag só-mouse sem alternativa de teclado (Mia 35)', () => {
  it('Calendar registra KeyboardSensor Space/Esc além do PointerSensor', () => {
    expect(calendar).toContain('useSensor(KeyboardSensor');
    expect(calendar).toContain('start: [KeyboardCode.Space]');
    expect(calendar).toContain('cancel: [KeyboardCode.Esc]');
    expect(calendar).toContain('coordinateGetter: dayKeyboardCoordinateGetter');
    // setas por dia/semana
    expect(calendar).toContain("event.code === 'ArrowDown'");
    expect(calendar).toContain('? 7');
  });

  it('Space não colide mais com abrir detalhe; Enter abre', () => {
    expect(calendar).toContain("if (canDrag && e.key === ' ')");
    expect(calendar).not.toContain('e.currentTarget.click()');
  });

  it('drag em components já tinha alternativa (sem regressão)', () => {
    // CrmBoard: Pointer+Touch+Keyboard
    expect(crmBoard).toContain('useSensor(KeyboardSensor');
    // Toaster drag-x tem botão fechar focável + auto-dismiss
    expect(toaster).toContain('aria-label="Fechar notificação"');
  });
});
