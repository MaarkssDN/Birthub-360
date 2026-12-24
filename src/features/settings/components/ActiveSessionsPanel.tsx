import { Loader2, MonitorSmartphone, Shield } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../../components/ui/Button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../components/ui/Card.js';

// FIX-AUTH-19 (Nera 96): o backend de gestão de sessões próprias já existia
// (auth-extra.routes.ts: GET /sessions, DELETE /sessions/:id,
// POST /sessions/revoke-others, respostas sem token, sessão atual marcada com
// `current`), mas nenhum front consumia — usuário não via nem revogava sessão
// roubada sem trocar a senha. Este painel fecha esse gap em Settings.
//
// Fetch direto com credentials:'include' de propósito: o endpoint responde
// { success, sessions } sem `data`, e o apiFetch desembrulha { success, data }
// devolvendo undefined nesse formato. Autenticação é o cookie de sessão
// httpOnly (authenticateToken + requireTenant no mount /api/auth-extra).

interface ActiveSession {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  current: boolean;
}

type Feedback = { type: 'success' | 'error'; message: string } | null;

async function sessionsRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'include', ...init });
  const data = (await response.json().catch(() => null)) as
    | (T & { success?: boolean; error?: string })
    | null;
  if (!response.ok || !data || data.success === false) {
    throw new Error(data?.error || 'Não foi possível concluir a operação de sessões.');
  }
  return data;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('pt-BR');
}

export function ActiveSessionsPanel() {
  const [sessions, setSessions] = useState<ActiveSession[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmingRevokeOthers, setConfirmingRevokeOthers] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await sessionsRequest<{ sessions: ActiveSession[] }>('/api/auth-extra/sessions');
      setSessions(data.sessions);
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Não foi possível carregar suas sessões.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revokeOne = async (session: ActiveSession) => {
    // A sessão atual nunca é revogável por aqui (o backend também responde 409);
    // encerrá-la é sair da conta.
    if (session.current) return;
    setFeedback(null);
    setBusyId(session.id);
    try {
      await sessionsRequest(`/api/auth-extra/sessions/${encodeURIComponent(session.id)}`, {
        method: 'DELETE',
      });
      setSessions((prev) => (prev ? prev.filter((s) => s.id !== session.id) : prev));
      setFeedback({ type: 'success', message: 'Sessão encerrada.' });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Não foi possível encerrar a sessão.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const revokeOthers = async () => {
    setFeedback(null);
    setBusyId('others');
    try {
      const data = await sessionsRequest<{ revoked: number }>(
        '/api/auth-extra/sessions/revoke-others',
        { method: 'POST' },
      );
      setSessions((prev) => (prev ? prev.filter((s) => s.current) : prev));
      setConfirmingRevokeOthers(false);
      setFeedback({
        type: 'success',
        message:
          data.revoked === 1
            ? '1 sessão em outro dispositivo foi encerrada.'
            : `${data.revoked} sessões em outros dispositivos foram encerradas.`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof Error ? error.message : 'Não foi possível encerrar as outras sessões.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const otherCount = sessions?.filter((s) => !s.current).length ?? 0;

  return (
    <Card variant="bento" spotlight>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-title-amber">
          <Shield className="w-5 h-5 text-brand" />
          Sessões ativas
        </CardTitle>
        <CardDescription>
          Dispositivos com acesso à sua conta. Se não reconhecer algum, encerre a sessão dele —
          ela perde o acesso imediatamente, sem precisar trocar a senha.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <p className="flex items-center gap-2 text-sm text-ink-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Carregando sessões...
          </p>
        ) : loadError ? (
          <div className="space-y-3">
            <p role="alert" className="text-xs text-red-500">
              {loadError}
            </p>
            <Button type="button" variant="secondary" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </div>
        ) : sessions && sessions.length > 0 ? (
          <ul className="space-y-3">
            {sessions.map((session) => (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line p-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <MonitorSmartphone className="w-5 h-5 text-brand shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink break-words">
                      {session.userAgent || 'Dispositivo desconhecido'}
                      {session.current && (
                        <span className="ml-2 text-xs font-bold text-emerald-500">
                          Sessão atual
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-ink-2">
                      {session.ipAddress ? `IP ${session.ipAddress} · ` : ''}
                      Entrou em {formatDate(session.createdAt)} · expira em{' '}
                      {formatDate(session.expiresAt)}
                    </p>
                  </div>
                </div>
                {!session.current && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={busyId !== null}
                    onClick={() => void revokeOne(session)}
                  >
                    {busyId === session.id ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Encerrando...
                      </>
                    ) : (
                      'Encerrar sessão'
                    )}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">Nenhuma sessão ativa encontrada.</p>
        )}

        {feedback && (
          <p
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`text-xs ${feedback.type === 'error' ? 'text-red-500' : 'text-emerald-500'}`}
          >
            {feedback.message}
          </p>
        )}

        {!isLoading && !loadError && otherCount > 0 && (
          <div className="pt-1">
            {confirmingRevokeOthers ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm text-ink-2">
                  Encerrar {otherCount === 1 ? 'a outra sessão' : `as outras ${otherCount} sessões`}
                  ? Elas precisarão entrar novamente.
                </span>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busyId !== null}
                  onClick={() => void revokeOthers()}
                >
                  {busyId === 'others' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Encerrando...
                    </>
                  ) : (
                    'Confirmar encerramento'
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busyId !== null}
                  onClick={() => setConfirmingRevokeOthers(false)}
                >
                  Cancelar
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="secondary"
                disabled={busyId !== null}
                onClick={() => setConfirmingRevokeOthers(true)}
              >
                Encerrar sessões em outros dispositivos
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
