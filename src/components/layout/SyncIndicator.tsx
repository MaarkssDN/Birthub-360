import { AnimatePresence, motion } from 'framer-motion';
import { CloudOff, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.js';
import { offlineSyncService } from '../../features/mobile/offlineSync.service.js';

export type NetworkSyncStatus = 'online' | 'offline' | 'syncing';

export interface SyncStateDetail {
  status: NetworkSyncStatus;
  pendingCount: number;
  lastSyncedAt: Date | null;
  /** Última tentativa de sincronização falhou (estado anterior preservado). */
  syncError: boolean;
}

export const SYNC_STATUS_EVENT = 'app:sync-status';

export interface SyncStatusEventDetail {
  status?: NetworkSyncStatus;
  pendingCount?: number;
}

/**
 * Dispara evento global de sincronização para ser consumido pelo Shell/Header
 */
export function dispatchSyncStatus(detail: SyncStatusEventDetail) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SYNC_STATUS_EVENT, { detail }));
  }
}

/**
 * Hook para monitorar estado de conectividade e sincronização em tempo real.
 * Suporta detecção nativa de rede (navigator.onLine), barramento customizado e
 * o serviço de fila de sincronização mobile (offlineSyncService).
 */
export function useNetworkSync(): SyncStateDetail & {
  triggerManualSync: () => void;
} {
  const isOnline = useOnlineStatus();
  const [status, setStatus] = useState<NetworkSyncStatus>(() => (isOnline ? 'online' : 'offline'));
  const [pendingCount, setPendingCount] = useState<number>(0);
  // Sem registro até uma sincronização real concluir nesta sessão — nunca
  // inicializar como "agora", o que afirmaria um sync que não aconteceu.
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncError, setSyncError] = useState(false);
  const isFirstRender = useRef(true);

  // Sincroniza com as mudanças do status de conectividade (online / offline)
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    if (!isOnline) {
      setStatus('offline');
      // Pendentes reais da fila local — nunca fabricar uma contagem.
      try {
        setPendingCount(offlineSyncService.getStats().pending);
      } catch {
        // Sem adapter de storage: mantém a última contagem conhecida.
      }
    } else {
      // Ao reconectar vindo de offline, entra no estado transitório de sincronização das alterações
      setStatus('syncing');
      offlineSyncService
        .sync()
        .then((result) => {
          const stats = offlineSyncService.getStats();
          setStatus(stats.pending > 0 && !stats.isOnline ? 'offline' : 'online');
          setPendingCount(stats.pending);
          if (result.failed === 0 && result.remaining === 0) {
            setLastSyncedAt(new Date());
            setSyncError(false);
          } else {
            // Falha/incompleto: não carimba "sincronizado agora".
            setSyncError(result.failed > 0);
          }
        })
        .catch(() => {
          setStatus('online');
          setSyncError(true);
          try {
            setPendingCount(offlineSyncService.getStats().pending);
          } catch {
            // Mantém a última contagem conhecida.
          }
        });
    }
  }, [isOnline]);

  // Integração com o offlineSyncService (fila de alterações locais)
  useEffect(() => {
    try {
      const stats = offlineSyncService.getStats();
      if (stats.pending > 0) {
        setPendingCount(stats.pending);
      }

      const unsubscribe = offlineSyncService.subscribe((event) => {
        const currentStats = offlineSyncService.getStats();
        if (event.type === 'sync_start') {
          setStatus('syncing');
          setPendingCount(currentStats.pending);
        } else if (event.type === 'sync_completed') {
          setStatus(currentStats.pending > 0 && !currentStats.isOnline ? 'offline' : 'online');
          setPendingCount(currentStats.pending);
          if (event.result.failed === 0 && event.result.remaining === 0) {
            setLastSyncedAt(new Date());
            setSyncError(false);
          } else if (event.result.failed > 0) {
            setSyncError(true);
          }
        } else if (event.type === 'enqueued') {
          setPendingCount(currentStats.pending);
        } else if (event.type === 'network_change') {
          if (event.status === 'offline') {
            setStatus('offline');
          }
        }
      });

      return () => unsubscribe();
    } catch {
      // Ambiente de teste ou sem adapter de storage nativo
    }
  }, []);

  // Listener para eventos customizados de sincronização
  useEffect(() => {
    const handleSyncEvent = (event: Event) => {
      const customEvent = event as CustomEvent<SyncStatusEventDetail>;
      if (customEvent.detail) {
        if (customEvent.detail.status) {
          setStatus(customEvent.detail.status);
        }
        if (typeof customEvent.detail.pendingCount === 'number') {
          setPendingCount(customEvent.detail.pendingCount);
        }
        // Status 'online' via evento não comprova sincronização concluída:
        // lastSyncedAt só muda com resultado real da fila (acima).
      }
    };

    window.addEventListener(SYNC_STATUS_EVENT, handleSyncEvent);
    return () => window.removeEventListener(SYNC_STATUS_EVENT, handleSyncEvent);
  }, []);

  const triggerManualSync = useCallback(() => {
    if (!isOnline) return;
    const previousStatus = status;
    const previousPending = pendingCount;
    setStatus('syncing');
    offlineSyncService
      .sync()
      .then((result) => {
        const stats = offlineSyncService.getStats();
        if (result.failed > 0) {
          // Erro: mantém o estado anterior (status/pendentes/último sync)
          // e sinaliza a falha — nada de "online, 0 pendentes, agora".
          setStatus(previousStatus === 'syncing' ? 'online' : previousStatus);
          // Pendentes reais pós-tentativa (parte pode ter sincronizado).
          setPendingCount(stats.pending);
          setSyncError(true);
          return;
        }
        setStatus(stats.pending > 0 && !stats.isOnline ? 'offline' : 'online');
        setPendingCount(stats.pending);
        setSyncError(false);
        if (result.remaining === 0) {
          setLastSyncedAt(new Date());
        }
      })
      .catch(() => {
        setStatus(previousStatus === 'syncing' ? 'online' : previousStatus);
        setPendingCount(previousPending);
        setSyncError(true);
      });
  }, [isOnline, status, pendingCount]);

  return { status, pendingCount, lastSyncedAt, syncError, triggerManualSync };
}

/**
 * OfflineBadge
 * Badge visual conciso para sinalização do modo offline no header ou shell.
 */
export function OfflineBadge({ className = '' }: { className?: string }) {
  const { status, pendingCount, syncError } = useNetworkSync();

  if (status === 'online' && !syncError) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold tracking-wide transition-all ${
        status === 'offline'
          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
          : 'bg-brand/15 text-brand border border-brand/30'
      } ${className}`}
    >
      {status === 'offline' ? (
        <>
          <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            Offline
            {pendingCount > 0 ? ` (${pendingCount} pendente${pendingCount > 1 ? 's' : ''})` : ''}
          </span>
        </>
      ) : status === 'online' && syncError ? (
        <>
          <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Erro ao sincronizar</span>
        </>
      ) : (
        <>
          <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
          <span>Sincronizando…</span>
        </>
      )}
    </div>
  );
}

/**
 * SyncIndicator
 * Indicador completo de conectividade e sincronização (Online / Offline / Sincronizando)
 * Integrado ao AppTopbar do CRM Birth Hub 360°.
 */
export function SyncIndicator({ className = '' }: { className?: string }) {
  const { status, pendingCount, lastSyncedAt, syncError, triggerManualSync } = useNetworkSync();
  const lastSyncedLabel = lastSyncedAt
    ? lastSyncedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : null;
  const [showTooltip, setShowTooltip] = useState(false);

  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <button
        type="button"
        onClick={status === 'offline' ? undefined : triggerManualSync}
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
        onFocus={() => setShowTooltip(true)}
        onBlur={() => setShowTooltip(false)}
        aria-label={
          status === 'syncing'
            ? 'Sincronizando alterações locais pendentes'
            : syncError
              ? `Erro na última sincronização. ${pendingCount} alteraç${pendingCount === 1 ? 'ão pendente' : 'ões pendentes'}. Última sincronização: ${lastSyncedLabel ?? 'sem registro'}. Toque para tentar novamente.`
              : status === 'online'
                ? `Conexão online. Última sincronização: ${lastSyncedLabel ?? 'sem registro nesta sessão'}.`
                : `Modo offline ativo. ${pendingCount} alteraç${pendingCount === 1 ? 'ão' : 'ões'} salva${pendingCount === 1 ? 's' : 's'} localmente.`
        }
        className={`group relative flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-all duration-200 border cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
          status === 'online' && syncError
            ? 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-300 hover:bg-rose-500/15'
            : status === 'online'
              ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/15'
            : status === 'syncing'
              ? 'border-brand/30 bg-brand/10 text-brand-ink dark:text-brand hover:bg-brand/15'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/15 animate-pulse'
        }`}
      >
        {status === 'online' && syncError && (
          <>
            <CloudOff className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <span className="font-mono text-[11px] font-semibold">
              Erro ao sincronizar{pendingCount > 0 ? ` (${pendingCount})` : ''}
            </span>
          </>
        )}

        {status === 'online' && !syncError && (
          <>
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
            <span className="font-mono text-[11px]">Online</span>
          </>
        )}

        {status === 'syncing' && (
          <>
            <RefreshCw className="h-3 w-3 animate-spin text-brand" aria-hidden="true" />
            <span className="font-mono text-[11px]">Sincronizando…</span>
          </>
        )}

        {status === 'offline' && (
          <>
            <CloudOff
              className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <span className="font-mono text-[11px] font-semibold">
              Offline{pendingCount > 0 ? ` (${pendingCount})` : ''}
            </span>
          </>
        )}
      </button>

      {/* Tooltip acessível explicativo */}
      <AnimatePresence>
        {showTooltip && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            transition={{ duration: 0.15 }}
            role="tooltip"
            className="absolute top-full mt-2 right-0 z-50 min-w-[220px] max-w-xs p-2.5 rounded-xl bg-surface-elevated border border-line shadow-xl text-left text-xs pointer-events-none"
          >
            <div className="flex items-center gap-2 mb-1">
              {status === 'online' && <Wifi className="w-3.5 h-3.5 text-emerald-500" />}
              {status === 'syncing' && (
                <RefreshCw className="w-3.5 h-3.5 text-brand animate-spin" />
              )}
              {status === 'offline' && <WifiOff className="w-3.5 h-3.5 text-amber-500" />}
              <span className="font-bold text-ink">
                {status === 'online' && syncError && 'Erro ao sincronizar'}
                {status === 'online' && !syncError && 'Conectado à nuvem'}
                {status === 'syncing' && 'Sincronização em andamento'}
                {status === 'offline' && 'Modo Offline Ativo'}
              </span>
            </div>
            <p className="text-[11px] text-ink-2 leading-relaxed">
              {status === 'online' &&
                syncError &&
                'A última tentativa de sincronização falhou; o estado anterior foi mantido. Toque para tentar novamente.'}
              {status === 'online' &&
                !syncError &&
                (lastSyncedLabel
                  ? 'Conexão ativa com o servidor.'
                  : 'Conexão ativa. Nenhuma sincronização registrada nesta sessão.')}
              {status === 'syncing' && 'Enviando alterações gravadas localmente para o backend…'}
              {status === 'offline' &&
                'Suas ações no CRM serão armazenadas localmente no dispositivo e sincronizadas assim que a conexão retornar.'}
            </p>
            <p className="mt-1 text-[11px] text-ink-2">
              Última sincronização: {lastSyncedLabel ?? '— sem registro'}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
