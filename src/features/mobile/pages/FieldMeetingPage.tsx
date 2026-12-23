/**
 * Página da reunião de campo (mobile): monta o FieldMeetingRecorder numa rota
 * real autenticada (/app/field-meeting), em vez de o componente existir só como
 * export sem tela. Lead pode vir pré-preenchido via ?leadId=.
 */
import { useSearchParams } from 'react-router-dom';
import { FieldMeetingRecorder } from '../components/FieldMeetingRecorder.js';

export function FieldMeetingPage() {
  const [searchParams] = useSearchParams();
  const leadId = searchParams.get('leadId') ?? '';
  return (
    <main className="mx-auto w-full max-w-2xl p-4">
      <FieldMeetingRecorder initialLeadId={leadId} />
    </main>
  );
}
