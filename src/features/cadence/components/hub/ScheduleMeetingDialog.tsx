import { useState } from 'react';
import { Button } from '../../../../components/ui/Button.js';
import { Dialog } from '../../../../components/ui/Dialog.js';
import { toast } from '../../../../lib/toast.js';
import { isValidDateTimeRange } from '../../../../shared/utils/date-input.js';
import { cadenceApi } from '../../cadence.api.js';

/**
 * `POST /leads/:leadId/schedule-meeting` (CYC-004) já existia, testado (confirmação verificável,
 * cria Note + evento de calendário), mas sem nenhum ponto de acionamento na UI — nenhum vendedor
 * conseguia registrar uma reunião confirmada a partir desta tela (achado do Piloto 016).
 */
export function ScheduleMeetingDialog({
  leadId,
  isOpen,
  onClose,
}: {
  leadId: string | null;
  isOpen: boolean;
  onClose: () => void;
}) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const rangeInvalid = Boolean(start && end) && !isValidDateTimeRange(start, end);

  const reset = () => {
    setStart('');
    setEnd('');
  };

  const handleSubmit = async () => {
    if (!leadId || !start || !end) {
      toast.error('Informe o início e o fim da reunião.');
      return;
    }
    if (!isValidDateTimeRange(start, end)) {
      toast.error('O fim da reunião deve ser depois do início.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await cadenceApi.scheduleMeeting(leadId, {
        proposedStart: new Date(start).toISOString(),
        proposedEnd: new Date(end).toISOString(),
      });
      toast.success(
        result.meetUrl
          ? 'Reunião confirmada com Google Meet — convite enviado ao lead por e-mail.'
          : 'Reunião confirmada e registrada no calendário.',
      );
      reset();
      onClose();
    } catch (err: any) {
      toast.error((err as Error).message || 'Não foi possível registrar a reunião.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={() => {
        if (!submitting) {
          reset();
          onClose();
        }
      }}
      title="Agendar reunião confirmada"
      preventClose={submitting}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Registrando…' : 'Confirmar reunião'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-ink-2">
          Use somente após confirmação verbal/escrita real do lead — esta ação registra a reunião
          como confirmada manualmente e cria o evento no calendário.
        </p>
        <div>
          <label htmlFor="meeting-start" className="block text-xs font-semibold text-ink-2 mb-1">
            Início
          </label>
          <input
            id="meeting-start"
            name="meeting-start"
            type="datetime-local"
            required
            aria-invalid={rangeInvalid || undefined}
            aria-describedby={rangeInvalid ? 'meeting-range-error' : undefined}
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          />
        </div>
        <div>
          <label htmlFor="meeting-end" className="block text-xs font-semibold text-ink-2 mb-1">
            Fim
          </label>
          <input
            id="meeting-end"
            name="meeting-end"
            type="datetime-local"
            required
            min={start || undefined}
            aria-invalid={rangeInvalid || undefined}
            aria-describedby={rangeInvalid ? 'meeting-range-error' : undefined}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          />
        </div>
        {rangeInvalid && (
          <p
            id="meeting-range-error"
            role="alert"
            className="text-xs font-semibold text-red-600 dark:text-red-400"
          >
            O fim da reunião deve ser depois do início.
          </p>
        )}
      </div>
    </Dialog>
  );
}
