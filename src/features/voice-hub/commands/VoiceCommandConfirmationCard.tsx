/**
 * Cartão de confirmação visual de comando de voz (N47 / B-07).
 * Squad 60 — Tito (Comandos de Voz e Ações)
 *
 * Componente puramente apresentacional: toda a decisão de estado vive em
 * `confirmation-view.ts`. O check de sucesso e a linha de evidência só
 * existem no estado `done` (commit comprovado); qualquer outro desfecho é
 * renderizado como aviso/falha/neutro, nunca como feito.
 *
 * Wiring nas páginas do Voice Hub é da 65 Lena (ui/components/pages) —
 * ver handoff `.agents/handoffs/squad-60/64-para-65-n47-confirmacao-visual.md`.
 */

import type { JSX } from 'react';
import {
  deriveVoiceCommandConfirmationView,
  type VoiceCommandConfirmationTone,
  type VoiceCommandResultViewInput,
} from './confirmation-view.js';

const TONE_CLASSES: Record<VoiceCommandConfirmationTone, string> = {
  positive: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  warning: 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  negative: 'border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-300',
  neutral: 'border-zinc-400/50 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300',
};

const TONE_ICONS: Record<VoiceCommandConfirmationTone, string> = {
  positive: '✓',
  warning: '!',
  negative: '✕',
  neutral: '…',
};

export interface VoiceCommandConfirmationCardProps {
  result: VoiceCommandResultViewInput;
}

export function VoiceCommandConfirmationCard({
  result,
}: VoiceCommandConfirmationCardProps): JSX.Element {
  const view = deriveVoiceCommandConfirmationView(result);
  const role = view.ariaLive === 'assertive' ? 'alert' : 'status';

  return (
    <div
      role={role}
      aria-live={view.ariaLive}
      data-state={view.state}
      data-done={view.isDone ? 'true' : 'false'}
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 ${TONE_CLASSES[view.tone]}`}
    >
      <span aria-hidden="true" className="mt-0.5 text-base font-bold leading-none">
        {TONE_ICONS[view.tone]}
      </span>
      <div className="min-w-0">
        <p className="font-semibold leading-snug">{view.title}</p>
        <p className="text-sm leading-snug opacity-90">{view.message}</p>
        {view.isDone && view.evidenceLabel ? (
          <p className="mt-1 text-sm font-medium" data-evidence="true">
            {view.evidenceLabel}
            {view.committedAtLabel ? ` · ${view.committedAtLabel}` : ''}
          </p>
        ) : null}
        {view.state === 'pending_confirmation' && view.expiresAtLabel ? (
          <p className="mt-1 text-sm opacity-90">Expira em {view.expiresAtLabel}</p>
        ) : null}
      </div>
    </div>
  );
}
