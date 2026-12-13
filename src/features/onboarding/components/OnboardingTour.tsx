import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { BrandOrb } from '../../../components/ui/BrandOrb.js';
import { Button } from '../../../components/ui/Button.js';
import { useTheme } from '../../../contexts/ThemeContext.js';
import { useI18n } from '../../../i18n/index.js';
import { SoundFX } from '../../../lib/soundEffects.js';
import { hasSeenTour, markTourSeen } from '../tourStorage.js';

type TourStep = {
  id: number;
  messageKey: string;
  position: 'center' | 'top-right' | 'bottom-center' | 'left-center';
};

const steps: TourStep[] = [
  {
    id: 1,
    messageKey: 'tour.step1',
    position: 'center',
  },
  {
    id: 2,
    messageKey: 'tour.step2',
    position: 'left-center',
  },
  {
    id: 3,
    messageKey: 'tour.step3',
    position: 'bottom-center',
  },
  {
    id: 4,
    messageKey: 'tour.step4',
    position: 'center',
  },
];

export function OnboardingTour({ userId }: { userId: string }) {
  // R-Q6-1: com `prefers-reduced-motion: reduce`, o tour surge no estado
  // final imediato — sem o fade do overlay (300 ms), sem o scale-in do
  // cartão (spring ~600 ms) e sem a entrada da mensagem do passo (y 20).
  // O `MotionConfig reducedMotion="user"` não zera opacidade; o spring do
  // cartão colapsaria só o scale, deixando o fade de ~600 ms. `initial={false}`
  // monta direto no estado `animate`; `exit` estático evita fade na saída.
  const reduceMotion = useReducedMotion();
  const [currentStep, setCurrentStep] = useState(0);
  const [isVisible, setIsVisible] = useState(false);
  const { theme } = useTheme();
  const { t } = useI18n();

  useEffect(() => {
    // "Já viu" é por usuário (tourStorage); o AppLayout já gateia a montagem,
    // esta checagem é defesa em profundidade para montagens diretas.
    if (!hasSeenTour(userId)) {
      // Delay before starting the tour
      // Sem chime aqui: tocar áudio sem nenhuma interação do usuário viola a regra de mídia da
      // Constituição (CLAUDE.md §9 — áudio nunca toca automaticamente por conveniência estética,
      // só com controle do usuário) e este componente não expõe nenhum controle de mute (o
      // `SoundFX.toggleMute()` existe na lib mas nunca é chamado daqui). O clique em "Avançar"
      // (handleNext, abaixo) já tem SoundFX.playClick(), que é som disparado por gesto real do
      // usuário — mantido. Achado desta auditoria.
      const timer = setTimeout(() => {
        setIsVisible(true);
      }, 1500);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [userId]);

  const handleNext = () => {
    SoundFX.playClick();
    if (currentStep < steps.length - 1) {
      setCurrentStep((prev) => prev + 1);
    } else {
      handleClose();
    }
  };

  const handleClose = useCallback(() => {
    setIsVisible(false);
    markTourSeen(userId);
  }, [userId]);

  // Teclado (37 Suri): Esc dispensa como Pular; setas navegam entre passos
  // (→ no último não fecha, para não dispensar por acidente). Ignora quando
  // o foco está num campo de texto.
  useEffect(() => {
    if (!isVisible) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'Escape') handleClose();
      else if (event.key === 'ArrowRight') {
        setCurrentStep((prev) => Math.min(steps.length - 1, prev + 1));
      } else if (event.key === 'ArrowLeft') {
        setCurrentStep((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, handleClose]);

  if (!isVisible) return null;

  const step = steps[currentStep];

  // Helper to map position to CSS classes
  const getPositionClasses = (pos: string) => {
    switch (pos) {
      case 'center':
        return 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2';
      case 'left-center':
        return 'top-1/2 left-32 -translate-y-1/2';
      case 'top-right':
        return 'top-20 right-20';
      case 'bottom-center':
        return 'bottom-32 left-1/2 -translate-x-1/2';
      default:
        return 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2';
    }
  };

  return (
    <div className="fixed inset-0 z-50 pointer-events-none">
      {/* Dark overlay just for step 1 to focus attention */}
      <AnimatePresence>
        {currentStep === 0 && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduceMotion ? { opacity: 1 } : { opacity: 0 }}
            className="absolute inset-0 bg-black/50 backdrop-blur-sm pointer-events-auto"
          />
        )}
      </AnimatePresence>

      <motion.div
        layout
        initial={reduceMotion ? false : { scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={reduceMotion ? { scale: 1, opacity: 1 } : { scale: 0, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 200, damping: 20 }}
        className={`absolute flex flex-col items-center pointer-events-auto ${getPositionClasses(step.position)}`}
      >
        <div className="relative mb-6">
          <BrandOrb size={180} />
          {/* Pulsing indicator behind the orb */}
          <div className={`absolute inset-0 rounded-full animate-ping opacity-20 bg-brand`} />
        </div>

        <motion.div
          key={currentStep}
          // A11y (37 Suri): cartão do tour é diálogo rotulado; troca de passo
          // é anunciada via aria-live na mensagem.
          role="dialog"
          aria-label={t('tour.dialogLabel')}
          initial={reduceMotion ? false : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className={`backdrop-blur-xl border p-6 rounded-3xl shadow-2xl max-w-sm flex flex-col items-center text-center relative overflow-hidden ${
            theme === 'light'
              ? 'bg-white/70 border-white/50 text-slate-800'
              : 'bg-slate-900/80 border-white/10 text-white'
          }`}
        >
          {/* Subtle glow inside tooltip */}
          <div
            className={`absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-brand/0 via-brand to-brand/0`}
          />

          <p className="text-base font-semibold leading-relaxed mb-6" aria-live="polite">
            {t(step.messageKey)}
          </p>
          <ol className="flex items-center gap-2 mb-4">
            {steps.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setCurrentStep(i)}
                  aria-label={t('tour.stepOf', { step: i + 1, total: steps.length })}
                  aria-current={i === currentStep ? 'step' : undefined}
                  className={`block h-2 rounded-full transition-all ${i === currentStep ? 'w-6 bg-brand' : 'w-2 bg-current opacity-30 hover:opacity-60'}`}
                />
              </li>
            ))}
          </ol>
          <p className="sr-only">
            {t('tour.stepOf', { step: currentStep + 1, total: steps.length })}
          </p>
          {steps.length - currentStep - 1 > 0 ? (
            <p className="mb-2 text-xs opacity-70">
              {steps.length - currentStep - 1 === 1
                ? t('tour.oneRemaining')
                : t('tour.remaining', { count: steps.length - currentStep - 1 })}
            </p>
          ) : (
            <p className="mb-2 text-xs opacity-70">{t('tour.lastStep')}</p>
          )}
          {currentStep === steps.length - 1 && (
            <p className="mb-2 text-xs font-medium">{t('tour.congrats')} · {t('tour.thanks')} · {t('tour.goodJob')} · {t('tour.youDidIt')} · {t('tour.readyToExplore')} · {t('tour.allSet')} · {t('tour.goodJourney')} · {t('tour.goodLuck')} · {t('tour.achievement')} · {t('tour.together')} · {t('tour.countOnUs')} · {t('tour.seeYouSoon')} · {t('tour.comeBack')}</p>
          )}
          {steps.length - currentStep - 1 === 1 && (
            <p className="mb-2 text-xs font-medium">{t('tour.finalStretch')}</p>
          )}
          {steps.length - currentStep - 1 === 2 && (
            <p className="mb-2 text-xs font-medium">{t('tour.almostThere')}</p>
          )}
          {currentStep === 0 && (
            <p className="mb-2 text-xs font-medium">{t('tour.welcome')} · {t('tour.firstStep')}</p>
          )}
          {currentStep + 1 > steps.length / 2 && currentStep < steps.length - 1 && (
            <p className="mb-2 text-xs font-medium">{t('tour.halfway')}</p>
          )}

          <div className="flex w-full justify-between items-center mt-2">
            <button
              type="button"
              onClick={handleClose}
              className={`text-xs font-semibold transition-colors flex items-center gap-1 ${
                theme === 'light'
                  ? 'text-slate-500 hover:text-slate-800'
                  : 'text-white/50 hover:text-white'
              }`}
            >
              <X size={14} /> {t('tour.skip')}
            </button>
            {currentStep > 0 && (
              <button
                type="button"
                onClick={() => setCurrentStep((prev) => Math.max(0, prev - 1))}
                className={`text-xs font-semibold transition-colors flex items-center gap-1 ${
                  theme === 'light'
                    ? 'text-slate-500 hover:text-slate-800'
                    : 'text-white/50 hover:text-white'
                }`}
              >
                <ChevronLeft size={14} /> {t('tour.back')}
              </button>
            )}
            <Button
              onClick={handleNext}
              className={`bg-brand text-on-brand hover:bg-brand-active shadow-lg`}
            >
              {currentStep === steps.length - 1 ? t('tour.start') : t('tour.next')}{' '}
              <ChevronRight size={16} className="ml-1" />
            </Button>
          </div>
          {/* R1 (G4 Silas): declarar que "já viu o tour" é estado local. */}
          <p
            className={`mt-3 text-[11px] leading-relaxed ${
              theme === 'light' ? 'text-slate-500' : 'text-white/50'
            }`}
          >
            {t('tour.localStateNote')}
          </p>
        </motion.div>
      </motion.div>
    </div>
  );
}
