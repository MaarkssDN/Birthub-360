import { useReducedMotion } from 'framer-motion';
import { Component, type ComponentType, type ReactNode, useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils.js';

export interface LazyGamified3DOrbProps {
  size?: number;
  interactive?: boolean;
  onOrbClick?: () => void;
  className?: string;
  /**
   * Injetável só para teste: o padrão é o import dinâmico real do orb.
   * Quem renderiza em produção não passa esta prop.
   */
  loadOrb?: () => Promise<{ Gamified3DOrb: ComponentType<LazyGamified3DOrbProps> }>;
}

type OrbState = 'static' | 'loading' | 'ready' | 'error';

const defaultLoadOrb: NonNullable<LazyGamified3DOrbProps['loadOrb']> = () =>
  import('./Gamified3DOrb.js');

/**
 * Fallback honesto sem 3D: mesmo tamanho e mesmos tokens de marca do orb
 * (nenhuma paleta nova), sem animação e sem se anunciar como 3D.
 */
export function GamifiedOrbFallback({
  size = 76,
  state,
  className,
}: {
  size?: number;
  state: Exclude<OrbState, 'ready'>;
  className?: string;
}) {
  const label =
    state === 'loading'
      ? 'Cristal de energia carregando'
      : 'Cristal de energia (versão estática, sem 3D)';
  return (
    <div
      role="img"
      aria-label={label}
      aria-busy={state === 'loading' || undefined}
      data-testid="gamified-orb-fallback"
      data-orb-state={state}
      style={{ width: size, height: size }}
      className={cn('relative shrink-0', className)}
    >
      <span className="absolute inset-[12%] rounded-full border border-brand/40 bg-[radial-gradient(circle_at_35%_30%,var(--color-brand-2),var(--color-brand)_55%,transparent_78%)] opacity-80" />
      <span className="absolute inset-0 rounded-full border border-accent-cyan/30" />
      <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface-2" />
    </div>
  );
}

class OrbErrorBoundary extends Component<
  { children: ReactNode; onError: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Orb 3D fora do caminho bloqueante (C57, handoff 38 Nara → 33 Célia):
 * `Gamified3DOrb` puxa @react-three/drei + fiber + three.js (~237 KB gzip),
 * então ele só entra por import dinâmico, depois da primeira pintura e
 * quando o widget se aproxima do viewport. Com `prefers-reduced-motion`
 * o three.js nem é baixado: fica o fallback estático. Falha de rede/chunk
 * ou de render WebGL também cai no fallback — nunca num buraco nem num
 * selo "3D" mentiroso (o selo só aparece com o orb real montado).
 */
export function LazyGamified3DOrb({
  size = 76,
  interactive = false,
  onOrbClick,
  className,
  loadOrb = defaultLoadOrb,
}: LazyGamified3DOrbProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const hostRef = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const [Orb, setOrb] = useState<ComponentType<LazyGamified3DOrbProps> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (reduceMotion) return;
    const node = hostRef.current;
    if (!node || !('IntersectionObserver' in window)) {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [reduceMotion]);

  useEffect(() => {
    if (reduceMotion || !nearViewport || Orb || failed) return;
    let cancelled = false;
    loadOrb()
      .then((mod) => {
        if (!cancelled) setOrb(() => mod.Gamified3DOrb);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [reduceMotion, nearViewport, Orb, failed, loadOrb]);

  // Antes de se aproximar do viewport nada foi baixado ainda: o fallback é
  // estático (não "carregando"); 'loading' só com o import em voo.
  const state: OrbState = failed
    ? 'error'
    : reduceMotion || !nearViewport
      ? 'static'
      : Orb
        ? 'ready'
        : 'loading';

  return (
    <div ref={hostRef} className="relative shrink-0" style={{ width: size, height: size }}>
      {state === 'ready' && Orb ? (
        <OrbErrorBoundary onError={() => setFailed(true)}>
          <Orb
            size={size}
            interactive={interactive}
            onOrbClick={onOrbClick}
            className={className}
          />
          <span className="absolute -bottom-1 -right-1 rounded-full bg-surface-2 border border-brand/40 px-1.5 py-0.5 text-[9px] font-extrabold text-brand shadow">
            3D
          </span>
        </OrbErrorBoundary>
      ) : (
        <GamifiedOrbFallback size={size} state={state} className={className} />
      )}
    </div>
  );
}
