import { PhoneCall, Target } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '../../../components/ui/EmptyState.js';
import { Skeleton } from '../../../components/ui/Skeleton.js';
import { useAuth } from '../../../contexts/AuthContext.js';
import { hasRequiredRole } from '../../../lib/auth/authorization.js';
import { toast } from '../../../lib/toast.js';
import { voiceCommandBus } from '../../../lib/voiceCommandBus.js';
import { type MesaQueueResponse, mesaTratamentoApi } from '../mesaTratamento.api.js';
import { CurrentLeadCard } from './CurrentLeadCard.js';
import { ManagementPanel } from './ManagementPanel.js';
import { PomodoroWidget } from './PomodoroWidget.js';
import { QueueList } from './QueueList.js';
import { SdrDashboard } from './SdrDashboard.js';

type MesaTab = 'fila' | 'dashboard';

/** Página da Mesa de Tratamento SDR. ADMIN/GESTOR e CLOSER/SDR veem a mesma fila (ADMIN/GESTOR sem
 *  filtro de dono = fila do time todo); ADMIN/GESTOR adicionalmente veem o painel de gestão
 *  (`ManagementPanel`) abaixo do lead atual — reatribuir responsável, comentar, marcar decidido. */
export function MesaTratamento() {
  const { currentUser } = useAuth();
  const [tab, setTab] = useState<MesaTab>('fila');
  const [data, setData] = useState<MesaQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await mesaTratamentoApi.queue();
      setData(result);
      return true;
    } catch (err: any) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar a fila.');
      toast.error('Falha ao carregar a Mesa de Tratamento.');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  // Comando de voz "sincronizar" — reusa o mesmo assistente global de voz do resto do app (ver
  // PomodoroWidget.tsx para o comentário completo sobre por que via voiceCommandBus em vez de um
  // microfone próprio desta tela).
  useEffect(() => {
    voiceCommandBus.registerCommands('mesa-tratamento:fila', [
      {
        keywords: ['sincronizar', 'atualizar fila'],
        phrase: 'sincronizar',
        confirmationLabel: 'Fila sincronizada',
        handler: loadQueue,
      },
    ]);
    return () => voiceCommandBus.unregister('mesa-tratamento:fila');
  }, [loadQueue]);

  function renderFila() {
    if (loading && !data) {
      return (
        <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_0.7fr] gap-4">
          <Skeleton className="h-[520px] rounded-card" />
          <Skeleton className="h-[520px] rounded-card" />
        </div>
      );
    }

    if (error && !data) {
      return (
        <EmptyState
          title="Não foi possível carregar a Mesa de Tratamento"
          description={error}
          actionLabel="Tentar novamente"
          onAction={loadQueue}
          icon={<PhoneCall className="w-8 h-8 text-brand" />}
        />
      );
    }

    if (!data?.connectionId) {
      return (
        <EmptyState
          title="Bitrix24 não conectado"
          description="Conecte um portal Bitrix24 em Configurações antes de usar a Mesa de Tratamento."
          icon={<PhoneCall className="w-8 h-8 text-brand" />}
        />
      );
    }

    if (!data.current) {
      return (
        <EmptyState
          title="Fila produtiva zerada 🎯"
          description={`Nenhum Lead aberto atribuído a ${currentUser?.name ?? 'você'} no momento.`}
          actionLabel="Atualizar"
          onAction={loadQueue}
          icon={<Target className="w-8 h-8 text-brand" />}
        />
      );
    }

    const isManager = hasRequiredRole(currentUser?.role ?? '', ['ADMIN', 'GESTOR']);

    return (
      <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_0.7fr] gap-4 items-start">
        <div className="space-y-4">
          <CurrentLeadCard
            lead={data.current}
            leadStatuses={data.leadStatuses}
            onRegistered={loadQueue}
          />
          {isManager && (
            <ManagementPanel
              leadId={data.current.id}
              connectionId={data.connectionId}
              onActionComplete={loadQueue}
            />
          )}
        </div>
        <QueueList queue={data.queue} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PomodoroWidget />

      {/* Abas Fila/Dashboard — semântica de tablist (precedente M10/M11);
          o conteúdo remonta com motion-safe:animate-fade-in (300 ms, só opacity) a cada
          troca; sem animação com prefers-reduced-motion. */}
      <div
        className="flex gap-1.5 border-b border-line"
        role="tablist"
        aria-label="Mesa de Tratamento"
      >
        {[
          { value: 'fila' as const, label: 'Fila' },
          { value: 'dashboard' as const, label: 'Dashboard' },
        ].map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={`border-b-2 px-3 pb-2.5 text-sm font-bold transition-colors duration-200 ${
              tab === t.value
                ? 'border-brand text-ink'
                : 'border-transparent text-ink-2 hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div key={tab} className="motion-safe:animate-fade-in motion-reduce:animate-none">
        {tab === 'fila' ? renderFila() : <SdrDashboard />}
      </div>
    </div>
  );
}
