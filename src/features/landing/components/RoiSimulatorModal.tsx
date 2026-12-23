import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Info,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  type HeroVariant,
  trackRoiSimulatorConverted,
} from '../../../lib/analytics/conversionTelemetry.js';
import { SoundFX } from '../../../lib/soundEffects.js';

export interface RoiSimulatorModalProps {
  isOpen: boolean;
  variant?: HeroVariant;
  onClose: () => void;
  onProceedToLogin: () => void;
}

export function RoiSimulatorModal({
  isOpen,
  variant = 'A',
  onClose,
  onProceedToLogin,
}: RoiSimulatorModalProps) {
  const [dealsCount, setDealsCount] = useState<number>(50);
  const [avgTicket, setAvgTicket] = useState<number>(30000);
  const [leakRate, setLeakRate] = useState<number>(35);
  const [recoveryRate, setRecoveryRate] = useState<number>(30);

  const modalRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  // Cálculos transparentes: pipeline total → pipeline em risco → receita recuperável estimada
  const pipelineTotal = dealsCount * avgTicket;
  const monthlyAtRiskPipeline = pipelineTotal * (leakRate / 100);
  const monthlyRecoverableRevenue = monthlyAtRiskPipeline * (recoveryRate / 100);
  const annualRecoverableRevenue = monthlyRecoverableRevenue * 12;

  useEffect(() => {
    if (!isOpen) return;
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      // Focus trap: aria-modal exige que o Tab não escape do diálogo.
      if (e.key === 'Tab' && modalRef.current) {
        const focusables = modalRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    modalRef.current?.focus();

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocusedRef.current?.focus?.();
      previouslyFocused?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      maximumFractionDigits: 0,
    }).format(val);

  const handleAction = () => {
    SoundFX.play('confirm');
    trackRoiSimulatorConverted(variant, {
      dealsCount,
      avgTicket,
      leakRate,
      recoverableMonthly: monthlyRecoverableRevenue,
      annualRecoverable: annualRecoverableRevenue,
    });
    onClose();
    onProceedToLogin();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="roi-modal-title"
      ref={modalRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          SoundFX.play('click');
          onClose();
        }
      }}
    >
      <div className="relative w-full max-w-2xl my-8 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-700 bg-[#F4F7FB] dark:bg-[#14141A] text-slate-900 dark:text-slate-100 shadow-[0_25px_70px_rgba(0,0,0,0.2)] dark:shadow-[0_25px_70px_rgba(0,0,0,0.8)] overflow-hidden">
        {/* Header do Simulador */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D0D0D]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#00D4FF]/15 border border-[#00D4FF]/40 flex items-center justify-center text-[#0E7490] dark:text-[#00D4FF]">
              <Calculator className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="roi-modal-title"
                className="font-display text-base sm:text-lg font-bold text-[#0E7490] dark:text-[#00D4FF]"
              >
                Simulador de Pipeline em Risco e Receita Recuperável
              </h2>
              <span className="font-mono text-[10px] text-[#5F56AA] dark:text-[#67E8F9] uppercase tracking-wider">
                Estimativa ilustrativa com premissas ajustáveis
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Auditoria de Vazamento de Pipeline Comercial
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              SoundFX.play('click');
              onClose();
            }}
            aria-label="Fechar simulador"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-[#00D4FF] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Corpo com Sliders e Resultados */}
        <div className="p-6 sm:p-8 space-y-5">
          {/* Controles / Sliders */}
          <div className="space-y-4">
            {/* Slider 1: Oportunidades por mês */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-mono">
                <label
                  htmlFor="deals-slider"
                  className="text-slate-700 dark:text-slate-200 font-semibold"
                >
                  Oportunidades em andamento por mês:
                </label>
                <span className="px-2.5 py-0.5 rounded bg-white dark:bg-slate-800 text-[#0E7490] dark:text-[#00D4FF] font-bold">
                  {dealsCount} negócios
                </span>
              </div>
              <input
                id="deals-slider"
                type="range"
                min="10"
                max="300"
                step="5"
                value={dealsCount}
                onChange={(e) => setDealsCount(Number(e.target.value))}
                className="w-full accent-[#00D4FF] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-600 dark:text-slate-300">
                <span>10 negócios</span>
                <span>150 negócios</span>
                <span>300 negócios</span>
              <div className="flex justify-between text-xs font-mono text-slate-500 dark:text-slate-300">
                <span>10 deals</span>
                <span>150 deals</span>
                <span>300+ deals</span>
              </div>
            </div>

            {/* Slider 2: Ticket Médio */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-mono">
                <label
                  htmlFor="ticket-slider"
                  className="text-slate-700 dark:text-slate-200 font-semibold"
                >
                  Ticket médio por negócio:
                </label>
                <span className="px-2.5 py-0.5 rounded bg-white dark:bg-slate-800 text-[#A21CAF] dark:text-[#FF2D9B] font-bold">
                  {formatCurrency(avgTicket)}
                </span>
              </div>
              <input
                id="ticket-slider"
                type="range"
                min="5000"
                max="150000"
                step="5000"
                value={avgTicket}
                onChange={(e) => setAvgTicket(Number(e.target.value))}
                className="w-full accent-[#FF2D9B] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-600 dark:text-slate-300">
              <div className="flex justify-between text-xs font-mono text-slate-500 dark:text-slate-300">
                <span>R$ 5.000</span>
                <span>R$ 75.000</span>
                <span>R$ 150.000</span>
              </div>
            </div>

            {/* Slider 3: Taxa de perda / estagnação */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-mono">
                <label
                  htmlFor="leak-slider"
                  className="text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-[#92400E] dark:text-[#FFC107]" aria-hidden="true" />
                  Parcela do pipeline em risco por falta de acompanhamento:
                </label>
                <span className="px-2.5 py-0.5 rounded bg-white dark:bg-slate-800 text-[#92400E] dark:text-[#FFC107] font-bold">
                  {leakRate}%
                </span>
              </div>
              <input
                id="leak-slider"
                type="range"
                min="10"
                max="60"
                step="5"
                value={leakRate}
                onChange={(e) => setLeakRate(Number(e.target.value))}
                className="w-full accent-[#FFC107] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-600 dark:text-slate-300">
              <div className="flex justify-between text-xs font-mono text-slate-500 dark:text-slate-300">
                <span>10% (Funil maduro)</span>
                <span>35% (Cenário intermediário)</span>
                <span>60% (Sem cadência)</span>
              </div>
            </div>

            {/* Slider 4: Taxa de recuperação (ajustável) */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs font-mono">
                <label
                  htmlFor="recovery-slider"
                  className="text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1.5"
                >
                  <TrendingUp className="w-3.5 h-3.5 text-[#6D28D9] dark:text-[#8B7DFF]" aria-hidden="true" />
                  Taxa de recuperação assumida sobre o pipeline em risco:
                </label>
                <span className="px-2.5 py-0.5 rounded bg-white dark:bg-slate-800 text-[#6D28D9] dark:text-[#8B7DFF] font-bold">
                  {recoveryRate}%
                </span>
              </div>
              <input
                id="recovery-slider"
                type="range"
                min="10"
                max="60"
                step="5"
                value={recoveryRate}
                onChange={(e) => setRecoveryRate(Number(e.target.value))}
                className="w-full accent-[#8B7DFF] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-600 dark:text-slate-300">
                <span>10% (Conservador)</span>
                <span>30% (Moderado)</span>
                <span>60% (Otimista)</span>
              </div>
            </div>
          </div>

          {/* Card de Impacto Projetado — separação explícita entre risco e recuperação */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#0D0D0D] border border-slate-200 dark:border-slate-800 space-y-4">
          {/* Card de Impacto Projetado */}
          <div aria-live="polite" className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-slate-900/70 border border-amber-300/60 dark:border-[#FFC107]/30">
                <div className="text-[11px] font-mono text-[#92400E] dark:text-[#FFC107] uppercase font-semibold">
                  Pipeline mensal em risco
              <div className="p-3.5 rounded-xl bg-rose-50/80 dark:bg-slate-900/60 border border-rose-200 dark:border-rose-500/30">
                <div className="text-xs font-mono text-rose-400 uppercase font-semibold">
                  Receita mensal em risco estimado
                </div>
                <div className="font-display text-xl font-black text-[#92400E] dark:text-[#FCD34D] mt-1">
                  {formatCurrency(monthlyAtRiskPipeline)}
                  <span className="text-xs font-normal text-slate-600 dark:text-slate-300 font-mono block">
                    {leakRate}% de {formatCurrency(pipelineTotal)}/mês
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-cyan-50/70 dark:bg-slate-900/70 border border-cyan-300/60 dark:border-[#00D4FF]/35">
                <div className="text-[11px] font-mono text-[#0E7490] dark:text-[#00D4FF] uppercase font-semibold flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                  Receita recuperável estimada
              <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-slate-900/60 border border-emerald-200 dark:border-emerald-500/40 shadow-[0_0_15px_rgba(16,185,129,0.15)]">
                <div className="text-xs font-mono text-emerald-400 uppercase font-semibold flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" />
                  Receita potencial no cenário simulado
                </div>
                <div className="font-display text-xl font-black text-[#0E7490] dark:text-[#67E8F9] mt-1">
                  {formatCurrency(monthlyRecoverableRevenue)}/mês
                  <span className="text-xs font-normal text-slate-600 dark:text-slate-300 font-mono block">
                    {recoveryRate}% de {formatCurrency(monthlyAtRiskPipeline)} · não é ROI
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-600 dark:text-slate-300">
              <span>
                Limites ajustáveis: {dealsCount} neg. (10–300) · {formatCurrency(avgTicket)} (R$ 5
                mil–R$ 150 mil) · Risco {leakRate}% (10–60%) · Recup. {recoveryRate}% (10–60%).
              </span>
              <span>
                Projeção linear de 12 meses com premissas constantes:{' '}
                <strong>{formatCurrency(annualRecoverableRevenue)}</strong>.
              </span>
            </div>

            <div className="flex items-start gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-600 dark:text-slate-300">
              <Info className="w-4 h-4 text-[#0E7490] dark:text-[#00D4FF] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong>Cálculo:</strong> {dealsCount} × {formatCurrency(avgTicket)} × {leakRate}% ={' '}
                {formatCurrency(monthlyAtRiskPipeline)} em risco; × {recoveryRate}% ={' '}
                {formatCurrency(monthlyRecoverableRevenue)}/mês estimados. Não inclui custo de
                licença nem horizonte de retorno — por isso não representa cálculo de ROI.
                Cenário ilustrativo de tempo economizado com cadências e registro organizado.
                <strong>Premissa ilustrativa de até +15 horas semanais</strong> por vendedor ao
                automatizar preenchimento de CRM e cadências de contato — não é medição da sua
                operação.
              </span>
            </div>
          </div>

          <p className="text-center font-mono text-[11px] text-slate-600 dark:text-slate-300">
            Cenário ilustrativo baseado exclusivamente nos parâmetros selecionados acima — não
            constitui garantia de resultado.
          {/* Disclaimer de ilustração */}
          <p className="text-center font-mono text-xs text-slate-500 dark:text-slate-300">
            Cenário ilustrativo · projeções baseadas em premissas de simulação — não constituem
            garantia de resultados.
          </p>

          {/* CTA */}
          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={handleAction}
              className="btn-cta-light w-full py-3.5 rounded-xl font-mono text-sm font-bold uppercase tracking-wider flex items-center justify-center gap-3 cursor-pointer shadow-lg transition-all"
              className="btn-cta-light w-full py-4 rounded-xl font-mono text-sm sm:text-base font-bold uppercase tracking-wider flex items-center justify-center gap-3 cursor-pointer shadow-lg hover:shadow-[0_0_25px_rgba(0,212,255,0.4)] transition-[transform,opacity,background-color,border-color,box-shadow,color]"
            >
              <span>Solicitar demonstração no Birth Hub 360°</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="flex items-center justify-center gap-4 text-[11px] font-mono text-slate-600 dark:text-slate-300">
              <span>Solicitar demonstração do Birth Hub 360°</span>
              <ArrowRight className="w-5 h-5 text-slate-950" />
            <div className="flex items-center justify-center gap-4 text-xs font-mono text-slate-500 dark:text-slate-200">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0E7490] dark:text-[#00D4FF]" aria-hidden="true" />
                Sem compromisso
              </span>
              <span>•</span>
              <span>Cenário personalizado na demonstração</span>
              <span>Sem garantia de resultado</span>
              <span>•</span>
              <span>Conectores disponíveis hoje</span>
              <span aria-hidden="true">•</span>
              <span>Onboarding assistido</span>
              <span aria-hidden="true">•</span>
              <span>Multi-CRM Pronto</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
