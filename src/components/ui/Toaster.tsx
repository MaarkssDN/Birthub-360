import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../lib/motion.js';
import { SoundFX } from '../../lib/soundEffects.js';
import { type ToastMessage, toast } from '../../lib/toast.js';

// WCAG 2 AA compliant contrast
const KIND_STYLES: Record<ToastMessage['kind'], { bg: string; icon: typeof CheckCircle2 }> = {
  success: {
    bg: 'border border-line bg-[color:color-mix(in_srgb,var(--ok)_10%,var(--surface))] text-ink shadow-card',
    icon: CheckCircle2,
  },
  error: {
    bg: 'border border-line bg-[color:color-mix(in_srgb,var(--critical)_10%,var(--surface))] text-ink shadow-card',
    icon: AlertTriangle,
  },
  info: {
    bg: 'border border-line bg-surface text-ink shadow-card',
    icon: Info,
  },
};

const AUTO_DISMISS_MS = 4500;

export function Toaster() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const prefersReduced = usePrefersReducedMotion();
  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const scheduleDismiss = (id: string) => {
    clearTimeout(timersRef.current.get(id));
    timersRef.current.set(
      id,
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, AUTO_DISMISS_MS),
    );
  };
  // WCAG 2.2.1: pausar o auto-dismiss enquanto hover/foco estiver no toast.
  const pauseDismiss = (id: string) => clearTimeout(timersRef.current.get(id));
  // Regiões live persistentes (ressalva id3734): montadas desde o início,
  // antes de qualquer toast, para a tecnologia assistiva registrar a região
  // e anunciar o conteúdo inserido depois. Guardam o último anúncio de cada
  // polidez; a chave por id força novo nó mesmo com texto repetido.
  const [announcements, setAnnouncements] = useState<{
    polite?: ToastMessage;
    assertive?: ToastMessage;
  }>({});

  useEffect(() => {
    return toast.subscribe((message) => {
      if (message.kind === 'success') {
        SoundFX.play('success');
      } else if (message.kind === 'error') {
        SoundFX.play('error');
      } else {
        SoundFX.play('focus');
      }

      setAnnouncements((prev) =>
        message.kind === 'error' ? { ...prev, assertive: message } : { ...prev, polite: message },
      );
      setToasts((prev) => [...prev, message]);
      scheduleDismiss(message.id);
    });
  }, []);

  // Região live persistente (mesmo padrão do ToastContainer do voice-hub):
  // nunca retornar null vazio — região inserida junto com o conteúdo não é
  // anunciada de forma confiável por leitores de tela. Erro mantém
  // role="alert" assertivo aninhado por toast.
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-6 right-6 z-[100] flex flex-col gap-2.5 max-w-sm pointer-events-none"
    >
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcements.polite && (
          <span key={announcements.polite.id}>{announcements.polite.text}</span>
        )}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only">
        {announcements.assertive && (
          <span key={announcements.assertive.id}>{announcements.assertive.text}</span>
        )}
      </div>
      <div className="fixed bottom-6 right-6 z-[100] flex flex-col gap-2.5 max-w-sm pointer-events-none">
        <AnimatePresence>
          {toasts.map((t) => {
            const { bg, icon: Icon } = KIND_STYLES[t.kind];
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.15 } }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.7}
                onDragEnd={(_e, { offset, velocity }) => {
                  if (offset.x > 100 || velocity.x > 500) {
                    setToasts((prev) => prev.filter((x) => x.id !== t.id));
                  }
    // z-toast (1080, escala design-v2): acima do dock/voz (900), do backdrop/painel
    // Chatbook (999/1000), da CommandPalette (1000) e do painel do dock (1002) —
    // feedback de ação não pode nascer coberto nem expirar atrás de overlay.
    <div className="fixed bottom-6 right-6 z-toast flex flex-col gap-2.5 max-w-sm pointer-events-none">
    <div className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))] right-6 z-[100] flex flex-col gap-2.5 max-w-sm pointer-events-none">
      <AnimatePresence>
        {toasts.map((t) => {
          const { bg, icon: Icon } = KIND_STYLES[t.kind];
          return (
            <motion.div
              key={t.id}
              layout
              initial={prefersReduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.7}
              onDragEnd={(_e, { offset, velocity }) => {
                if (offset.x > 100 || velocity.x > 500) {
                  setToasts((prev) => prev.filter((x) => x.id !== t.id));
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
              <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[color:color-mix(in_srgb,var(--ink)_5%,var(--surface))]">
                <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              </div>
              <span className="flex-1 leading-snug">{t.text}</span>
              <button
                type="button"
                onClick={() => {
                  SoundFX.play('click');
                  setToasts((prev) => prev.filter((x) => x.id !== t.id));
                }}
                className={`${bg} pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-card px-4 py-3 text-[13px] font-medium`}
                aria-label="Fechar notificação"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-[color:color-mix(in_srgb,var(--ink)_5%,transparent)] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                className="grid h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-[color:color-mix(in_srgb,var(--ink)_5%,transparent)] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[color:color-mix(in_srgb,var(--ink)_5%,var(--surface))]">
                  <Icon className="h-4 w-4" strokeWidth={1.5} />
                </div>
                <span className="flex-1 leading-snug">{t.text}</span>
                <button
                  type="button"
                  onClick={() => {
                    SoundFX.play('click');
                    setToasts((prev) => prev.filter((x) => x.id !== t.id));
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
    </>
  );
}
