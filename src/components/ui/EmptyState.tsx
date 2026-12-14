/**
 * Adaptador de compatibilidade — fonte única é o EmptyState canônico de
 * `components/feedback` (S30-03, role="status" + aria-live="polite").
 *
 * Deduplicação (Agente 33 Célia): existiam dois EmptyState com a mesma API
 * (title/description/actionLabel/onAction/icon; o canônico ainda aceita
 * className). Os 27 consumidores deste caminho passam a renderizar o
 * canônico sem mudar código, ganhando a semântica de anúncio para leitores
 * de tela. Diferença visual registrada p/ snapshot do CI: sai o cartão
 * sólido p-12 com ícone 3D/Sparkles e botão primary; entra o canônico
 * tracejado p-8 com Inbox e botão vancouver.
 *
 * Código novo deve importar de `components/feedback/EmptyState` direto.
 */
export { EmptyState, type EmptyStateProps } from '../feedback/EmptyState.js';
