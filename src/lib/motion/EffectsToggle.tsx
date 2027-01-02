import { getEffectsStore } from './effects';
import { useEffects } from './useEffects';

export interface EffectsToggleProps {
  /** Classes do shell/topbar (esta frente não define tokens nem estilos). */
  className?: string;
  label?: string;
}

/**
 * Toggle "Efeitos": desliga motion decorativo e pulsos de atenção.
 * Com `prefers-reduced-motion` ativo no sistema, o decorativo continua
 * desligado mesmo com o toggle ligado — o sistema é o teto duro, e o
 * `title` explica isso em vez de fingir que o clique religou algo.
 */
export function EffectsToggle({ className, label = 'Efeitos' }: EffectsToggleProps) {
  const effects = useEffects();
  const status = effects.preference ? 'ligado' : 'desligado';
  return (
    <button
      type="button"
      className={className}
      aria-pressed={effects.preference}
      aria-label={`${label} visuais`}
      data-effects-effective={effects.decorativeEnabled ? 'on' : 'off'}
      title={
        effects.reducedMotion
          ? 'Movimento reduzido do sistema ativo: efeitos decorativos ficam desligados.'
          : undefined
      }
      onClick={() => getEffectsStore().togglePreference()}
    >
      {label}: {status}
    </button>
  );
}
