import { CalendarClock, Pause, Play, Square } from 'lucide-react';
import { useState } from 'react';
import { useConfirmDialog } from '../../../../components/ui/ConfirmDialog.js';
import { toast } from '../../../../lib/toast.js';
import { cadenceApi, type CadenceRunDTO } from '../../cadence.api.js';
import { formatDateTime } from './constants.js';

/** CYC-009 (onda 29) — as únicas duas ações reais possíveis num run não-terminal (`pauseCadenceRun`/`resumeCadenceRun`/`stopCadenceManually` já existiam no domínio, só sem rota nenhuma chamando-os). Parar é irreversível (mesmo raciocínio de `stopCadenceManually` — "distinta de pausa: não tem retomada") — por isso exige confirmação, mesmo padrão de `window.confirm` já usado em `LeadDetailDrawer.tsx` para excluir um lead. */
export function CadenceRunActions({
  run,
  onChanged,
  onScheduleMeeting,
}: {
  run: CadenceRunDTO;
  onChanged: () => void;
  onScheduleMeeting: () => void;
}) {
  const [pending, setPending] = useState<'pause' | 'resume' | 'stop' | null>(null);
  // RES-004: identificador humano estável (início + etapa), sem ID técnico e sem colidir
  // entre linhas de leads distintos com o mesmo rótulo genérico.
  const runLabel = `cadência de ${run.leadName ?? 'lead vinculado'} iniciada em ${formatDateTime(run.startedAt)}, etapa ${run.currentTouchOrder}`;
  const { confirm, dialog } = useConfirmDialog();

  const confirmStop = () =>
    confirm({
      title: 'Parar cadência',
      description:
        'Parar esta cadência? Diferente de pausar, uma cadência parada não pode ser retomada.',
      confirmLabel: 'Parar',
      variant: 'danger',
    });

  const scheduleButton = (
    <button
      type="button"
      onClick={onScheduleMeeting}
      aria-label={`Agendar reunião confirmada — ${runLabel}`}
      title="Agendar reunião confirmada"
      className="p-1.5 text-ink-2 hover:text-brand hover:bg-surface-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      <CalendarClock className="w-3.5 h-3.5" />
    </button>
  );

  const runAction = async (
    action: 'pause' | 'resume' | 'stop',
    fn: () => Promise<CadenceRunDTO>,
    successMessage: string,
  ) => {
    setPending(action);
    try {
      await fn();
      toast.success(successMessage);
      onChanged();
    } catch (err: any) {
      toast.error((err as Error).message || 'Não foi possível concluir a ação.');
    } finally {
      setPending(null);
    }
  };

  if (run.status === 'active') {
    return (
      <div className="flex items-center justify-end gap-1">
        {scheduleButton}
        <button
          type="button"
          onClick={() => runAction('pause', () => cadenceApi.pauseRun(run.id), 'Cadência pausada.')}
          disabled={pending !== null}
          aria-label={`Pausar ${runLabel}`}
          title="Pausar"
          className="p-1.5 text-ink-2 hover:text-brand hover:bg-surface-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Pause className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={async () => {
            if (!(await confirmStop())) return;
            void runAction('stop', () => cadenceApi.stopRun(run.id), 'Cadência parada.');
          }}
          disabled={pending !== null}
          aria-label={`Parar ${runLabel}`}
          title="Parar"
          className="p-1.5 text-ink-2 hover:text-danger-active dark:hover:text-danger hover:bg-surface-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
        {dialog}
      </div>
    );
  }

  if (run.status === 'paused') {
    return (
      <div className="flex items-center justify-end gap-1">
        {scheduleButton}
        <button
          type="button"
          onClick={() =>
            runAction('resume', () => cadenceApi.resumeRun(run.id), 'Cadência retomada.')
          }
          disabled={pending !== null}
          aria-label={`Retomar ${runLabel}`}
          title="Retomar"
          className="p-1.5 text-ink-2 hover:text-brand hover:bg-surface-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Play className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={async () => {
            if (!(await confirmStop())) return;
            void runAction('stop', () => cadenceApi.stopRun(run.id), 'Cadência parada.');
          }}
          disabled={pending !== null}
          aria-label={`Parar ${runLabel}`}
          title="Parar"
          className="p-1.5 text-ink-2 hover:text-danger-active dark:hover:text-danger hover:bg-surface-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
        {dialog}
      </div>
    );
  }

  return <span className="text-ink-2 text-right block">—</span>;
}
