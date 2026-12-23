import type React from 'react';
import { cn } from '@/lib/utils';

export interface LoadingStateV2Props {
  /** Rótulo anunciado por leitores de tela (role="status" + aria-live). */
  label?: string;
  /**
   * `spinner` — indicador discreto inline (usa .motion-v2-spinner);
   * `skeleton` — placeholder estrutural em `skeleton` custom ou default.
   */
  variant?: 'spinner' | 'skeleton';
  skeleton?: React.ReactNode;
  className?: string;
}

function DefaultSkeletonV2() {
  return (
    <div className="w-full space-y-3" aria-hidden="true">
      {['w-1/3', 'w-full', 'w-5/6', 'w-2/3'].map((w) => (
        <div key={w} className={cn('h-4 motion-safe:animate-pulse rounded bg-offwhite-200', w)} />
      ))}
    </div>
  );
}

/**
 * @deprecated Use `LoadingState` de `src/components/feedback/` — sistema de
 * estados canônico único (FIX-ESTADOS-UI-4-20261215, Agente 32 Ema).
 *
 * Este arquivo era uma implementação paralela completa (chrome/paleta v2)
 * com props idênticas às do canônico e zero usos em features. Para acabar
 * com a divergência sem quebrar imports existentes, o alias abaixo apenas
 * re-exporta o componente canônico; código novo deve importar de
 * `components/feedback`. Remoção definitiva do alias: lote próprio após
 * zerar os imports legados (hoje só o teste axe v2).
 */
export {
  LoadingState as LoadingStateV2,
  type LoadingStateProps as LoadingStateV2Props,
} from '../../feedback/LoadingState.js';
