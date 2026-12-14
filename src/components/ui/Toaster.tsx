import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SoundFX } from '../../lib/soundEffects.js';
import { type ToastMessage, toast } from '../../lib/toast.js';
import { restoreFocusOutside } from './restoreFocus.js';

// WCAG 2 AA compliant contrast
const KIND_STYLES: Record<ToastMessage['kind'], { bg: string; icon: typeof CheckCircle2 }> = {
  success: {
    bg: 'border border-line bg-[color:color-mix(in_srgb,var(--ok)_10%,var(--surface))] text-ink shadow-card',
    icon: CheckCircle2,
  },
  error: {
    bg: 'border border-line bg-[color:color-mix(in_srgb,var(--critical)_10%,var(--surface))] text-ink shadow-card',
    icon: AlertCircle,
  },
  info: {
    bg: 'border border-line bg-surface text-ink shadow-card',
    icon: Info,
  },
};

const AUTO_DISMISS_MS = 4500;

export function Toaster() {
  const reduceMotion = Boolean(useReducedMotion());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Dispensar (botão, arrasto ou timeout) com o foco dentro do toast
  // derrubaria o foco p/ o body: restaura p/ o próximo focável fora
  // dele. Sem foco dentro — timeout com o usuário em outro lugar —
  // restoreFocusOutside não rouba o foco.
  // WCAG 2.2.1/2.2.2: auto-dismiss de 4,5s pausa com ponteiro sobre o
  // toast ou foco dentro dele (quem lê devagar não perde a mensagem);
  // retoma ao sair/desfocar.
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const scheduleDismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.set(
      id,
      setTimeout(() => dismissToastRef.current(id), AUTO_DISMISS_MS),
    );
  }, []);
  const pauseDismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);

  const dismissToast = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    restoreFocusOutside(document.querySelector<HTMLElement>(`[data-toast-id="${id}"]`));
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);
  const dismissToastRef = useRef(dismissToast);
  dismissToastRef.current = dismissToast;

  useEffect(() => {
    return toast.subscribe((message) => {
      if (message.kind === 'success') {
        SoundFX.play('success');
      } else if (message.kind === 'error') {
        SoundFX.play('error');
      } else {
        SoundFX.play('focus');
      }

      setToasts((prev) => [...prev, message]);
      scheduleDismiss(message.id);
    });
  }, [scheduleDismiss]);

  // Contêiner sempre montado (mesmo vazio): live region que nasce junto
  // com o conteúdo é anunciada de forma inconsistente pelos leitores de
  // tela; a região precisa existir antes da inserção do toast.
  return (
    <div className="fixed bottom-6 right-6 z-[100] flex flex-col gap-2.5 max-w-sm pointer-events-none">
      <AnimatePresence>
        {toasts.map((t) => {
          const { bg, icon: Icon } = KIND_STYLES[t.kind];
          return (
            <motion.div
              key={t.id}
              data-toast-id={t.id}
              layout={!reduceMotion}
              initial={{ opacity: 0, y: reduceMotion ? 0 : 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: reduceMotion ? 0 : 0.15 } }}
              transition={{ duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.7}
              onDragEnd={(_e, { offset, velocity }) => {
                if (offset.x > 100 || velocity.x > 500) {
                  dismissToast(t.id);
                }
              }}
              onMouseEnter={() => pauseDismiss(t.id)}
              onMouseLeave={() => scheduleDismiss(t.id)}
              onFocus={() => pauseDismiss(t.id)}
              onBlur={() => scheduleDismiss(t.id)}
              role={t.kind === 'error' ? 'alert' : 'status'}
              aria-live={t.kind === 'error' ? 'assertive' : 'polite'}
              className={`${bg} pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-card px-4 py-3 text-[13px] font-medium`}
            >
              <div
                aria-hidden="true"
                className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[color:color-mix(in_srgb,var(--ink)_5%,var(--surface))]"
              >
                <Icon className="h-4 w-4" strokeWidth={1.5} />
              </div>
              <span className="flex-1 leading-snug">{t.text}</span>
              <button
                type="button"
                onClick={() => {
                  SoundFX.play('click');
                  dismissToast(t.id);
                }}
                aria-label="Fechar notificação"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-[color:color-mix(in_srgb,var(--ink)_5%,transparent)] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
