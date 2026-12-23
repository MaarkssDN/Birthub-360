import { Activity, AlertTriangle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../../components/ui/Badge.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/Card.js';
import { SoundFX } from '../../../lib/soundEffects.js';
import { readSseStream, type SseEvent } from '../../../lib/sse.js';

interface FeedEvent {
  id: string;
  type: string;
  message: string;
  timestamp: Date;
}

export function RealtimeFeed() {
  const [events, setEvents] = useState<FeedEvent[]>([]);
  // Antes desta correção, uma falha de conexão (token expirado, rede fora, 5xx) só ia pro
  // console — a tela continuava mostrando "Nenhuma atividade recente." para sempre, indistinguível
  // de "conectado e sem eventos ainda" (achado desta auditoria: estado de erro ausente/não
  // anunciável, ver AGENTS.md desta pasta). `retryToken` força o efeito a rodar de novo sem
  // duplicar toda a função de conexão dentro do handler do botão.
  const [connectionError, setConnectionError] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const retry = useCallback(() => setRetryToken((t) => t + 1), []);

  // `retryToken` não é lido dentro do efeito de propósito — é só um contador-gatilho (padrão
  // React comum) para o botão "retry" forçar a reconexão SSE sem duplicar a função `connect`.
  // biome-ignore lint/correctness/useExhaustiveDependencies: ver comentário acima
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const connect = async () => {
      setConnectionError(false);
      try {
        // Using GET because the sseRequestInit uses POST and we need GET.
        // Or we can just use EventSource.
        const token = localStorage.getItem('token');
        const response = await fetch('/api/events', {
          method: 'GET',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          signal: controller.signal,
        });

        await readSseStream(response, (sseEvent: SseEvent) => {
          if (sseEvent.event === 'crm_event') {
            const payload = JSON.parse(sseEvent.data);
            let message: string;
            if (payload.type === 'DEAL_WON') {
              message = 'Negócio ganho!';
              SoundFX.play('success');
              try {
                import('canvas-confetti').then((m) => {
                  m.default({
                    disableForReducedMotion: true,
                    particleCount: 50,
                    spread: 60,
                    origin: { y: 0.6 },
                  });
                });
              } catch {
                // ignore
              }
            } else if (payload.type === 'DEAL_LOST') {
              message = 'Negócio perdido/desqualificado.';
              SoundFX.play('click');
            } else {
              message = payload.type;
              SoundFX.play('focus');
            }

            const newEvent: FeedEvent = {
              id: Math.random().toString(36).substring(7),
              type: payload.type,
              message,
              timestamp: new Date(),
            };
            setEvents((prev) => [newEvent, ...prev].slice(0, 10)); // keep last 10
          }
        });
      } catch (err: any) {
        if (cancelled || controller.signal.aborted) return;
        console.error('SSE Error:', err);
        setConnectionError(true);
      }
    };

    connect();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [retryToken]);

  return (
    <Card
      variant="bento"
      spotlight
      className="col-span-3 overflow-hidden border border-line bg-surface shadow-card"
    >
      <CardHeader className="flex flex-row items-center justify-between border-b border-line pb-3 bg-surface/50">
        <CardTitle className="text-sm font-bold flex items-center gap-2 text-ink">
          <Activity
            className={`h-4 w-4 ${connectionError ? 'text-ink-2' : 'text-success motion-safe:animate-pulse'}`}
          />
          Intelligence Stream
        </CardTitle>
        <Badge
          variant={connectionError ? 'outline' : 'success'}
          dot={!connectionError}
          live
          className="text-[10px] uppercase font-bold tracking-widest px-2.5 py-0.5"
        >
          {connectionError ? 'Offline' : 'Ao vivo'}
        </Badge>
      </CardHeader>
      <CardContent className="pt-4">
        {connectionError ? (
          <div
            className="flex items-center justify-between gap-3 p-3 rounded-xl border border-critical/20 bg-critical/10"
            role="status"
          >
            <div className="flex items-center gap-2 text-xs text-critical font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Feed em tempo real desconectado.
            </div>
            <button
              type="button"
              onClick={retry}
              className="text-xs font-bold text-critical hover:underline cursor-pointer shrink-0"
            >
              Tentar novamente
            </button>
          </div>
        ) : events.length === 0 ? (
          <div className="text-xs text-ink-2 text-center py-6" role="status">
            <p>Nenhuma atividade recente.</p>
            <p className="mt-1">Novos eventos da operação aparecem aqui em tempo real.</p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {events.map((ev) => (
              <li
                key={ev.id}
                className="flex items-center justify-between text-xs p-3 rounded-xl border border-line bg-surface-2/40 hover:bg-surface-2/80 hover:border-brand/30 transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 shadow-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      ev.type === 'DEAL_WON'
                        ? 'bg-success motion-safe:animate-ping'
                        : 'bg-brand motion-safe:animate-pulse'
                    }`}
                  />
                  <span className="font-semibold text-ink">{ev.message}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-ink-2 font-mono">
                    {ev.timestamp.toLocaleTimeString()}
                  </span>
                  <Badge
                    variant={ev.type === 'DEAL_WON' ? 'success' : 'outline'}
                    dot={ev.type === 'DEAL_WON'}
                    className="text-[10px] px-2 py-0.5"
                  >
                    {ev.type === 'DEAL_WON' ? 'Sucesso' : 'Evento'}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
