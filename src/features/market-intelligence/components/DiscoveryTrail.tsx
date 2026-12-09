import { Link } from 'react-router-dom';
import { cn } from '../../../lib/utils.js';

/**
 * Trilha de descoberta — P02 (Inteligência de Mercado).
 *
 * Elemento-memorável do módulo: as 4 etapas da descoberta de contas em
 * sequência (Hub de Prospecção → Prospecção Inteligente → Pesquisa LDR →
 * Radar de Mercado), substituindo as pílulas soltas de navegação que
 * existiam nos hubs de MI. É navegação real (links), não progresso
 * inventado: nenhuma etapa é marcada como "concluída" — só a etapa atual
 * é destacada (`aria-current="step"`).
 *
 * Motion: só transform/opacity, 160 ms (--dur-fast) nos links e 240 ms
 * (--dur-base) no indicador da etapa atual; `motion-reduce` zera a
 * transição. A pessoa age durante a transição (links sempre clicáveis).
 */
export type DiscoveryStage = 'prospect' | 'inteligente' | 'ldr' | 'radar';

const STAGES: Array<{ id: DiscoveryStage; n: string; label: string; to: string }> = [
  { id: 'prospect', n: '01', label: 'Hub de Prospecção', to: '/app/prospect' },
  { id: 'inteligente', n: '02', label: 'Prospecção Inteligente', to: '/app/prospect/inteligente' },
  { id: 'ldr', n: '03', label: 'Pesquisa LDR', to: '/app/market-intelligence' },
  { id: 'radar', n: '04', label: 'Radar de Mercado', to: '/app/market-intelligence/hub' },
];

export function DiscoveryTrail({ current }: { current: DiscoveryStage }) {
  return (
    <nav aria-label="Trilha de descoberta de contas">
      <ol className="flex max-w-full items-stretch gap-1 overflow-x-auto rounded-card border border-line bg-surface-subtle/80 p-1.5 shadow-sm backdrop-blur-md">
        {STAGES.map((stage, i) => {
          const active = stage.id === current;
          return (
            <li key={stage.id} className="flex min-w-0 shrink-0 items-stretch">
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className="mx-1 hidden w-4 self-center border-t border-line sm:block"
                />
              )}
              <Link
                to={stage.to}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'flex items-center gap-2 whitespace-nowrap rounded-control px-3 py-2 text-xs font-semibold transition-[transform,opacity,color,background-color] duration-[var(--dur-fast,160ms)] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                  active
                    ? 'bg-[var(--title-color-teal)]/10 text-title-teal shadow-[inset_0_-2px_0_var(--title-color-teal)]'
                    : 'text-ink-2 hover:bg-surface-interactive hover:text-ink',
                )}
              >
                <span className="font-mono text-[10px] tabular-nums opacity-70">{stage.n}</span>
                {stage.label}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
