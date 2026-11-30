import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ShieldAlert,
  HeartPulse,
  Activity,
  Zap,
  Shield,
  Clock,
  Wifi,
  WifiOff,
  Loader2,
  Lock,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { io, type Socket } from 'socket.io-client';
import { useSessionStore } from '../../store/useSessionStore.js';
import { logger } from '../../../../lib/logger.js';

interface Alert {
  id: string;
  level: 'info' | 'warning' | 'critical';
  message: string;
  timestamp: number;
}

interface EmotionSnapshot {
  empathy: number;
  confidence: number;
  frustration: number;
}

interface IntentSnapshot {
  primary: string;
  confidence: number;
}

interface TelemetryPayload {
  // The current server implementation does not always stamp every event with the sessionId of
  // the call it belongs to (see handoff 11-para-00-socketio-tenant-rbac-audit.md). When it is
  // present we use it as a defense-in-depth filter so this component can never render another
  // session's data as if it were the one being watched.
  sessionId?: string;
  callDuration: number;
  emotions: EmotionSnapshot;
  intent: IntentSnapshot;
  objections: string[];
  alerts?: Alert[];
}

interface InterventionPayload {
  sessionId?: string;
  by?: string;
  at?: number;
}

interface InterventionState {
  active: boolean;
  triggeredByMe: boolean;
  actorLabel: string;
  at: number;
}

type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface LiveSupervisorProps {
  sessionId: string;
}

// RBAC for call intervention: the platform has a real `Permission` ('supervision:intervene')
// grantable to any `Role` (the 'supervisor' and 'admin' system roles receive it by default — see
// handoff 01-para-11-supervisor-permission-frontend.md). `useSessionStore` now populates
// `user.permissions` live from `GET /api/auth/me` (see handoff
// 02-para-11-permissions-disponivel-no-sessionstore.md), so this reads the real permission instead
// of hardcoding role names — no magic role strings to keep in sync with the server. This check is
// UX/defense-in-depth only — the authoritative enforcement belongs on the socket server (see
// handoff 11-para-00-socketio-tenant-rbac-audit.md, resolved via 01-para-00-intervene-permission-
// socketio.md) and must never be trusted from the client alone.
export function LiveSupervisor({ sessionId }: LiveSupervisorProps) {
  const user = useSessionStore((s) => s.user);
  const canIntervene = !!user && !!user.permissions?.includes('supervision:intervene');

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [lastUpdateAt, setLastUpdateAt] = useState<number | null>(null);
  // Emotion/intent start as "no data yet" (null), never a fabricated baseline. Rendering a fake
  // 85/90/10 before any real telemetry arrives would be exactly the kind of invented metric
  // AGENTS.md §14 prohibits.
  const [emotions, setEmotions] = useState<EmotionSnapshot | null>(null);
  const [intent, setIntent] = useState<IntentSnapshot | null>(null);
  const [objections, setObjections] = useState<string[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [callDuration, setCallDuration] = useState<number>(0);
  const [socketInstance, setSocketInstance] = useState<Socket | null>(null);
  const [intervention, setIntervention] = useState<InterventionState | null>(null);
  const [criticalAnnouncement, setCriticalAnnouncement] = useState<string>('');
  // Non-critical (info/warning) alerts also need to reach assistive tech — see
  // .agents/handoffs/onda-3/03-para-11-livesupervisor-aria-live.md. They get their own "polite"
  // region so they never interrupt in-progress reading the way the critical "assertive" region
  // intentionally does.
  const [politeAnnouncement, setPoliteAnnouncement] = useState<string>('');

  const announcedAlertIds = useRef<Set<string>>(new Set());
  const hasConnectedOnceRef = useRef(false);

  useEffect(() => {
    announcedAlertIds.current = new Set();
    hasConnectedOnceRef.current = false;
    setConnectionStatus('connecting');
    setLastUpdateAt(null);
    setEmotions(null);
    setIntent(null);
    setObjections([]);
    setAlerts([]);
    setCallDuration(0);
    setIntervention(null);

    const socket = io(window.location.origin, {
      transports: ['websocket', 'polling'],
    });

    setSocketInstance(socket);

    socket.on('connect', () => {
      hasConnectedOnceRef.current = true;
      setConnectionStatus('connected');
      // Declares intent to watch this specific session so a tenant/session-scoped server can
      // join this socket to the right room. The current server does not implement this yet —
      // see handoff 11-para-00-socketio-tenant-rbac-audit.md — so today it is a no-op there.
      socket.emit('watch_session', { sessionId });
    });

    socket.on('connect_error', () => {
      setConnectionStatus(hasConnectedOnceRef.current ? 'reconnecting' : 'disconnected');
    });

    socket.on('disconnect', () => {
      // socket.io-client reconnects automatically by default, so a drop mid-session is a
      // "reconnecting" state, never a silent freeze of the last known data as if it were live.
      setConnectionStatus('reconnecting');
    });

    socket.on('telemetry_stream', (data: TelemetryPayload) => {
      if (data?.sessionId && data.sessionId !== sessionId) {
        logger.warn(
          {
            expected: sessionId,
            received: data.sessionId,
          },
          'LiveSupervisor: telemetria ignorada — sessionId não corresponde à sessão observada',
        );
        return;
      }
      setLastUpdateAt(Date.now());
      setCallDuration(data.callDuration);
      setEmotions(data.emotions);
      setIntent(data.intent);
      setObjections(data.objections ?? []);
      setAlerts(data.alerts ?? []);
    });

    socket.on('intervention_triggered', (data?: InterventionPayload) => {
      if (data?.sessionId && data.sessionId !== sessionId) return;
      setIntervention((prev) =>
        // A local optimistic "triggeredByMe" record always wins over a broadcast echo of our
        // own action; only a *different* actor's intervention should overwrite it.
        prev?.triggeredByMe
          ? prev
          : {
              active: true,
              triggeredByMe: false,
              actorLabel: data?.by || 'Outro supervisor',
              at: data?.at ?? Date.now(),
            },
      );
    });

    socket.on('intervention_error', (data?: { message?: string }) => {
      // The client-side `canIntervene` gate is UX only — the server is the authoritative check
      // (see server.ts, which enforces the 'supervision:intervene' permission via hasPermission()).
      // If it rejects the request, roll back the optimistic state instead of showing an
      // intervention that never actually happened.
      logger.warn(
        {
          message: data?.message,
        },
        'LiveSupervisor: intervenção rejeitada pelo servidor',
      );
      setIntervention((prev) => (prev?.triggeredByMe ? null : prev));
    });

    return () => {
      socket.disconnect();
    };
  }, [sessionId]);

  // Every alert must be announceable to assistive tech, not just a color change on the visual
  // log — see .agents/handoffs/onda-3/03-para-11-livesupervisor-aria-live.md. Each alert is
  // announced exactly once (tracked by id in announcedAlertIds) through whichever single region
  // matches its level, so screen readers hear one concise message per new alert instead of the
  // whole list re-reading itself on every update:
  //  - 'critical' -> the existing assertive/role="alert" region (interrupts, as it should).
  //  - 'warning'/'info' -> a separate polite/role="status" region (waits its turn).
  useEffect(() => {
    const newAlerts = alerts.filter((a) => !announcedAlertIds.current.has(a.id));
    if (newAlerts.length === 0) return;
    newAlerts.forEach((a) => announcedAlertIds.current.add(a.id));

    const newCritical = newAlerts.filter((a) => a.level === 'critical');
    if (newCritical.length > 0) {
      const latest = newCritical[newCritical.length - 1];
      setCriticalAnnouncement(`Alerta crítico: ${latest.message}`);
    }

    const newNonCritical = newAlerts.filter((a) => a.level !== 'critical');
    if (newNonCritical.length > 0) {
      const latest = newNonCritical[newNonCritical.length - 1];
      const levelLabel = latest.level === 'warning' ? 'Aviso' : 'Informação';
      setPoliteAnnouncement(`${levelLabel}: ${latest.message}`);
    }
  }, [alerts]);

  const handleIntervene = useCallback(() => {
    if (!socketInstance || !canIntervene || intervention?.active) return;
    socketInstance.emit('intervene_call', { sessionId });
    // Optimistic local state — the server is the source of truth for the audit record (who/when),
    // this only reflects the action was sent while awaiting/echoing confirmation.
    setIntervention({
      active: true,
      triggeredByMe: true,
      actorLabel: user?.email || 'Você',
      at: Date.now(),
    });
  }, [socketInstance, canIntervene, intervention, sessionId, user]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60)
      .toString()
      .padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const hasTelemetry = emotions !== null && intent !== null;
  const isStale = connectionStatus !== 'connected' && hasTelemetry;

  return (
    <div className="bg-surface-elevated rounded-2xl border border-line text-ink overflow-hidden shadow-2xl flex flex-col h-full max-h-[800px]">
      {/* Screen-reader-only live region: announces new critical alerts immediately. */}
      <div className="sr-only" role="alert" aria-live="assertive">
        {criticalAnnouncement}
      </div>
      {/* Screen-reader-only live region: announces new non-critical (info/warning) alerts
          without interrupting whatever the user is currently reading. */}
      <div className="sr-only" role="status" aria-live="polite">
        {politeAnnouncement}
      </div>

      <div className="p-4 border-b border-line bg-surface-elevated/50 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-iris/20 text-iris rounded-lg">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold tracking-wide">LIVE SUPERVISOR</h2>
            <p className="text-xs text-ink-2 font-mono">Session: {sessionId.split('-')[0]}</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <ConnectionBadge status={connectionStatus} />
          {connectionStatus === 'connected' && (
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-critical animate-pulse" />
              <span className="text-xs font-mono font-medium text-ink">LIVE</span>
            </div>
          )}
          <div className="flex items-center gap-2 px-3 py-1 bg-surface-2 rounded-full text-xs font-mono">
            <Clock className="w-3 h-3 text-ink-2" />
            {formatTime(callDuration)}
          </div>
        </div>
      </div>

      {isStale && (
        <div className="px-4 py-2 bg-warning/10 border-b border-warning/30 text-warning-active text-xs flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Dados congelados —{' '}
          {connectionStatus === 'reconnecting'
            ? 'reconectando ao stream ao vivo'
            : 'conexão perdida'}
          .{lastUpdateAt && ` Última atualização: ${new Date(lastUpdateAt).toLocaleTimeString()}.`}
        </div>
      )}

      <div className="flex-1 p-6 grid grid-cols-12 gap-6 overflow-y-auto">
        {/* Left Column: Metrics & Intent */}
        <div
          className={`col-span-12 lg:col-span-8 space-y-6 transition-opacity ${isStale ? 'opacity-60' : 'opacity-100'}`}
        >
          {!hasTelemetry ? (
            <div className="bg-surface-2/50 rounded-xl p-8 border border-line text-center text-sm text-ink-2">
              {connectionStatus === 'connected'
                ? 'Aguardando dados reais desta chamada...'
                : 'Sem dados — aguardando conexão com o stream ao vivo.'}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-4">
                <MetricCard
                  title="Empatia"
                  value={emotions.empathy}
                  icon={<HeartPulse className="w-4 h-4" />}
                  color="text-brand-2-active"
                  bg="bg-brand-2/10"
                />
                <MetricCard
                  title="Confiança"
                  value={emotions.confidence}
                  icon={<Shield className="w-4 h-4" />}
                  color="text-ok-active"
                  bg="bg-ok/10"
                />
                <MetricCard
                  title="Frustração"
                  value={emotions.frustration}
                  icon={<Activity className="w-4 h-4" />}
                  color="text-warning-active"
                  bg="bg-warning/10"
                  inverted
                />
              </div>

              <div className="bg-surface-2/50 rounded-xl p-5 border border-line">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                    <Zap className="w-4 h-4 text-iris" />
                    Intenção Atual
                  </h3>
                  <span className="text-xs font-mono text-iris bg-iris/20 px-2 py-1 rounded">
                    Confiança: {intent.confidence}%
                  </span>
                </div>
                <div className="text-xl font-medium text-ink">{intent.primary}</div>
                <div className="mt-4 h-2 bg-surface-interactive rounded-full overflow-hidden">
                  <motion.div
                    className="h-full bg-iris"
                    initial={{ width: 0 }}
                    animate={{ width: `${intent.confidence}%` }}
                    transition={{ duration: 0.5 }}
                  />
                </div>
              </div>
            </>
          )}

          <div className="bg-surface-2/50 rounded-xl p-5 border border-line">
            <h3 className="text-sm font-semibold text-ink flex items-center gap-2 mb-4">
              <AlertCircle className="w-4 h-4 text-warning-active" />
              Objeções Detectadas
            </h3>
            <div className="space-y-3">
              <AnimatePresence>
                {objections.length === 0 ? (
                  <p className="text-sm text-ink-2 italic">
                    Nenhuma objeção registrada nesta sessão.
                  </p>
                ) : (
                  objections.map((obj, i) => (
                    <motion.div
                      key={`${obj}-${i}`}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="p-3 bg-surface-elevated border border-line rounded-lg text-sm text-ink flex items-start gap-3"
                    >
                      <div className="w-2 h-2 rounded-full bg-warning-solid mt-1.5" />
                      {obj}
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Right Column: Real-time Alerts */}
        <div className="col-span-12 lg:col-span-4 flex flex-col">
          <div className="bg-surface-2/50 rounded-xl border border-line flex-1 flex flex-col overflow-hidden">
            <div className="p-4 border-b border-line bg-surface-2/80">
              <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-critical-active" />
                Risk & Alerts Log
              </h3>
            </div>
            <div className="p-4 flex-1 overflow-y-auto space-y-3">
              <AnimatePresence>
                {alerts.length === 0 ? (
                  <p className="text-sm text-ink-2 text-center mt-10">
                    Tudo normal. Nenhum alerta crítico.
                  </p>
                ) : (
                  alerts.map((alert) => (
                    <motion.div
                      key={alert.id}
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      className={`p-3 rounded-lg border text-xs ${
                        alert.level === 'critical'
                          ? 'bg-critical/10 border-critical/30 text-critical-active'
                          : 'bg-warning/10 border-warning/30 text-warning-active'
                      }`}
                    >
                      <div className="flex justify-between items-start mb-1">
                        <span className="font-bold uppercase tracking-wider text-[10px]">
                          {alert.level}
                        </span>
                        <span className="font-mono text-ink-2">
                          {new Date(alert.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <p>{alert.message}</p>
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
            </div>
            <div className="p-4 bg-surface-elevated border-t border-line space-y-2">
              {!canIntervene && (
                <p className="text-[11px] text-ink-2 flex items-center gap-1.5">
                  <Lock className="w-3 h-3" /> Apenas supervisores podem intervir nesta chamada.
                </p>
              )}
              <button
                type="button"
                onClick={handleIntervene}
                disabled={!canIntervene || !!intervention?.active}
                title={
                  !canIntervene ? 'Apenas supervisores podem intervir nesta chamada.' : undefined
                }
                className={`w-full py-2 text-ink text-sm font-bold rounded-lg shadow-lg transition-colors disabled:cursor-not-allowed ${
                  intervention?.active
                    ? 'bg-ok-solid shadow-ok/40'
                    : canIntervene
                      ? 'bg-btn-danger hover:bg-btn-danger-hover shadow-critical/40'
                      : 'bg-surface-interactive shadow-none opacity-60'
                }`}
              >
                {intervention?.active
                  ? intervention.triggeredByMe
                    ? 'INTERVENÇÃO ENVIADA VIA WEBSOCKET'
                    : 'INTERVENÇÃO ATIVA (OUTRO SUPERVISOR)'
                  : 'INTERVIR NA CHAMADA'}
              </button>
              {intervention?.active && (
                <p className="text-[11px] text-ink-2 font-mono">
                  Por {intervention.actorLabel} às {new Date(intervention.at).toLocaleTimeString()}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  const config: Record<
    ConnectionStatus,
    { label: string; className: string; icon: React.ReactNode }
  > = {
    connecting: {
      label: 'CONECTANDO...',
      className: 'text-ink',
      icon: <Loader2 className="w-3 h-3 animate-spin" />,
    },
    connected: {
      label: 'WS CONECTADO',
      className: 'text-ok-active',
      icon: <Wifi className="w-3 h-3" />,
    },
    reconnecting: {
      label: 'RECONECTANDO...',
      className: 'text-warning-active',
      icon: <Loader2 className="w-3 h-3 animate-spin" />,
    },
    disconnected: {
      label: 'WS OFFLINE',
      className: 'text-critical-active',
      icon: <WifiOff className="w-3 h-3" />,
    },
  };
  const { label, className, icon } = config[status];

  return (
    <div className="flex items-center gap-1.5 px-2 py-1 bg-surface-2 rounded-md text-[10px] font-mono font-bold">
      <span className={`flex items-center gap-1 ${className}`}>
        {icon} {label}
      </span>
    </div>
  );
}

function MetricCard({
  title,
  value,
  icon,
  color,
  bg,
  inverted = false,
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
  color: string;
  bg: string;
  inverted?: boolean;
}) {
  const isWarning = inverted ? value > 50 : value < 50;

  return (
    <div className="bg-surface-2/50 rounded-xl p-4 border border-line flex flex-col justify-between">
      <div className="flex items-center justify-between mb-4">
        <div className={`p-2 rounded-lg ${bg} ${color}`}>{icon}</div>
        <span className="text-xs font-medium text-ink-2">{title}</span>
      </div>
      <div className="flex items-end justify-between">
        <span className="text-2xl font-bold font-mono text-ink">{Math.round(value)}</span>
        <span className={`text-xs font-medium ${isWarning ? 'text-critical-active' : 'text-ink-2'}`}>
          / 100
        </span>
      </div>
      <div className="mt-3 h-1.5 bg-surface-interactive rounded-full overflow-hidden">
        <motion.div
          className={`h-full ${isWarning ? 'bg-critical' : color.replace('text-', 'bg-')}`}
          initial={{ width: 0 }}
          animate={{ width: `${value}%` }}
          transition={{ duration: 0.5 }}
        />
      </div>
    </div>
  );
}
