/**
 * Carousel — componente de carousel usando Embla Carousel
 *
 * Suave, acessível, sem dependências de CSS externas além das classes Tailwind.
 * Usado na Academia de Treinamentos e no OnboardingTour.
 *
 * Uso:
 *   <Carousel autoPlay={5000} showDots showArrows>
 *     <CarouselSlide>Slide 1</CarouselSlide>
 *     <CarouselSlide>Slide 2</CarouselSlide>
 *   </Carousel>
 */

import Autoplay from 'embla-carousel-autoplay';
import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { type FocusEvent, type ReactNode, useCallback, useEffect, useState } from 'react';

interface AutoplayPlugin {
  play: () => void;
  stop: () => void;
}
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { usePrefersReducedMotion } from '../../lib/motion.js';

interface CarouselProps {
  children: ReactNode;
  /** Intervalo de autoplay em ms. 0 = desabilitado. */
  autoPlay?: number;
  showDots?: boolean;
  showArrows?: boolean;
  // Guarda a11y (Mia 35, id4040): showArrows=false + showDots=false deixaria
  // só o swipe do Embla, sem alternativa por botão/teclado. Nesse caso as
  // setas são forçadas — ver resolveCarouselControls.
  loop?: boolean;
  className?: string;
  slideClassName?: string;
  /** Callback chamado ao mudar de slide. */
  onSlideChange?: (index: number) => void;
}

/**
 * Resolve os controles visíveis do Carousel garantindo alternativa ao swipe:
 * se setas e dots forem desligados juntos, as setas voltam (botões focáveis
 * anterior/próximo). Desligar só um dos dois segue respeitado.
 */
export function resolveCarouselControls(showArrows: boolean, showDots: boolean) {
  return { arrows: showArrows || !showDots, dots: showDots };
}

export function Carousel({
  children,
  autoPlay = 0,
  showDots = true,
  showArrows = true,
  loop = false,
  className = '',
  slideClassName = '',
  onSlideChange,
}: CarouselProps) {
  // WCAG 2.2.2: autoplay nunca roda para quem pede movimento reduzido.
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const plugins =
    autoPlay > 0 && !prefersReducedMotion
      ? [Autoplay({ delay: autoPlay, stopOnInteraction: true })]
  // WCAG 2.2.2 (pausar/parar): auto-avanço pausa em hover e foco dentro do
  // carrossel, e nem inicia com reduced-motion (SO ou toggle in-app).
    (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.reducedMotion === 'true');
      ? [
          Autoplay({
            delay: autoPlay,
            stopOnInteraction: true,
            stopOnMouseEnter: true,
            stopOnFocusIn: true,
          }),
        ]
      : [];
  // stopOnInteraction desligado: quem governa a pausa é o usuário (botão
  // pausar/retomar) e o hover/foco dentro do carrossel (WCAG 2.2.2).
  const plugins = autoPlay > 0 ? [Autoplay({ delay: autoPlay, stopOnInteraction: false })] : [];
  const prefersReduced = usePrefersReducedMotion();
    autoPlay > 0 && !prefersReduced
      ? [Autoplay({ delay: autoPlay, stopOnInteraction: true, stopOnMouseEnter: true })]
  const controls = resolveCarouselControls(showArrows, showDots);
  const plugins = autoPlay > 0 ? [Autoplay({ delay: autoPlay, stopOnInteraction: true })] : [];

  const [emblaRef, emblaApi] = useEmblaCarousel(
    { loop, align: 'start', skipSnaps: false },
    plugins,
  );

  const [selectedIndex, setSelectedIndex] = useState(0);
  // B2-07: maior índice já visitado — salto pelos dots só para passos
  // visitados; avançar é sequencial (setas/arrastar), sem pular etapa.
  const [maxVisitedIndex, setMaxVisitedIndex] = useState(0);
  const [scrollSnaps, setScrollSnaps] = useState<number[]>([]);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);

  const autoplayPaused = userPaused || hoverPaused || focusPaused;

  useEffect(() => {
    if (autoPlay <= 0 || !emblaApi) return;
    const autoplay = emblaApi.plugins()?.autoplay as unknown as AutoplayPlugin | undefined;
    if (!autoplay) return;
    if (autoplayPaused) autoplay.stop();
    else autoplay.play();
  }, [autoPlay, autoplayPaused, emblaApi]);

  const handleFocus = useCallback((event: FocusEvent<HTMLDivElement>) => {
    // O botão pausar/retomar não pausa por foco: ele é o controle da pausa.
    if ((event.target as HTMLElement).closest('[data-carousel-pause]')) return;
    setFocusPaused(true);
  }, []);

  const handleBlur = useCallback((event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setFocusPaused(false);
    }
  }, []);

  const onSelect = useCallback(() => {
    if (!emblaApi) return;
    const idx = emblaApi.selectedScrollSnap();
    setSelectedIndex(idx);
    setMaxVisitedIndex((prev) => Math.max(prev, idx));
    setCanPrev(emblaApi.canScrollPrev());
    setCanNext(emblaApi.canScrollNext());
    onSlideChange?.(idx);
  }, [emblaApi, onSlideChange]);

  useEffect(() => {
    if (!emblaApi) return;
    setScrollSnaps(emblaApi.scrollSnapList());
    emblaApi.on('select', onSelect);
    emblaApi.on('reInit', onSelect);
    onSelect();
    return () => {
      emblaApi.off('select', onSelect);
      emblaApi.off('reInit', onSelect);
    };
  }, [emblaApi, onSelect]);

  const scrollPrev = useCallback(() => emblaApi?.scrollPrev(), [emblaApi]);
  const scrollNext = useCallback(() => emblaApi?.scrollNext(), [emblaApi]);
  const scrollTo = useCallback((index: number) => emblaApi?.scrollTo(index), [emblaApi]);
  const dotRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleDotKeyDown = (event: KeyboardEvent, index: number) => {
    let next: number | null = null;
    // B2-07: teclado também não salta para passo ainda não visitado —
    // ArrowRight/End param no maior índice visitado, sem wrap para o fim.
    if (event.key === 'ArrowRight') next = Math.min(index + 1, maxVisitedIndex);
    else if (event.key === 'ArrowLeft') next = Math.max(index - 1, 0);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = maxVisitedIndex;
    if (next === null) return;
    event.preventDefault();
    dotRefs.current[next]?.focus();
    scrollTo(next);
  };

  return (
    // <section aria-label> produziria a mesma role region na árvore de acessibilidade que
    // role="region" já produz — sem ganho real de acessibilidade, só estilo.
    // biome-ignore lint/a11y/useSemanticElements: ver comentário acima
    <div
      className={`relative w-full ${className}`}
      role="region"
      aria-roledescription="carousel"
      aria-label="Carrossel"
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {/* Viewport do Embla */}
      <div ref={emblaRef} className="overflow-hidden rounded-2xl">
        <div className={`flex ${slideClassName}`}>{children}</div>
      </div>

      {/* Setas de navegação */}
      {controls.arrows && (
        <>
          <button
            type="button"
            onClick={scrollPrev}
            disabled={!canPrev && !loop}
            aria-label="Slide anterior"
            className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface
            className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm transition-colors
            className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm transition-colors
              disabled:opacity-0 disabled:pointer-events-none hover:border-brand/40 hover:text-brand"
            aria-label={
              !canPrev && !loop
                ? 'Slide anterior indisponível: já está no primeiro slide'
                : 'Slide anterior'
            }
            title={!canPrev && !loop ? 'Já está no primeiro slide' : undefined}
            className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm transition-colors
              disabled:cursor-not-allowed disabled:opacity-40 hover:border-brand/40 hover:text-brand disabled:hover:border-line disabled:hover:text-inherit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={scrollNext}
            disabled={!canNext && !loop}
            aria-label="Próximo slide"
            className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface
            className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm transition-colors
            className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm transition-colors
              disabled:opacity-0 disabled:pointer-events-none hover:border-brand/40 hover:text-brand"
            aria-label={
              !canNext && !loop
                ? 'Próximo slide indisponível: já está no último slide'
                : 'Próximo slide'
            }
            title={!canNext && !loop ? 'Já está no último slide' : undefined}
            className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm transition-colors
              disabled:cursor-not-allowed disabled:opacity-40 hover:border-brand/40 hover:text-brand disabled:hover:border-line disabled:hover:text-inherit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </>
      )}

      <span role="status" className="sr-only">
        {scrollSnaps.length > 0 ? `Slide ${selectedIndex + 1} de ${scrollSnaps.length}` : ''}
      </span>

      {/* Dots de paginação */}
      {controls.dots && scrollSnaps.length > 1 && (
        <div
          className="mt-4 flex items-center justify-center gap-2"
          role="tablist"
          aria-label="Slides"
        >
          {scrollSnaps.map((_, idx) => {
            const visited = idx <= maxVisitedIndex;
            return (
              <button
                key={idx}
                ref={(el) => {
                  dotRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                aria-selected={idx === selectedIndex}
                aria-current={idx === selectedIndex ? 'true' : undefined}
                aria-label={
                  visited
                    ? `Ir para slide ${idx + 1} de ${scrollSnaps.length}`
                    : `Slide ${idx + 1} de ${scrollSnaps.length} (ainda não visitado)`
                }
                aria-disabled={!visited || undefined}
                disabled={!visited}
                tabIndex={idx === selectedIndex ? 0 : -1}
                onKeyDown={(event) => handleDotKeyDown(event, idx)}
                onClick={() => {
                  if (visited) scrollTo(idx);
                }}
                // B2-07: alvo de toque mínimo de 44x44px (h-11/w-11); o
                // ponto visual segue pequeno no span interno.
                className="flex h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed"
              >
                <span
                  aria-hidden="true"
                  className={`h-2 rounded-full motion-safe:transition-colors motion-safe:duration-300 ${
                    idx === selectedIndex
                      ? 'w-6 bg-brand'
                      : visited
                        ? 'w-2 bg-line hover:bg-ink-2'
                        : 'w-2 bg-line opacity-50'
                  }`}
                />
              </button>
            );
          })}
      {/* Pausa do autoplay + dots de paginação.
          Dots são botões de navegação (aria-current), não tabs: não há
          tabpanels vinculados nem padrão de teclado de tabs. Alvo mínimo
          de 44px no botão, com o indicador visual dentro. */}
      {(autoPlay > 0 || (showDots && scrollSnaps.length > 1)) && (
        <div className="mt-4 flex items-center justify-center gap-1">
          {autoPlay > 0 && (
            <button
              type="button"
              data-carousel-pause
              aria-pressed={userPaused}
              aria-label={
                userPaused ? 'Retomar reprodução automática' : 'Pausar reprodução automática'
              }
              onClick={() => setUserPaused((paused) => !paused)}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm transition-colors hover:border-brand/40 hover:text-brand"
            >
              {userPaused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
            </button>
          )}
          {showDots && scrollSnaps.length > 1 && (
            // biome-ignore lint/a11y/useSemanticElements: grupo de botões de navegação, sem elemento semântico equivalente
            <div className="flex items-center justify-center" role="group" aria-label="Slides">
              {scrollSnaps.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-current={idx === selectedIndex ? 'true' : undefined}
                  aria-label={`Ir para slide ${idx + 1} de ${scrollSnaps.length}`}
                  onClick={() => scrollTo(idx)}
                  className="flex h-11 min-w-11 items-center justify-center rounded-full"
                >
                  <span
                    aria-hidden="true"
                    className={`h-2 rounded-full transition-colors duration-300
                      ${idx === selectedIndex ? 'w-6 bg-brand' : 'w-2 bg-line hover:bg-ink-2'}`}
                  />
                </button>
              ))}
            </div>
          )}
          {scrollSnaps.map((_, idx) => (
              key={idx}
              role="tab"
              aria-selected={idx === selectedIndex}
              aria-label={`Ir para slide ${idx + 1}`}
              onClick={() => scrollTo(idx)}
              className={`h-2 w-6 origin-center rounded-full transition-[transform,background-color] duration-300
                ${idx === selectedIndex ? 'scale-x-100 bg-brand' : 'scale-x-[0.33] bg-line hover:bg-ink-2'}`}
            />
              className="grid min-h-11 min-w-11 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <span
                aria-hidden="true"
                className={`h-2 rounded-full transition-colors duration-300 ${
                  idx === selectedIndex ? 'w-6 bg-brand' : 'w-2 bg-line hover:bg-ink-2'
                }`}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * CarouselSlide — wrapper obrigatório para cada slide dentro de <Carousel>.
 */
interface CarouselSlideProps {
  children: ReactNode;
  className?: string;
}

export function CarouselSlide({ children, className = '' }: CarouselSlideProps) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: slide de carrossel é grupo rotulado, sem elemento semântico equivalente
    <div
      className={`min-w-0 flex-[0_0_100%] ${className}`}
      role="group"
      aria-roledescription="slide"
    >
      {children}
    </div>
  );
}
