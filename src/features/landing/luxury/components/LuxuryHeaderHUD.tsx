import { useReducedMotion } from 'framer-motion';
import { Shield, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BirthHubLogo } from '../../../../components/brand/BirthHubLogo.js';
import { SoundFX } from '../../../../lib/soundEffects.js';
import { useScrollSpy } from '../../hooks/useScrollSpy.js';
import { MagneticButton } from './MagneticButton.js';
import { useElementVisible } from './useElementVisible.js';

interface LuxuryHeaderHUDProps {
  onOpenPrivateAccess?: () => void;
}

// Ordem visual = ordem do documento (tese → órbita → motor → métricas).
const NAV_LINKS = [
  {
    id: 'tese',
    label: 'A Tese',
    accentClass: 'hover:text-[#00D4FF] focus-visible:text-[#00D4FF]',
    activeClass: 'text-[#00D4FF]',
  },
  {
    id: 'orbita',
    label: 'Órbita 360º',
    accentClass: 'hover:text-[#FFC107] focus-visible:text-[#FFC107]',
    activeClass: 'text-[#FFC107]',
  },
  {
    id: 'motor',
    label: 'Enxame IA',
    accentClass: 'hover:text-[#FF2D9B] focus-visible:text-[#FF2D9B]',
    activeClass: 'text-[#FF2D9B]',
  },
  {
    id: 'metricas',
    label: 'Métricas',
    accentClass: 'hover:text-[#F8F9FF] focus-visible:text-[#F8F9FF]',
    activeClass: 'text-[#F8F9FF]',
  },
] as const;

export function LuxuryHeaderHUD({ onOpenPrivateAccess }: LuxuryHeaderHUDProps) {
  const { activeId, lockToSection } = useScrollSpy(NAV_LINKS.map((l) => l.id));
export function LuxuryHeaderHUD() {
  const [scrolled, setScrolled] = useState(false);
  const [latency, setLatency] = useState(11.4);
  const reduce = Boolean(useReducedMotion());
  const [headerRef, headerVisible] = useElementVisible<HTMLElement>();
  const jitterRunning = !reduce && headerVisible;

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 40);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Micro-flutuação de latência ilustrativa; congelada com reduced-motion e
  // pausada fora da viewport ou com a aba oculta (WCAG 2.2.2)
  useEffect(() => {
    if (!jitterRunning) return;
    const interval = setInterval(() => {
      const jitter = (Math.random() * 1.8 - 0.9).toFixed(1);
      setLatency(Number((11.4 + Number(jitter)).toFixed(1)));
    }, 4500);
    return () => clearInterval(interval);
  }, [jitterRunning]);
  // Sem telemetria fabricada: este header não mede latência nem saúde do
  // core, portanto não exibe ONLINE/percentuais/ms inventados (verdade de
  // estado) nem mantém intervalo de re-render só para simular vida.

  return (
    <header
      ref={headerRef}
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
      className={`fixed top-0 left-0 right-0 z-50 transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-300 ${
        scrolled
          ? 'py-3 bg-[#0D0D0D]/85 backdrop-blur-xl border-b border-white/[0.08] shadow-[0_8px_32px_rgba(0,0,0,0.6)]'
          : 'py-6 bg-transparent'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between">
          {/* Logo & Marca Institucional */}
          <Link
            to="/"
            onClick={() => SoundFX.play('navigate')}
            className="flex items-center gap-3.5 group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00D4FF] rounded-lg"
          >
            <BirthHubLogo variant="symbol" className="h-[34px] w-[34px]" />
            <div className="flex flex-col">
              <span className="font-extrabold text-base tracking-tight text-[#F8F9FF] group-hover:text-[#00D4FF] transition-colors">
                BIRTH HUB <span className="text-[#FFC107]">360º</span>
              </span>
              <span className="font-mono text-[11px] tracking-widest text-[#9EADC8] uppercase -mt-0.5">
                Central de Comando
              </span>
            </div>
          </Link>

          {/* Telemetria Central (Desktop) */}
          <div className="hidden lg:flex items-center gap-6 px-4 py-1.5 rounded-full bg-white/[0.03] border border-white/[0.06] backdrop-blur-md">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full bg-[#22C55E] ${jitterRunning ? 'animate-pulse' : ''}`}
              />
              <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E] motion-safe:animate-pulse" />
              <span className="font-mono text-xs text-[#9EADC8]">
                OPERAÇÃO: <span className="text-[#F8F9FF] font-semibold">COMERCIAL 360º</span>
              </span>
            </div>
            <span className="text-white/20 text-xs">|</span>
            <div className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-[#00D4FF]" />
              <span className="font-mono text-xs text-[#9EADC8]">
                ARQUITETURA: <span className="text-[#00D4FF] font-semibold">MULTI-TENANT</span>
              </span>
            </div>
            <span className="text-white/20 text-xs">|</span>
            <div className="flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-[#FFC107]" />
              <span className="font-mono text-xs text-[#9EADC8]">
                <span aria-hidden="true">
                  LATÊNCIA:{' '}
                  <span className="text-[#FFC107] font-semibold font-mono">{latency}ms</span>
                </span>
                <span className="sr-only">Telemetria ilustrativa</span>
                ACESSO: <span className="text-[#FFC107] font-semibold">RESERVADO</span>
              </span>
            </div>
          </div>

          {/* Navegação & CTA Privado */}
          <div className="flex items-center gap-4 sm:gap-6">
            <nav aria-label="Navegação principal" className="hidden md:flex items-center gap-6 font-medium text-xs tracking-wider uppercase text-[#9EADC8]">
            <nav className="hidden md:flex items-center gap-6 font-medium text-xs tracking-wider uppercase text-[#9EADC8]">
              {NAV_LINKS.map(({ id, label, accentClass, activeClass }) => {
                const isActive = activeId === id;
                return (
                  <a
                    key={id}
                    href={`#${id}`}
                    aria-current={isActive ? 'location' : undefined}
                    onPointerDown={() => SoundFX.play('focus')}
                    onClick={() => lockToSection(id)}
                    className={`transition-colors focus:outline-none ${accentClass} ${
                      isActive
                        ? `${activeClass} font-extrabold underline decoration-2 underline-offset-8`
                        : ''
                    }`}
                  >
                    {label}
                  </a>
                );
              })}
              <a
                href="#tese"
                className="hover:text-[#00D4FF] transition-colors focus:outline-none focus-visible:text-[#00D4FF]"
              >
                A Tese
              </a>
              <a
                href="#orbita"
                className="hover:text-[#FFC107] transition-colors focus:outline-none focus-visible:text-[#FFC107]"
              >
                Órbita 360º
              </a>
              <a
                href="#motor"
                className="hover:text-[#FF2D9B] transition-colors focus:outline-none focus-visible:text-[#FF2D9B]"
              >
                Enxame IA
              </a>
              <a
                href="#metricas"
                className="hover:text-[#F8F9FF] transition-colors focus:outline-none focus-visible:text-[#F8F9FF]"
              >
                Métricas
              </a>
            </nav>

            <MagneticButton
              href="#acesso"
              onClick={() => SoundFX.play('confirm')}
              className="lux-btn-primary !py-2.5 !px-5 !text-xs tracking-wider uppercase !font-bold"
            >
              Acesso Reservado
            </MagneticButton>
          </div>
        </div>
      </div>
    </header>
  );
}
