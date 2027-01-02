/**
 * Confirmação visual de comando de voz (N47 / B-07).
 * Squad 60 — Tito (Comandos de Voz e Ações)
 *
 * Regra inviolável: a tela só mostra "feito" (estado `done`, tom positivo)
 * quando há evidência verificável do commit — `execution.confirmed === true`
 * E `execution.evidence.ref` presente. Um resultado que afirma sucesso sem
 * evidência vira `unverified` (aviso), nunca um check verde: anunciar
 * execução sem prova na tela é exatamente o bloqueador B-07.
 *
 * Este módulo é puro (sem React, sem logger, sem node:crypto) para poder ser
 * consumido pela UI (65 Lena) sem arrastar o pipeline de servidor para o
 * bundle do navegador. Os tipos de entrada são estruturais e compatíveis com
 * `VoiceCommandRouterResult` (voice-command-router.ts) e
 * `VoiceCommandExecutionResult` (command.processor.ts); `evidence` é o campo
 * produzido pela correção C12 do processor.
 */

export interface VoiceCommandEvidenceView {
  /** Campo do resultado que carrega a prova (ex.: 'id', 'activityId', 'count'). */
  field: string;
  /** Valor da prova: identificador do registro ou nº de linhas afetadas. */
  ref: string | number;
}

export interface VoiceCommandExecutionViewInput {
  success: boolean;
  confirmed: boolean;
  simulated?: boolean;
  timedOut?: boolean;
  committedAt?: string;
  evidence?: VoiceCommandEvidenceView;
  error?: string;
}

export interface VoiceCommandResultViewInput {
  status: string;
  execution?: VoiceCommandExecutionViewInput;
  confirmationId?: string;
  expiresAt?: string;
  reason?: string;
  missingSlots?: string[];
}

export type VoiceCommandConfirmationState =
  | 'pending_confirmation'
  | 'done'
  | 'unverified'
  | 'simulated'
  | 'unknown'
  | 'failed'
  | 'cancelled'
  | 'expired';

export type VoiceCommandConfirmationTone = 'positive' | 'warning' | 'negative' | 'neutral';

export interface VoiceCommandConfirmationView {
  state: VoiceCommandConfirmationState;
  tone: VoiceCommandConfirmationTone;
  /** Título curto exibido na tela (pt-BR). */
  title: string;
  /** Explicação honesta do desfecho (pt-BR), sem afirmar o que não foi provado. */
  message: string;
  /** Só presente em `done`: a prova do commit, pronta para exibição. */
  evidenceLabel?: string;
  /** Só presente em `done` quando o commit tem horário registrado. */
  committedAtLabel?: string;
  /** Só presente em `pending_confirmation`: quando a confirmação expira. */
  expiresAtLabel?: string;
  /** Região viva para leitores de tela: falha/sem prova interrompe; sucesso não. */
  ariaLive: 'polite' | 'assertive';
  /** true somente em `done` — a UI nunca deve derivar sucesso de outro campo. */
  isDone: boolean;
}

const EVIDENCE_FIELD_LABELS: Record<string, string> = {
  id: 'Registro',
  activityId: 'Atividade',
  leadId: 'Lead',
  dealId: 'Negócio',
  entityId: 'Registro',
  recordId: 'Registro',
  meetingId: 'Reunião',
  taskId: 'Tarefa',
  count: 'Registros afetados',
  affected: 'Registros afetados',
  affectedRows: 'Registros afetados',
  updated: 'Registros atualizados',
  created: 'Registros criados',
};

function formatInstant(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(date);
}

/** Evidência exibível: ref não-vazia (string) ou número finito diferente de zero. */
function evidenceLabel(evidence: VoiceCommandEvidenceView | undefined): string | undefined {
  if (!evidence || typeof evidence.field !== 'string' || evidence.field.trim() === '') {
    return undefined;
  }
  const { ref } = evidence;
  const valid =
    (typeof ref === 'string' && ref.trim().length > 0) ||
    (typeof ref === 'number' && Number.isFinite(ref) && ref !== 0);
  if (!valid) return undefined;
  const label = EVIDENCE_FIELD_LABELS[evidence.field] ?? 'Evidência';
  // Ref truncada: prova visível sem despejar identificador longo na tela.
  const shown = String(ref).trim().slice(0, 64);
  return `${label}: ${shown}`;
}

function view(
  partial: Omit<VoiceCommandConfirmationView, 'isDone'>,
): VoiceCommandConfirmationView {
  return { ...partial, isDone: partial.state === 'done' };
}

/**
 * Deriva o estado visual a partir do resultado do router/processor.
 * Nenhum caminho além de `done` pode ser renderizado como sucesso.
 */
export function deriveVoiceCommandConfirmationView(
  result: VoiceCommandResultViewInput,
): VoiceCommandConfirmationView {
  const execution = result.execution;

  if (result.status === 'needs_confirmation') {
    return view({
      state: 'pending_confirmation',
      tone: 'neutral',
      title: 'Confirme para executar',
      message: 'Nada foi executado ainda. Confirme para aplicar o comando.',
      expiresAtLabel: formatInstant(result.expiresAt),
      ariaLive: 'polite',
    });
  }

  if (result.status === 'confirmation_cancelled') {
    return view({
      state: 'cancelled',
      tone: 'neutral',
      title: 'Comando cancelado',
      message: 'O comando foi descartado e nada foi executado.',
      ariaLive: 'polite',
    });
  }

  if (result.status === 'confirmation_expired') {
    return view({
      state: 'expired',
      tone: 'warning',
      title: 'Confirmação expirada',
      message: 'O prazo para confirmar venceu e nada foi executado. Repita o comando.',
      ariaLive: 'assertive',
    });
  }

  // Simulação nunca é execução real, mesmo que algum campo afirme sucesso.
  if (execution?.simulated === true) {
    return view({
      state: 'simulated',
      tone: 'warning',
      title: 'Simulação — nada foi executado',
      message: 'Este resultado é uma simulação. Nenhum registro foi alterado.',
      ariaLive: 'assertive',
    });
  }

  // Timeout: desfecho desconhecido — a mutação pode concluir depois.
  if (execution?.timedOut === true) {
    return view({
      state: 'unknown',
      tone: 'warning',
      title: 'Resultado desconhecido',
      message:
        'O comando demorou demais e não foi possível confirmar o desfecho. Verifique o registro antes de repetir.',
      ariaLive: 'assertive',
    });
  }

  const claimedSuccess =
    result.status === 'executed' || (execution?.success === true && execution?.confirmed === true);

  if (claimedSuccess) {
    const label = evidenceLabel(execution?.evidence);
    if (execution?.success === true && execution?.confirmed === true && label) {
      return view({
        state: 'done',
        tone: 'positive',
        title: 'Feito — execução comprovada',
        message: 'O comando foi executado e o registro abaixo prova o commit.',
        evidenceLabel: label,
        committedAtLabel: formatInstant(execution.committedAt),
        ariaLive: 'polite',
      });
    }
    // Afirma sucesso sem prova exibível: B-07 na camada visual. Nunca "feito".
    return view({
      state: 'unverified',
      tone: 'warning',
      title: 'Execução não comprovada',
      message:
        'O comando retornou sem evidência verificável do registro. Não considere como feito; verifique antes de repetir.',
      ariaLive: 'assertive',
    });
  }

  const failureMessages: Record<string, { title: string; message: string }> = {
    denied: {
      title: 'Comando não autorizado',
      message: 'Você não tem permissão para executar este comando. Nada foi alterado.',
    },
    confirmation_denied: {
      title: 'Confirmação recusada',
      message: 'A confirmação não foi aceita e nada foi executado.',
    },
    executor_not_bound: {
      title: 'Comando indisponível',
      message: 'Nenhum executor real está vinculado a este comando. Nada foi executado.',
    },
    unrecognized: {
      title: 'Comando não reconhecido',
      message: 'Não entendi o comando. Nada foi executado; tente de novo.',
    },
    ambiguous: {
      title: 'Comando ambíguo',
      message: 'O comando pode significar mais de uma ação. Nada foi executado; seja mais específico.',
    },
    incomplete: {
      title: 'Comando incompleto',
      message:
        result.missingSlots && result.missingSlots.length > 0
          ? `Faltam informações: ${result.missingSlots.join(', ')}. Nada foi executado.`
          : 'Faltam informações para executar. Nada foi executado.',
    },
  };

  const failure = failureMessages[result.status] ?? {
    title: 'Comando não executado',
    message: 'O comando falhou e nada foi confirmado como feito.',
  };

  return view({
    state: 'failed',
    tone: 'negative',
    title: failure.title,
    message: failure.message,
    ariaLive: 'assertive',
  });
}
