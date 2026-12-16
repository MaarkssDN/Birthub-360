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
