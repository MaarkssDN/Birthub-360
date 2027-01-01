import type React from 'react';
import type { HeroVariant } from '@/lib/analytics/conversionTelemetry';

export interface HeroEditorialHeadlineProps {
  abVariant: HeroVariant;
  onPrimaryCtaClick: () => void;
  onSecondaryCtaClick?: () => void;
  onGoToLogin: () => void;
  onOpenRoiSimulator: () => void;
  onOpenCommandSandbox?: () => void;
}

export const HeroEditorialHeadline: React.FC<HeroEditorialHeadlineProps> = ({
  onPrimaryCtaClick,
  onSecondaryCtaClick,
  onOpenCommandSandbox,
}) => {
  const handleAnchorScroll = (
    event: React.MouseEvent<HTMLAnchorElement>,
    targetId: string,
    callback?: () => void,
  ) => {
    callback?.();
    if (typeof document === 'undefined') return;
    const target = document.getElementById(targetId);
    if (target && typeof target.scrollIntoView === 'function') {
      event.preventDefault();
      const reduce =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      if (targetId === 'demonstracao') {
        const firstInput = document.getElementById('lead-nome') as HTMLInputElement | null;
        if (firstInput) {
          window.setTimeout(() => firstInput.focus({ preventScroll: true }), reduce ? 0 : 650);
        }
      }
    }
  };

  return (
    <div className="bh-n1-copy">
      {/* Assinatura da marca (não substitui a proposta principal; 3 frases no mesmo tamanho) */}
      <p className="bh-n1-signature">
        <span className="bh-n1-sig-item bh-n1-sig-cyan">Dados que conectam.</span>
        <span className="bh-n1-sig-item bh-n1-sig-iris">Inteligência que decide.</span>
        <span className="bh-n1-sig-item bh-n1-sig-gold">Execução que acontece.</span>
      </p>

      {/* Proposta principal clara */}
      <h1 className="bh-n1-title b360-hero-title" id="bh-n1-hero-title">
        Veja onde suas vendas travam{' '}
        <span className="bh-n1-title-accent">e o que fazer a seguir.</span>
      </h1>

      {/* Subtítulo de apoio ajustado às integrações comprovadas */}
      <p className="bh-n1-product-line">Sistema operacional de inteligência comercial</p>
      <p className="bh-n1-lead">
        Conecte <strong>Bitrix24</strong>, <strong>WhatsApp</strong> e <strong>telefonia</strong>{' '}
        para acompanhar negociações e priorizar o próximo passo.
      </p>

      {/* Hierarquia limpa no hero: apenas ação principal e demo interativa */}
      <div className="bh-n1-cta-row">
        {/* biome-ignore lint/a11y/useValidAnchor: in-page section anchor with progressive smooth scroll */}
        <a
          href="#demonstracao"
          className="bh-n1-btn-primary"
          onClick={(e) => handleAnchorScroll(e, 'demonstracao', onPrimaryCtaClick)}
        >
          <span>Solicitar demonstração</span>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M3 8h10M9 4l4 4-4 4"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </a>

        <button
          type="button"
          className="bh-n1-btn-secondary"
          onClick={() => {
            onSecondaryCtaClick?.();
            onOpenCommandSandbox?.();
          }}
        >
          <span>Ver demo interativa</span>
        </button>
      </div>
    </div>
  );
};
