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

interface CarouselProps {
  children: ReactNode;
  /** Intervalo de autoplay em ms. 0 = desabilitado. */
  autoPlay?: number;
  showDots?: boolean;
  showArrows?: boolean;
  loop?: boolean;
  className?: string;
  slideClassName?: string;
  /** Callback chamado ao mudar de slide. */
  onSlideChange?: (index: number) => void;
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
      : [];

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
    >
      {/* Viewport do Embla */}
      <div ref={emblaRef} className="overflow-hidden rounded-2xl">
        <div className={`flex ${slideClassName}`}>{children}</div>
      </div>

      {/* Setas de navegação */}
      {showArrows && (
        <>
          <button
            type="button"
            onClick={scrollPrev}
            disabled={!canPrev && !loop}
            aria-label="Slide anterior"
            className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface
              disabled:opacity-0 disabled:pointer-events-none hover:border-brand/40 hover:text-brand"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={scrollNext}
            disabled={!canNext && !loop}
            aria-label="Próximo slide"
            className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface/80 shadow-card backdrop-blur-sm motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface
              disabled:opacity-0 disabled:pointer-events-none hover:border-brand/40 hover:text-brand"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </>
      )}

      <span role="status" className="sr-only">
        {scrollSnaps.length > 0 ? `Slide ${selectedIndex + 1} de ${scrollSnaps.length}` : ''}
      </span>

      {/* Dots de paginação */}
      {showDots && scrollSnaps.length > 1 && (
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
    <div
      className={`min-w-0 flex-[0_0_100%] ${className}`}
      role="tabpanel"
      aria-roledescription="slide"
    >
      {children}
    </div>
  );
}
